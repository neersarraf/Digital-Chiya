import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  deliveryZones,
  notifications,
  products,
  productVariants,
  teaSubscriptions,
} from '../db/schema.ts';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { emitRealtimeEvent } from '../lib/realtime.ts';
import { isValidNepalMobile, parsePositiveIntId } from '../utils/pricing.ts';

export const subscriptionRouter = Router();

const ALLOWED_CADENCES = new Set(['DAILY', 'WEEKDAYS', 'WEEKENDS']);
const ALLOWED_SLOTS = new Set([
  '07:00 AM',
  '07:30 AM',
  '08:30 AM',
  '10:00 AM',
  '03:30 PM',
  '05:30 PM',
  '07:30 AM – 08:00 AM',
  '09:30 AM – 10:00 AM',
  '11:30 AM – 12:00 PM',
  '02:30 PM – 03:00 PM',
  '04:30 PM – 05:00 PM',
  '06:30 PM – 07:00 PM',
]);

// GET /api/subscriptions/my - Fetch logged-in customer's recurring tea subscriptions
subscriptionRouter.get('/my', requireAuth, async (req: AuthRequest, res) => {
  try {
    const subs = await db
      .select()
      .from(teaSubscriptions)
      .where(eq(teaSubscriptions.userId, req.authUser!.id))
      .orderBy(desc(teaSubscriptions.createdAt));

    if (subs.length === 0) {
      res.json({ subscriptions: [] });
      return;
    }

    const [allProducts, allVariants, allZones] = await Promise.all([
      db.select().from(products),
      db.select().from(productVariants),
      db.select().from(deliveryZones),
    ]);
    const prodMap = new Map(allProducts.map((p) => [p.id, p]));
    const varMap = new Map(allVariants.map((v) => [v.id, v]));
    const zoneMap = new Map(allZones.map((z) => [z.id, z.name]));

    res.json({
      subscriptions: subs.map((s) => {
        const prod = prodMap.get(s.productId);
        const variant = s.variantId ? varMap.get(s.variantId) : null;
        return {
          ...s,
          zoneName: zoneMap.get(s.deliveryZoneId) ?? 'Birgunj',
          productName: prod?.name ?? 'Siya Chiya',
          productImage: prod?.imageUrl ?? '',
          variantLabel: variant?.label ?? 'Medium',
        };
      }),
    });
  } catch (error) {
    console.error('Load subscriptions error:', error);
    res.status(500).json({ error: 'Unable to load your tea subscriptions.' });
  }
});

// POST /api/subscriptions - Create a daily/weekday tea subscription
subscriptionRouter.post('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    const b = req.body ?? {};
    const productId = Number(b.productId);
    const variantId = b.variantId ? Number(b.variantId) : null;
    const deliveryZoneId = Number(b.deliveryZoneId);
    const quantity = Math.max(1, Math.min(30, Math.round(Number(b.quantity) || 1)));
    const cadence = String(b.cadence || 'DAILY').toUpperCase();
    const deliverySlot = String(b.deliverySlot || '07:30 AM').trim();
    const customerPhone = String(b.customerPhone || req.authUser?.phone || '').trim();
    const deliveryAddress = String(b.deliveryAddress || '').trim();
    const areaTole = String(b.areaTole || '').trim();
    const landmark = String(b.landmark || '').trim();
    const customizationsSummary = String(b.customizationsSummary || 'Normal Sugar, Normal Milk').trim().slice(0, 160);

    if (!Number.isInteger(productId) || productId <= 0) {
      res.status(400).json({ error: 'Please select a tea product for your subscription.' });
      return;
    }
    if (!Number.isInteger(deliveryZoneId) || deliveryZoneId <= 0) {
      res.status(400).json({ error: 'Please select your Birgunj delivery area.' });
      return;
    }
    if (!ALLOWED_CADENCES.has(cadence)) {
      res.status(400).json({ error: 'Cadence must be DAILY, WEEKDAYS, or WEEKENDS.' });
      return;
    }
    if (!ALLOWED_SLOTS.has(deliverySlot)) {
      res.status(400).json({ error: 'Please choose a valid delivery time slot.' });
      return;
    }
    if (!isValidNepalMobile(customerPhone)) {
      res.status(400).json({ error: 'Please enter a valid Nepal mobile number.' });
      return;
    }
    if (!deliveryAddress || !areaTole) {
      res.status(400).json({ error: 'Delivery address and Area / Tole are required.' });
      return;
    }

    const [[prod], [zone]] = await Promise.all([
      db.select().from(products).where(eq(products.id, productId)),
      db.select().from(deliveryZones).where(eq(deliveryZones.id, deliveryZoneId)),
    ]);
    if (!prod || !prod.isAvailable) {
      res.status(400).json({ error: 'Selected product is unavailable.' });
      return;
    }
    if (!zone || !zone.isActive) {
      res.status(400).json({ error: 'Selected Birgunj delivery zone is unavailable.' });
      return;
    }

    let resolvedVariantId: number | null = variantId;
    if (variantId) {
      const [variant] = await db.select().from(productVariants).where(eq(productVariants.id, variantId));
      if (!variant || variant.productId !== prod.id) {
        resolvedVariantId = null;
      }
    }

    const [created] = await db
      .insert(teaSubscriptions)
      .values({
        userId: req.authUser!.id,
        deliveryZoneId: zone.id,
        productId: prod.id,
        variantId: resolvedVariantId,
        customizationsSummary,
        customizationsJson: '[]',
        quantity,
        cadence,
        deliverySlot,
        customerPhone,
        deliveryAddress,
        areaTole,
        landmark,
        status: 'ACTIVE',
      })
      .returning();

    await db.insert(notifications).values({
      audience: 'ADMIN',
      channel: 'IN_APP',
      title: `New Tea Subscription: ${req.authUser!.fullName}`,
      message: `${quantity}x ${prod.name} (${cadence} at ${deliverySlot}) to ${zone.name}.`,
    });

    emitRealtimeEvent('admin', { type: 'subscription:updated' });

    res.status(201).json({
      subscription: {
        ...created,
        zoneName: zone.name,
        productName: prod.name,
        productImage: prod.imageUrl,
      },
    });
  } catch (error) {
    console.error('Create subscription error:', error);
    res.status(500).json({ error: 'Unable to create your tea subscription.' });
  }
});

// PATCH /api/subscriptions/:id - Pause, resume, cancel, or update quantity/slot
subscriptionRouter.patch('/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid subscription ID.' });
      return;
    }

    const whereClause =
      req.authUser!.role === 'ADMIN'
        ? eq(teaSubscriptions.id, id)
        : and(eq(teaSubscriptions.id, id), eq(teaSubscriptions.userId, req.authUser!.id));

    const [existing] = await db.select().from(teaSubscriptions).where(whereClause);
    if (!existing) {
      res.status(404).json({ error: 'Subscription not found.' });
      return;
    }

    const b = req.body ?? {};
    const update: Record<string, unknown> = { updatedAt: new Date() };
    if (b.status !== undefined) {
      const nextStatus = String(b.status).toUpperCase();
      if (!['ACTIVE', 'PAUSED', 'CANCELLED'].includes(nextStatus)) {
        res.status(400).json({ error: 'Invalid subscription status.' });
        return;
      }
      update.status = nextStatus;
    }
    if (b.quantity !== undefined) {
      update.quantity = Math.max(1, Math.min(30, Math.round(Number(b.quantity) || 1)));
    }
    if (b.cadence !== undefined && ALLOWED_CADENCES.has(String(b.cadence).toUpperCase())) {
      update.cadence = String(b.cadence).toUpperCase();
    }
    if (b.deliverySlot !== undefined && ALLOWED_SLOTS.has(String(b.deliverySlot).trim())) {
      update.deliverySlot = String(b.deliverySlot).trim();
    }

    const [updated] = await db
      .update(teaSubscriptions)
      .set(update)
      .where(eq(teaSubscriptions.id, existing.id))
      .returning();

    emitRealtimeEvent('admin', { type: 'subscription:updated' });
    res.json({ subscription: updated });
  } catch (error) {
    console.error('Update subscription error:', error);
    res.status(500).json({ error: 'Unable to update subscription.' });
  }
});
