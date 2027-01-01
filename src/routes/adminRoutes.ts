import crypto from 'node:crypto';
import { Router } from 'express';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  codSettlements,
  coupons,
  customerProfiles,
  deliveryAssignments,
  deliveryPersonnel,
  deliveryZones,
  inventory,
  notifications,
  orderItems,
  orders,
  payments,
  productCategories,
  products,
  productVariants,
  riderPayouts,
  stockTransactions,
  teaSubscriptions,
  users,
} from '../db/schema.ts';
import { ensureSeeded, getSettingsMap, upsertSetting } from '../db/seed.ts';
import { hashPassword, requireRole, type AuthRequest } from '../middleware/auth.ts';
import { emitRealtimeEvent } from '../lib/realtime.ts';
import { generateTransactionRef } from '../lib/payments.ts';
import {
  consumeInventoryForOrder,
  restoreOrderResourcesOnCancel,
} from '../lib/orderIntegrity.ts';
import {
  calculateRiderPeriodPayroll,
  sanitizeCompensationPlan,
  type DeliveredOrderMetrics,
} from '../utils/payroll.ts';
import {
  canTransitionOrderStatus,
  formatOrderNumber,
  isSafeHttpOrAssetUrl,
  isSafeUploadedImageOrUrl,
  isValidNepalMobile,
  parsePositiveIntId,
  type OrderStatus,
  type PaymentStatus,
} from '../utils/pricing.ts';
import { isSafeUpdateDownloadUrl, normalizeVersionString } from '../utils/appUpdate.ts';
import { computeDailyCashSummary, computeQuickOrderTotals } from '../utils/shopOps.ts';

export const adminRouter = Router();

adminRouter.use(requireRole(['ADMIN']));

// GET /api/admin/overview - Real-time KPI dashboard from PostgreSQL
adminRouter.get('/overview', async (_req, res) => {
  try {
    await ensureSeeded();
    const [allOrders, allItems, allCustomers, allInventory, recentNotifs] = await Promise.all([
      db.select().from(orders).orderBy(desc(orders.createdAt)),
      db.select().from(orderItems),
      db.select({ id: users.id }).from(users).where(eq(users.role, 'CUSTOMER')),
      db.select().from(inventory),
      db
        .select()
        .from(notifications)
        .where(eq(notifications.audience, 'ADMIN'))
        .orderBy(desc(notifications.createdAt))
        .limit(20),
    ]);

    const now = new Date();
    const ktmOffsetMs = (5 * 60 + 45) * 60 * 1000;
    const ktmNow = new Date(now.getTime() + ktmOffsetMs);
    const todayPrefix = `${ktmNow.getUTCFullYear()}-${String(ktmNow.getUTCMonth() + 1).padStart(2, '0')}-${String(ktmNow.getUTCDate()).padStart(2, '0')}`;
    const monthPrefix = todayPrefix.slice(0, 7);

    let todayOrders = 0;
    let pendingOrders = 0;
    let completedOrders = 0;
    let cancelledOrders = 0;
    let todayRevenue = 0;
    let monthlyRevenue = 0;

    for (const o of allOrders) {
      const ktmOrderDate = new Date(new Date(o.createdAt).getTime() + ktmOffsetMs);
      const dateStr = `${ktmOrderDate.getUTCFullYear()}-${String(ktmOrderDate.getUTCMonth() + 1).padStart(2, '0')}-${String(ktmOrderDate.getUTCDate()).padStart(2, '0')}`;
      const isCancelled = ['CANCELLED', 'REJECTED', 'FAILED_DELIVERY'].includes(o.status);

      if (dateStr === todayPrefix) {
        todayOrders += 1;
        if (!isCancelled) todayRevenue += o.grandTotalNpr;
      }
      if (dateStr.startsWith(monthPrefix) && !isCancelled) {
        monthlyRevenue += o.grandTotalNpr;
      }

      if (o.status === 'DELIVERED') {
        completedOrders += 1;
      } else if (isCancelled) {
        cancelledOrders += 1;
      } else {
        pendingOrders += 1;
      }
    }

    // Best-selling products from real non-cancelled order items
    const activeOrderIds = new Set(
      allOrders
        .filter((o) => !['CANCELLED', 'REJECTED', 'FAILED_DELIVERY'].includes(o.status))
        .map((o) => o.id),
    );
    const productSales = new Map<string, { name: string; quantity: number; revenueNpr: number }>();
    for (const item of allItems) {
      if (!activeOrderIds.has(item.orderId)) continue;
      const key = item.historicalProductName;
      const prev = productSales.get(key) ?? { name: key, quantity: 0, revenueNpr: 0 };
      prev.quantity += item.quantity;
      prev.revenueNpr += item.lineTotalNpr;
      productSales.set(key, prev);
    }
    const bestSellingProducts = Array.from(productSales.values())
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 6);

    const lowStockItems = allInventory.filter((i) => i.currentStock <= i.lowStockThreshold);

    res.json({
      stats: {
        totalOrders: allOrders.length,
        todayOrders,
        pendingOrders,
        completedOrders,
        cancelledOrders,
        todayRevenue,
        monthlyRevenue,
        totalCustomers: allCustomers.length,
      },
      bestSellingProducts,
      lowStockItems,
      notifications: recentNotifs,
    });
  } catch (error) {
    console.error('Admin overview error:', error);
    res.status(500).json({ error: 'Unable to load dashboard statistics.' });
  }
});

// ======================== ORDERS ========================
adminRouter.get('/orders', async (req, res) => {
  try {
    const statusFilter = String(req.query.status || '').trim().toUpperCase();
    const search = String(req.query.search || '').trim().toLowerCase();

    const [allOrders, allItems, allZones, allAssignments, allRiders, allPayments] = await Promise.all([
      db.select().from(orders).orderBy(desc(orders.createdAt)).limit(200),
      db.select().from(orderItems),
      db.select().from(deliveryZones),
      db.select().from(deliveryAssignments),
      db
        .select({
          id: deliveryPersonnel.id,
          userId: deliveryPersonnel.userId,
          fullName: users.fullName,
          phone: deliveryPersonnel.phone,
          vehicleType: deliveryPersonnel.vehicleType,
        })
        .from(deliveryPersonnel)
        .innerJoin(users, eq(deliveryPersonnel.userId, users.id)),
      db.select().from(payments).orderBy(desc(payments.createdAt)),
    ]);

    const zoneMap = new Map(allZones.map((z) => [z.id, z.name]));
    const riderMap = new Map(allRiders.map((r) => [r.id, r]));
    const assignByOrder = new Map(allAssignments.map((a) => [a.orderId, a]));
    const paymentByOrder = new Map<number, (typeof allPayments)[number]>();
    for (const p of allPayments) {
      if (!paymentByOrder.has(p.orderId)) paymentByOrder.set(p.orderId, p);
    }
    const itemsByOrder = new Map<number, typeof allItems>();
    for (const i of allItems) {
      const list = itemsByOrder.get(i.orderId) ?? [];
      list.push(i);
      itemsByOrder.set(i.orderId, list);
    }

    let result = allOrders.map((o) => {
      const assign = assignByOrder.get(o.id);
      const rider = assign ? riderMap.get(assign.deliveryPersonnelId) : null;
      return {
        ...o,
        zoneName: zoneMap.get(o.deliveryZoneId) ?? 'Birgunj',
        items: itemsByOrder.get(o.id) ?? [],
        payment: paymentByOrder.get(o.id) ?? null,
        assignment: assign
          ? {
              ...assign,
              riderName: rider?.fullName ?? 'Assigned Rider',
              riderPhone: rider?.phone ?? '',
            }
          : null,
      };
    });

    if (statusFilter && statusFilter !== 'ALL') {
      result = result.filter((o) => o.status === statusFilter);
    }
    if (search) {
      result = result.filter(
        (o) =>
          o.orderNumber.toLowerCase().includes(search) ||
          o.customerName.toLowerCase().includes(search) ||
          o.customerPhone.toLowerCase().includes(search) ||
          o.zoneName.toLowerCase().includes(search),
      );
    }

    res.json({ orders: result });
  } catch (error) {
    console.error('Admin orders error:', error);
    res.status(500).json({ error: 'Unable to load orders.' });
  }
});

// POST /api/admin/orders/quick - Fast Walk-in Counter or Phone/WhatsApp Order Entry
adminRouter.post('/orders/quick', async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const b = req.body || {};
    const orderType = b.orderType === 'PHONE_DELIVERY' ? 'PHONE_DELIVERY' : 'COUNTER';
    const rawItems = Array.isArray(b.items) ? b.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ error: 'Add at least one menu item to place an order.' });
      return;
    }

    const customerName =
      String(b.customerName || '').trim().slice(0, 80) ||
      (orderType === 'COUNTER' ? 'Walk-in Customer' : '');
    const rawPhone = String(b.customerPhone || '').trim().slice(0, 20);
    if (orderType === 'PHONE_DELIVERY') {
      if (!customerName) {
        res.status(400).json({ error: 'Customer name is required for phone delivery orders.' });
        return;
      }
      if (!isValidNepalMobile(rawPhone)) {
        res.status(400).json({ error: 'Enter a valid 10-digit Nepal mobile number for delivery.' });
        return;
      }
    } else if (rawPhone && rawPhone.toLowerCase() !== 'counter' && !isValidNepalMobile(rawPhone)) {
      res.status(400).json({ error: 'Enter a valid 10-digit Nepal mobile number or leave blank for walk-in.' });
      return;
    }
    const customerPhone = rawPhone || 'Counter';

    const allowedMethods = ['COD', 'FONEPAY_QR', 'ESEWA', 'KHALTI', 'BANK_TRANSFER'] as const;
    const paymentMethod = allowedMethods.includes(b.paymentMethod) ? b.paymentMethod : 'COD';
    const markPaid = Boolean(b.markPaid);
    const allowedInitialStatuses: OrderStatus[] = ['ORDER_CONFIRMED', 'PREPARING', 'DELIVERED'];
    const initialStatus: OrderStatus = allowedInitialStatuses.includes(b.initialStatus)
      ? b.initialStatus
      : orderType === 'COUNTER'
        ? 'DELIVERED'
        : 'ORDER_CONFIRMED';

    const paymentStatus: PaymentStatus = markPaid
      ? 'PAID'
      : paymentMethod === 'COD'
        ? 'CASH_ON_DELIVERY'
        : 'PENDING';

    // Resolve delivery zone
    const allZones = await db.select().from(deliveryZones).orderBy(asc(deliveryZones.id));
    if (allZones.length === 0) {
      res.status(400).json({ error: 'No delivery zone configured.' });
      return;
    }
    const requestedZoneId = Number(b.deliveryZoneId || 0);
    const zone =
      (requestedZoneId > 0 ? allZones.find((z) => z.id === requestedZoneId) : null) ||
      allZones.find((z) => z.isActive) ||
      allZones[0];

    const deliveryAddress =
      orderType === 'COUNTER'
        ? 'Shop Counter (Walk-in)'
        : String(b.deliveryAddress || '').trim().slice(0, 220);
    if (orderType === 'PHONE_DELIVERY' && !deliveryAddress) {
      res.status(400).json({ error: 'Delivery address is required for phone delivery orders.' });
      return;
    }
    const areaTole =
      orderType === 'COUNTER'
        ? 'Shop Counter'
        : String(b.areaTole || zone.name).trim().slice(0, 120);
    const landmark = String(b.landmark || '').trim().slice(0, 120);
    const notePrefix = orderType === 'COUNTER' ? '[Counter Order]' : '[Phone Order]';
    const rawNote = String(b.deliveryInstructions || '').trim().slice(0, 200);
    const deliveryInstructions = rawNote ? `${notePrefix} ${rawNote}` : notePrefix;

    // Optional rider assignment (only for delivery orders)
    const riderId =
      orderType === 'PHONE_DELIVERY' && Number(b.deliveryPersonnelId) > 0
        ? Number(b.deliveryPersonnelId)
        : null;
    let assignedRider: { id: number; userId: number; fullName: string; phone: string } | null = null;
    if (riderId) {
      const [foundRider] = await db
        .select({
          id: deliveryPersonnel.id,
          userId: deliveryPersonnel.userId,
          fullName: users.fullName,
          phone: deliveryPersonnel.phone,
        })
        .from(deliveryPersonnel)
        .innerJoin(users, eq(deliveryPersonnel.userId, users.id))
        .where(eq(deliveryPersonnel.id, riderId));
      if (!foundRider) {
        res.status(400).json({ error: 'Selected delivery rider was not found.' });
        return;
      }
      assignedRider = foundRider;
    }

    // Lookup products & variants server-side (never trust client unit prices)
    const productIds: number[] = Array.from(
      new Set(
        rawItems
          .map((it: { productId?: unknown }) => Number(it.productId))
          .filter((id: number) => Number.isInteger(id) && id > 0),
      ),
    );
    if (productIds.length === 0) {
      res.status(400).json({ error: 'Select valid menu items.' });
      return;
    }

    const [dbProducts, dbCategories, dbVariants] = await Promise.all([
      db.select().from(products).where(inArray(products.id, productIds)),
      db.select().from(productCategories),
      db.select().from(productVariants).where(inArray(productVariants.productId, productIds)),
    ]);
    const productMap = new Map(dbProducts.map((p) => [p.id, p]));
    const categoryMap = new Map(dbCategories.map((c) => [c.id, c]));
    const variantMap = new Map(dbVariants.map((v) => [v.id, v]));

    const builtItems: Array<{
      productId: number;
      historicalProductName: string;
      historicalCategoryName: string;
      historicalVariantLabel: string;
      historicalUnitPriceNpr: number;
      customizationsSummary: string;
      customizationsJson: string;
      quantity: number;
      lineTotalNpr: number;
    }> = [];

    for (const raw of rawItems) {
      const pid = Number(raw.productId);
      const prod = productMap.get(pid);
      if (!prod) continue;
      const qty = Math.max(1, Math.min(200, Math.round(Number(raw.quantity) || 1)));
      const reqVarId = Number(raw.variantId || 0);
      let chosenVariant = reqVarId > 0 ? variantMap.get(reqVarId) : undefined;
      if (chosenVariant && chosenVariant.productId !== prod.id) {
        chosenVariant = undefined;
      }
      if (!chosenVariant) {
        const prodVars = dbVariants.filter((v) => v.productId === prod.id);
        chosenVariant = prodVars.find((v) => v.isDefault) || prodVars[0];
      }

      const unitPriceNpr = prod.basePriceNpr + (chosenVariant?.priceDeltaNpr || 0);
      const customNote = String(raw.note || '').trim().slice(0, 80);
      builtItems.push({
        productId: prod.id,
        historicalProductName: prod.name,
        historicalCategoryName: categoryMap.get(prod.categoryId)?.name || 'Tea',
        historicalVariantLabel: chosenVariant?.label || 'Regular',
        historicalUnitPriceNpr: unitPriceNpr,
        customizationsSummary: customNote,
        customizationsJson: '[]',
        quantity: qty,
        lineTotalNpr: unitPriceNpr * qty,
      });
    }

    if (builtItems.length === 0) {
      res.status(400).json({ error: 'No valid menu items found for this order.' });
      return;
    }

    const rawDeliveryFee =
      orderType === 'COUNTER'
        ? 0
        : b.deliveryChargeNpr !== undefined && b.deliveryChargeNpr !== ''
          ? Number(b.deliveryChargeNpr)
          : zone.deliveryChargeNpr;
    const rawDiscount = Number(b.discountNpr || 0);

    const totals = computeQuickOrderTotals(
      builtItems.map((i) => ({ unitPriceNpr: i.historicalUnitPriceNpr, quantity: i.quantity })),
      rawDiscount,
      rawDeliveryFee,
    );

    const result = await db.transaction(async (tx) => {
      const [{ maxId }] = await tx
        .select({ maxId: sql<number>`COALESCE(MAX(${orders.id}), 0)::int` })
        .from(orders);

      let orderNumber = formatOrderNumber(new Date(), maxId + 1);
      const existingConflict = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.orderNumber, orderNumber));
      if (existingConflict.length > 0) {
        orderNumber = `${orderNumber}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      }

      const [createdOrder] = await tx
        .insert(orders)
        .values({
          orderNumber,
          userId: null,
          isGuest: true,
          customerName,
          customerPhone,
          altPhone: '',
          deliveryZoneId: zone.id,
          deliveryAddress,
          areaTole,
          landmark,
          mapLink: '',
          deliveryInstructions,
          subtotalNpr: totals.subtotalNpr,
          discountNpr: totals.discountNpr,
          bulkDiscountNpr: 0,
          loyaltyPointsRedeemed: 0,
          loyaltyDiscountNpr: 0,
          deliveryChargeNpr: totals.deliveryChargeNpr,
          grandTotalNpr: totals.grandTotalNpr,
          couponCode: null,
          status: initialStatus,
          paymentMethod,
          paymentStatus,
          estimatedDeliveryMinutes: orderType === 'COUNTER' ? 5 : zone.estimatedMinutes,
          isScheduled: false,
          scheduledFor: null,
        })
        .returning();

      const insertedItems = await tx
        .insert(orderItems)
        .values(
          builtItems.map((it) => ({
            orderId: createdOrder.id,
            ...it,
          })),
        )
        .returning();

      const txRef = generateTransactionRef(orderNumber, paymentMethod);
      const [createdPayment] = await tx
        .insert(payments)
        .values({
          orderId: createdOrder.id,
          method: paymentMethod,
          status: paymentStatus,
          amountNpr: totals.grandTotalNpr,
          transactionRef: txRef,
          verifiedAt: paymentStatus === 'PAID' ? new Date() : null,
        })
        .returning();

      if (assignedRider) {
        const assignmentStatus = initialStatus === 'DELIVERED' ? 'DELIVERED' : 'ASSIGNED';
        await tx.insert(deliveryAssignments).values({
          orderId: createdOrder.id,
          deliveryPersonnelId: assignedRider.id,
          assignedByUserId: req.authUser!.id,
          status: assignmentStatus,
          deliveredAt: initialStatus === 'DELIVERED' ? new Date() : null,
        });
        if (initialStatus === 'DELIVERED') {
          await tx
            .update(deliveryPersonnel)
            .set({ totalDeliveries: sql`${deliveryPersonnel.totalDeliveries} + 1` })
            .where(eq(deliveryPersonnel.id, assignedRider.id));
        }
        await tx.insert(notifications).values({
          userId: assignedRider.userId,
          audience: 'DELIVERY',
          orderId: createdOrder.id,
          channel: 'IN_APP',
          title: `Phone Order Assigned: ${orderNumber}`,
          message: `Deliver to ${customerName} (${areaTole}). Call ${customerPhone}.`,
        });
      }

      const totalBeverageCups = builtItems
        .filter((it) => !it.historicalCategoryName.toLowerCase().includes('snack'))
        .reduce((sum, it) => sum + it.quantity, 0);
      const totalKulhads = builtItems
        .filter(
          (it) =>
            it.historicalProductName.toLowerCase().includes('matka') ||
            it.customizationsSummary.toLowerCase().includes('kulhad'),
        )
        .reduce((sum, it) => sum + it.quantity, 0);

      await consumeInventoryForOrder(tx, {
        orderId: createdOrder.id,
        orderNumber,
        totalBeverageCups,
        totalKulhads,
      });

      return { createdOrder, insertedItems, createdPayment };
    });

    const channels = ['admin'];
    if (assignedRider) {
      channels.push(`delivery:${assignedRider.id}`, 'delivery:all');
    }
    emitRealtimeEvent(channels, {
      type: 'order:updated',
      orderNumber: result.createdOrder.orderNumber,
      status: result.createdOrder.status,
    });

    res.status(201).json({
      order: {
        ...result.createdOrder,
        zoneName: zone.name,
        items: result.insertedItems,
        payment: result.createdPayment,
        assignment: assignedRider
          ? {
              deliveryPersonnelId: assignedRider.id,
              riderName: assignedRider.fullName,
              riderPhone: assignedRider.phone,
              status: initialStatus === 'DELIVERED' ? 'DELIVERED' : 'ASSIGNED',
            }
          : null,
      },
    });
  } catch (error) {
    console.error('Quick shop order error:', error);
    res.status(500).json({ error: 'Failed to create quick shop order.' });
  }
});

adminRouter.patch('/orders/:id/status', async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const nextStatus = String(req.body?.status || '').toUpperCase() as OrderStatus;
    const cancelReason = String(req.body?.reason || 'Updated by Siya Chiya Admin').trim().slice(0, 200);
    const [order] = await db.select().from(orders).where(eq(orders.id, id));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (!canTransitionOrderStatus(order.status as OrderStatus, nextStatus)) {
      res.status(400).json({ error: `Invalid transition from ${order.status} to ${nextStatus}.` });
      return;
    }

    if (order.status === nextStatus) {
      res.json({ order });
      return;
    }

    const now = new Date();
    const updatePayload: Record<string, unknown> = { status: nextStatus, updatedAt: now };
    if (nextStatus === 'DELIVERED' && order.paymentMethod === 'COD') {
      updatePayload.paymentStatus = 'PAID';
    }
    if (nextStatus === 'CANCELLED' || nextStatus === 'REJECTED') {
      updatePayload.cancelledBy = 'ADMIN';
      updatePayload.cancelledReason = cancelReason;
    }

    const txOutcome = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(orders)
        .set(updatePayload)
        .where(and(eq(orders.id, id), eq(orders.status, order.status)))
        .returning();

      if (!updated) return null;

      if (nextStatus === 'DELIVERED' && order.paymentMethod === 'COD') {
        await tx
          .update(payments)
          .set({ status: 'PAID', verifiedAt: now, updatedAt: now })
          .where(eq(payments.orderId, id));
      }

      if (nextStatus === 'CANCELLED' || nextStatus === 'REJECTED') {
        await restoreOrderResourcesOnCancel(tx, updated);
      }

      const [assignRow] = await tx
        .select()
        .from(deliveryAssignments)
        .where(eq(deliveryAssignments.orderId, order.id));

      if (
        assignRow &&
        (nextStatus === 'OUT_FOR_DELIVERY' ||
          nextStatus === 'DELIVERED' ||
          nextStatus === 'FAILED_DELIVERY')
      ) {
        await tx
          .update(deliveryAssignments)
          .set({
            status: nextStatus,
            pickedUpAt: nextStatus === 'OUT_FOR_DELIVERY' ? now : assignRow.pickedUpAt,
            deliveredAt: nextStatus === 'DELIVERED' ? now : assignRow.deliveredAt,
          })
          .where(eq(deliveryAssignments.id, assignRow.id));

        if (nextStatus === 'DELIVERED') {
          await tx
            .update(deliveryPersonnel)
            .set({ totalDeliveries: sql`${deliveryPersonnel.totalDeliveries} + 1` })
            .where(eq(deliveryPersonnel.id, assignRow.deliveryPersonnelId));
        }
      }

      if (order.userId) {
        await tx.insert(notifications).values({
          userId: order.userId,
          audience: 'CUSTOMER',
          orderId: order.id,
          channel: 'IN_APP',
          title: `Order ${order.orderNumber} — ${nextStatus.replace(/_/g, ' ')}`,
          message: `Your Siya Chiya order status is now ${nextStatus.replace(/_/g, ' ').toLowerCase()}.`,
        });
      }

      return { updated, riderId: assignRow?.deliveryPersonnelId ?? null };
    });

    if (!txOutcome) {
      res.status(409).json({ error: 'Order status was updated concurrently. Please refresh.' });
      return;
    }

    const channels = ['admin', `order:${order.orderNumber}`, 'delivery:all'];
    if (txOutcome.riderId) channels.push(`delivery:${txOutcome.riderId}`);
    emitRealtimeEvent(channels, {
      type: 'order:updated',
      orderNumber: order.orderNumber,
      orderId: order.id,
      status: nextStatus,
    });

    res.json({ order: txOutcome.updated });
  } catch (error) {
    console.error('Update order status error:', error);
    res.status(500).json({ error: 'Failed to update order status.' });
  }
});

adminRouter.patch('/orders/:id/payment-status', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const paymentStatus = String(req.body?.paymentStatus || '').toUpperCase() as PaymentStatus;
    const valid: PaymentStatus[] = ['PENDING', 'PAID', 'FAILED', 'REFUNDED', 'CASH_ON_DELIVERY'];
    if (!valid.includes(paymentStatus)) {
      res.status(400).json({ error: 'Invalid payment status.' });
      return;
    }

    const now = new Date();
    await db
      .update(orders)
      .set({ paymentStatus, updatedAt: now })
      .where(eq(orders.id, id));
    await db
      .update(payments)
      .set({
        status: paymentStatus,
        verifiedAt: paymentStatus === 'PAID' ? now : null,
        updatedAt: now,
      })
      .where(eq(payments.orderId, id));

    const [orderRow] = await db.select({ orderNumber: orders.orderNumber }).from(orders).where(eq(orders.id, id));
    if (orderRow) {
      emitRealtimeEvent(['admin', `order:${orderRow.orderNumber}`], {
        type: 'order:updated',
        orderNumber: orderRow.orderNumber,
        orderId: id,
      });
    }

    res.json({ ok: true, paymentStatus });
  } catch (error) {
    console.error('Update payment status error:', error);
    res.status(500).json({ error: 'Failed to update payment status.' });
  }
});

adminRouter.post('/orders/:id/assign', async (req: AuthRequest, res) => {
  try {
    const orderId = parsePositiveIntId(req.params.id);
    if (!orderId) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const deliveryPersonnelId = Number(req.body?.deliveryPersonnelId);
    if (!Number.isInteger(deliveryPersonnelId) || deliveryPersonnelId <= 0) {
      res.status(400).json({ error: 'Please select a delivery partner.' });
      return;
    }

    const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const [rider] = await db
      .select()
      .from(deliveryPersonnel)
      .where(eq(deliveryPersonnel.id, deliveryPersonnelId));
    if (!rider) {
      res.status(404).json({ error: 'Delivery partner not found.' });
      return;
    }

    const existing = await db
      .select()
      .from(deliveryAssignments)
      .where(eq(deliveryAssignments.orderId, orderId));

    if (existing.length > 0) {
      await db
        .update(deliveryAssignments)
        .set({
          deliveryPersonnelId,
          assignedByUserId: req.authUser!.id,
          assignedAt: new Date(),
        })
        .where(eq(deliveryAssignments.id, existing[0].id));
    } else {
      await db.insert(deliveryAssignments).values({
        orderId,
        deliveryPersonnelId,
        assignedByUserId: req.authUser!.id,
        status: 'ASSIGNED',
      });
    }

    await db.insert(notifications).values({
      userId: rider.userId,
      audience: 'DELIVERY',
      orderId,
      channel: 'IN_APP',
      title: `Delivery Assigned: ${order.orderNumber}`,
      message: `Deliver to ${order.customerName} (${order.areaTole}). Call ${order.customerPhone}.`,
    });

    emitRealtimeEvent(['admin', `order:${order.orderNumber}`, `delivery:${deliveryPersonnelId}`, 'delivery:all'], {
      type: 'delivery:assigned',
      orderNumber: order.orderNumber,
      orderId,
      customerName: order.customerName,
    });

    res.json({ ok: true });
  } catch (error) {
    console.error('Assign rider error:', error);
    res.status(500).json({ error: 'Failed to assign delivery partner.' });
  }
});

// ======================== PRODUCTS & CATEGORIES ========================
adminRouter.get('/products', async (_req, res) => {
  try {
    await ensureSeeded();
    const [prods, cats, vars] = await Promise.all([
      db.select().from(products).orderBy(asc(products.sortOrder), desc(products.createdAt)),
      db.select().from(productCategories).orderBy(asc(productCategories.sortOrder)),
      db.select().from(productVariants).orderBy(asc(productVariants.id)),
    ]);
    const varMap = new Map<number, typeof vars>();
    for (const v of vars) {
      const list = varMap.get(v.productId) ?? [];
      list.push(v);
      varMap.set(v.productId, list);
    }
    const catMap = new Map(cats.map((c) => [c.id, c.name]));

    res.json({
      categories: cats,
      products: prods.map((p) => ({
        ...p,
        categoryName: catMap.get(p.categoryId) ?? '',
        variants: varMap.get(p.id) ?? [],
      })),
    });
  } catch (error) {
    console.error('Admin products error:', error);
    res.status(500).json({ error: 'Failed to load products.' });
  }
});

adminRouter.post('/products', async (req, res) => {
  try {
    const b = req.body ?? {};
    const name = String(b.name || '').trim();
    const nameNe = String(b.nameNe || name).trim();
    const categoryId = Number(b.categoryId);
    const description = String(b.description || '').trim();
    const imageUrl = String(b.imageUrl || '/src/assets/images/product_matka_masala_chiya_1798616928135.jpg').trim();
    const basePriceNpr = Math.max(1, Math.round(Number(b.basePriceNpr || 0)));

    if (!name || !Number.isInteger(categoryId) || !description) {
      res.status(400).json({ error: 'Name, category, description, and price in NPR are required.' });
      return;
    }
    if (!isSafeUploadedImageOrUrl(imageUrl)) {
      res.status(400).json({ error: 'Image must be a valid https:// URL, local asset, or uploaded PNG/JPEG/WebP photo (under 600KB).' });
      return;
    }

    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}`;

    const [created] = await db
      .insert(products)
      .values({
        categoryId,
        name,
        nameNe,
        slug,
        description,
        descriptionNe: String(b.descriptionNe || '').trim(),
        imageUrl,
        basePriceNpr,
        isAvailable: b.isAvailable !== false,
        isFeatured: Boolean(b.isFeatured),
        isBestseller: Boolean(b.isBestseller),
        isSpecial: Boolean(b.isSpecial),
        isCustomizable: b.isCustomizable !== false,
        isCombo: Boolean(b.isCombo),
        bulkMinQty: Math.max(0, Math.round(Number(b.bulkMinQty || 0))),
        bulkDiscountPercent: Math.max(0, Math.min(50, Math.round(Number(b.bulkDiscountPercent || 0)))),
        isSampleData: false,
      })
      .returning();

    const defaultVariants =
      Array.isArray(b.variants) && b.variants.length > 0
        ? b.variants
        : b.isCustomizable !== false
          ? [
              { label: 'Small', sizeMl: 140, priceDeltaNpr: 0, isDefault: false },
              { label: 'Medium', sizeMl: 200, priceDeltaNpr: 20, isDefault: true },
              { label: 'Large', sizeMl: 280, priceDeltaNpr: 40, isDefault: false },
            ]
          : [{ label: 'Regular', sizeMl: 1, priceDeltaNpr: 0, isDefault: true }];

    await db.insert(productVariants).values(
      defaultVariants.map((v: { label: string; sizeMl?: number; priceDeltaNpr?: number; isDefault?: boolean }) => ({
        productId: created.id,
        label: String(v.label || 'Regular'),
        sizeMl: Number(v.sizeMl || 180),
        priceDeltaNpr: Math.max(0, Math.round(Number(v.priceDeltaNpr || 0))),
        isDefault: Boolean(v.isDefault),
        isAvailable: true,
      })),
    );

    emitRealtimeEvent(['storefront', 'admin'], { type: 'storefront:updated' });
    res.status(201).json({ product: created });
  } catch (error) {
    console.error('Create product error:', error);
    res.status(500).json({ error: 'Failed to create product.' });
  }
});

adminRouter.patch('/products/:id', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }
    const b = req.body ?? {};
    const update: Record<string, unknown> = { updatedAt: new Date() };

    if (b.name !== undefined) update.name = String(b.name).trim();
    if (b.nameNe !== undefined) update.nameNe = String(b.nameNe).trim();
    if (b.categoryId !== undefined) update.categoryId = Number(b.categoryId);
    if (b.description !== undefined) update.description = String(b.description).trim();
    if (b.descriptionNe !== undefined) update.descriptionNe = String(b.descriptionNe).trim();
    if (b.imageUrl !== undefined) {
      const url = String(b.imageUrl).trim();
      if (!isSafeUploadedImageOrUrl(url)) {
        res.status(400).json({ error: 'Invalid image URL or uploaded photo.' });
        return;
      }
      update.imageUrl = url;
    }
    if (b.basePriceNpr !== undefined) update.basePriceNpr = Math.max(1, Math.round(Number(b.basePriceNpr)));
    if (b.isAvailable !== undefined) update.isAvailable = Boolean(b.isAvailable);
    if (b.isFeatured !== undefined) update.isFeatured = Boolean(b.isFeatured);
    if (b.isBestseller !== undefined) update.isBestseller = Boolean(b.isBestseller);
    if (b.isSpecial !== undefined) update.isSpecial = Boolean(b.isSpecial);
    if (b.isCustomizable !== undefined) update.isCustomizable = Boolean(b.isCustomizable);
    if (b.isCombo !== undefined) update.isCombo = Boolean(b.isCombo);
    if (b.bulkMinQty !== undefined) update.bulkMinQty = Math.max(0, Math.round(Number(b.bulkMinQty)));
    if (b.bulkDiscountPercent !== undefined) {
      update.bulkDiscountPercent = Math.max(0, Math.min(50, Math.round(Number(b.bulkDiscountPercent))));
    }
    update.isSampleData = false;

    const [updated] = await db.update(products).set(update).where(eq(products.id, id)).returning();
    if (!updated) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    emitRealtimeEvent(['storefront', 'admin'], { type: 'storefront:updated' });
    res.json({ product: updated });
  } catch (error) {
    console.error('Update product error:', error);
    res.status(500).json({ error: 'Failed to update product.' });
  }
});

adminRouter.delete('/products/:id', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }
    await db.delete(products).where(eq(products.id, id));
    emitRealtimeEvent(['storefront', 'admin'], { type: 'storefront:updated' });
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete product error:', error);
    res.status(500).json({ error: 'Failed to delete product.' });
  }
});

adminRouter.post('/categories', async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    const nameNe = String(req.body?.nameNe || name).trim();
    const description = String(req.body?.description || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
    const [created] = await db
      .insert(productCategories)
      .values({ name, nameNe, slug, description, sortOrder: 20, isActive: true })
      .returning();
    res.status(201).json({ category: created });
  } catch (error) {
    console.error('Create category error:', error);
    res.status(500).json({ error: 'Failed to create category.' });
  }
});

// ======================== CUSTOMERS ========================
adminRouter.get('/customers', async (_req, res) => {
  try {
    const [customerUsers, profiles, allOrders] = await Promise.all([
      db.select().from(users).where(eq(users.role, 'CUSTOMER')).orderBy(desc(users.createdAt)),
      db.select().from(customerProfiles),
      db.select().from(orders),
    ]);
    const profMap = new Map(profiles.map((p) => [p.userId, p]));
    const orderStats = new Map<number, { count: number; totalSpentNpr: number }>();
    for (const o of allOrders) {
      if (!o.userId) continue;
      const prev = orderStats.get(o.userId) ?? { count: 0, totalSpentNpr: 0 };
      prev.count += 1;
      if (!['CANCELLED', 'REJECTED'].includes(o.status)) prev.totalSpentNpr += o.grandTotalNpr;
      orderStats.set(o.userId, prev);
    }

    res.json({
      customers: customerUsers.map((u) => ({
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        phone: u.phone,
        isActive: u.isActive,
        createdAt: u.createdAt,
        loyaltyPoints: profMap.get(u.id)?.loyaltyPoints ?? 0,
        orderCount: orderStats.get(u.id)?.count ?? 0,
        totalSpentNpr: orderStats.get(u.id)?.totalSpentNpr ?? 0,
      })),
    });
  } catch (error) {
    console.error('Admin customers error:', error);
    res.status(500).json({ error: 'Unable to load customers.' });
  }
});

adminRouter.patch('/customers/:id', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid customer ID.' });
      return;
    }
    const isActive = Boolean(req.body?.isActive);
    const updated = await db
      .update(users)
      .set({ isActive, updatedAt: new Date() })
      .where(and(eq(users.id, id), eq(users.role, 'CUSTOMER')))
      .returning({ id: users.id });
    if (updated.length === 0) {
      res.status(404).json({ error: 'Customer account not found.' });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Toggle customer error:', error);
    res.status(500).json({ error: 'Failed to update customer status.' });
  }
});

// ======================== DELIVERY ZONES & PERSONNEL ========================
adminRouter.get('/delivery', async (_req, res) => {
  try {
    const [zones, riders] = await Promise.all([
      db.select().from(deliveryZones).orderBy(asc(deliveryZones.deliveryChargeNpr)),
      db
        .select({
          id: deliveryPersonnel.id,
          userId: deliveryPersonnel.userId,
          fullName: users.fullName,
          email: users.email,
          phone: deliveryPersonnel.phone,
          vehicleType: deliveryPersonnel.vehicleType,
          vehicleNumber: deliveryPersonnel.vehicleNumber,
          isAvailable: deliveryPersonnel.isAvailable,
          activeZoneId: deliveryPersonnel.activeZoneId,
          totalDeliveries: deliveryPersonnel.totalDeliveries,
          compensationMode: deliveryPersonnel.compensationMode,
          monthlySalaryNpr: deliveryPersonnel.monthlySalaryNpr,
          deliveryFeeSharePercent: deliveryPersonnel.deliveryFeeSharePercent,
          perDeliveryFixedNpr: deliveryPersonnel.perDeliveryFixedNpr,
          chaiCommissionType: deliveryPersonnel.chaiCommissionType,
          chaiCommissionValue: deliveryPersonnel.chaiCommissionValue,
          payoutCycle: deliveryPersonnel.payoutCycle,
        })
        .from(deliveryPersonnel)
        .innerJoin(users, eq(deliveryPersonnel.userId, users.id))
        .orderBy(desc(deliveryPersonnel.createdAt)),
    ]);
    res.json({ zones, riders });
  } catch (error) {
    console.error('Admin delivery load error:', error);
    res.status(500).json({ error: 'Unable to load delivery configuration.' });
  }
});

adminRouter.post('/zones', async (req, res) => {
  try {
    const b = req.body ?? {};
    const name = String(b.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Birgunj zone name is required.' });
      return;
    }
    const [created] = await db
      .insert(deliveryZones)
      .values({
        name,
        nameNe: String(b.nameNe || name).trim(),
        areaDescription: String(b.areaDescription || '').trim(),
        deliveryChargeNpr: Math.max(0, Math.round(Number(b.deliveryChargeNpr || 30))),
        freeDeliveryMinOrderNpr: Math.max(0, Math.round(Number(b.freeDeliveryMinOrderNpr || 400))),
        estimatedMinutes: Math.max(10, Math.round(Number(b.estimatedMinutes || 25))),
        isActive: b.isActive !== false,
      })
      .returning();
    res.status(201).json({ zone: created });
  } catch (error) {
    console.error('Create zone error:', error);
    res.status(500).json({ error: 'Failed to add delivery zone.' });
  }
});

adminRouter.patch('/zones/:id', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid zone ID.' });
      return;
    }
    const b = req.body ?? {};
    const update: Record<string, unknown> = {};
    if (b.name !== undefined) update.name = String(b.name).trim();
    if (b.areaDescription !== undefined) update.areaDescription = String(b.areaDescription).trim();
    if (b.deliveryChargeNpr !== undefined) update.deliveryChargeNpr = Math.max(0, Math.round(Number(b.deliveryChargeNpr)));
    if (b.freeDeliveryMinOrderNpr !== undefined) update.freeDeliveryMinOrderNpr = Math.max(0, Math.round(Number(b.freeDeliveryMinOrderNpr)));
    if (b.estimatedMinutes !== undefined) update.estimatedMinutes = Math.max(10, Math.round(Number(b.estimatedMinutes)));
    if (b.isActive !== undefined) update.isActive = Boolean(b.isActive);

    const [updated] = await db.update(deliveryZones).set(update).where(eq(deliveryZones.id, id)).returning();
    emitRealtimeEvent(['storefront', 'admin'], { type: 'storefront:updated' });
    res.json({ zone: updated });
  } catch (error) {
    console.error('Update zone error:', error);
    res.status(500).json({ error: 'Failed to update delivery zone.' });
  }
});

adminRouter.delete('/zones/:id', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid zone ID.' });
      return;
    }
    await db.delete(deliveryZones).where(eq(deliveryZones.id, id));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete zone error:', error);
    res.status(400).json({ error: 'Cannot delete a zone that has existing orders. Deactivate it instead.' });
  }
});

adminRouter.post('/riders', async (req, res) => {
  try {
    const b = req.body ?? {};
    const fullName = String(b.fullName || '').trim();
    const phone = String(b.phone || '').trim();
    const email = b.email ? String(b.email).trim().toLowerCase() : null;
    const password = String(b.password || '');
    const vehicleType = String(b.vehicleType || 'Scooter').trim();
    const vehicleNumber = String(b.vehicleNumber || '').trim();

    if (!fullName || !phone || password.length < 6) {
      res.status(400).json({ error: 'Rider name, phone, and login password (min 6 chars) are required.' });
      return;
    }
    if (!isValidNepalMobile(phone)) {
      res.status(400).json({ error: 'Please enter a valid Nepal mobile number for the rider.' });
      return;
    }

    const dupCond = email
      ? or(eq(users.phone, phone), eq(users.email, email))
      : eq(users.phone, phone);
    const existingUsers = await db.select({ id: users.id }).from(users).where(dupCond);
    if (existingUsers.length > 0) {
      res.status(409).json({ error: 'A user account with this mobile number or email already exists.' });
      return;
    }

    const plan = sanitizeCompensationPlan({
      compensationMode: b.compensationMode,
      monthlySalaryNpr: b.monthlySalaryNpr,
      deliveryFeeSharePercent: b.deliveryFeeSharePercent,
      perDeliveryFixedNpr: b.perDeliveryFixedNpr,
      chaiCommissionType: b.chaiCommissionType,
      chaiCommissionValue: b.chaiCommissionValue,
      payoutCycle: b.payoutCycle,
    });

    const created = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          fullName,
          phone,
          email,
          passwordHash: hashPassword(password),
          role: 'DELIVERY',
          isActive: true,
        })
        .returning();

      const [rider] = await tx
        .insert(deliveryPersonnel)
        .values({
          userId: user.id,
          phone,
          vehicleType,
          vehicleNumber,
          isAvailable: true,
          activeZoneId: b.activeZoneId ? Number(b.activeZoneId) : null,
          compensationMode: plan.compensationMode,
          monthlySalaryNpr: plan.monthlySalaryNpr,
          deliveryFeeSharePercent: plan.deliveryFeeSharePercent,
          perDeliveryFixedNpr: plan.perDeliveryFixedNpr,
          chaiCommissionType: plan.chaiCommissionType,
          chaiCommissionValue: plan.chaiCommissionValue,
          payoutCycle: plan.payoutCycle,
        })
        .returning();

      return { ...rider, fullName: user.fullName };
    });

    res.status(201).json({ rider: created });
  } catch (error) {
    console.error('Create rider error:', error);
    res.status(500).json({ error: 'Failed to register delivery partner.' });
  }
});

adminRouter.patch('/riders/:id', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid rider ID.' });
      return;
    }
    const b = req.body ?? {};
    const [existing] = await db.select().from(deliveryPersonnel).where(eq(deliveryPersonnel.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Delivery partner not found.' });
      return;
    }

    const update: Record<string, unknown> = {};
    if (b.isAvailable !== undefined) update.isAvailable = Boolean(b.isAvailable);
    if (b.vehicleType !== undefined) update.vehicleType = String(b.vehicleType).trim();
    if (b.vehicleNumber !== undefined) update.vehicleNumber = String(b.vehicleNumber).trim();
    if (b.activeZoneId !== undefined) update.activeZoneId = b.activeZoneId ? Number(b.activeZoneId) : null;

    if (
      b.compensationMode !== undefined ||
      b.monthlySalaryNpr !== undefined ||
      b.deliveryFeeSharePercent !== undefined ||
      b.perDeliveryFixedNpr !== undefined ||
      b.chaiCommissionType !== undefined ||
      b.chaiCommissionValue !== undefined ||
      b.payoutCycle !== undefined
    ) {
      const plan = sanitizeCompensationPlan({
        compensationMode: b.compensationMode ?? existing.compensationMode,
        monthlySalaryNpr: b.monthlySalaryNpr ?? existing.monthlySalaryNpr,
        deliveryFeeSharePercent: b.deliveryFeeSharePercent ?? existing.deliveryFeeSharePercent,
        perDeliveryFixedNpr: b.perDeliveryFixedNpr ?? existing.perDeliveryFixedNpr,
        chaiCommissionType: b.chaiCommissionType ?? existing.chaiCommissionType,
        chaiCommissionValue: b.chaiCommissionValue ?? existing.chaiCommissionValue,
        payoutCycle: b.payoutCycle ?? existing.payoutCycle,
      });
      update.compensationMode = plan.compensationMode;
      update.monthlySalaryNpr = plan.monthlySalaryNpr;
      update.deliveryFeeSharePercent = plan.deliveryFeeSharePercent;
      update.perDeliveryFixedNpr = plan.perDeliveryFixedNpr;
      update.chaiCommissionType = plan.chaiCommissionType;
      update.chaiCommissionValue = plan.chaiCommissionValue;
      update.payoutCycle = plan.payoutCycle;
    }

    if (b.newPassword !== undefined && String(b.newPassword).length > 0) {
      const newPassword = String(b.newPassword);
      if (newPassword.length < 6) {
        res.status(400).json({ error: 'New rider password must be at least 6 characters.' });
        return;
      }
      await db
        .update(users)
        .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
        .where(eq(users.id, existing.userId));
    }

    let updated = existing;
    if (Object.keys(update).length > 0) {
      const [row] = await db
        .update(deliveryPersonnel)
        .set(update)
        .where(eq(deliveryPersonnel.id, id))
        .returning();
      updated = row;
    }

    emitRealtimeEvent(['admin', `delivery:${id}`, 'delivery:all'], { type: 'payroll:updated' });
    res.json({ ok: true, rider: updated });
  } catch (error) {
    console.error('Update rider error:', error);
    res.status(500).json({ error: 'Failed to update rider details.' });
  }
});

// ======================== COUPONS ========================
adminRouter.get('/coupons', async (_req, res) => {
  try {
    const list = await db.select().from(coupons).orderBy(desc(coupons.createdAt));
    res.json({ coupons: list });
  } catch (error) {
    console.error('Admin coupons error:', error);
    res.status(500).json({ error: 'Failed to load coupons.' });
  }
});

adminRouter.post('/coupons', async (req, res) => {
  try {
    const b = req.body ?? {};
    const code = String(b.code || '').trim().toUpperCase();
    const discountType = b.discountType === 'FIXED' ? 'FIXED' : 'PERCENTAGE';
    const discountValue = Math.max(1, Math.round(Number(b.discountValue || 0)));
    if (!code) {
      res.status(400).json({ error: 'Coupon code is required.' });
      return;
    }

    const [created] = await db
      .insert(coupons)
      .values({
        code,
        description: String(b.description || '').trim(),
        discountType,
        discountValue,
        minOrderNpr: Math.max(0, Math.round(Number(b.minOrderNpr || 0))),
        maxDiscountNpr: b.maxDiscountNpr ? Math.max(0, Math.round(Number(b.maxDiscountNpr))) : null,
        firstOrderOnly: Boolean(b.firstOrderOnly),
        expiresAt: b.expiresAt ? new Date(String(b.expiresAt)) : null,
        usageLimit: b.usageLimit ? Math.max(1, Math.round(Number(b.usageLimit))) : null,
        isActive: b.isActive !== false,
      })
      .returning();

    res.status(201).json({ coupon: created });
  } catch (error) {
    console.error('Create coupon error:', error);
    res.status(500).json({ error: 'Failed to create coupon (code may already exist).' });
  }
});

adminRouter.patch('/coupons/:id', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid coupon ID.' });
      return;
    }
    const isActive = Boolean(req.body?.isActive);
    const [updated] = await db
      .update(coupons)
      .set({ isActive })
      .where(eq(coupons.id, id))
      .returning();
    res.json({ coupon: updated });
  } catch (error) {
    console.error('Toggle coupon error:', error);
    res.status(500).json({ error: 'Failed to update coupon.' });
  }
});

adminRouter.delete('/coupons/:id', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid coupon ID.' });
      return;
    }
    await db.delete(coupons).where(eq(coupons.id, id));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete coupon error:', error);
    res.status(500).json({ error: 'Failed to delete coupon.' });
  }
});

// ======================== INVENTORY ========================
adminRouter.get('/inventory', async (_req, res) => {
  try {
    const [items, recentTx] = await Promise.all([
      db.select().from(inventory).orderBy(asc(inventory.category), asc(inventory.name)),
      db.select().from(stockTransactions).orderBy(desc(stockTransactions.createdAt)).limit(40),
    ]);
    res.json({ items, transactions: recentTx });
  } catch (error) {
    console.error('Admin inventory error:', error);
    res.status(500).json({ error: 'Failed to load inventory.' });
  }
});

adminRouter.post('/inventory', async (req, res) => {
  try {
    const b = req.body ?? {};
    const name = String(b.name || '').trim();
    const category = String(b.category || 'Supplies').trim();
    const unit = String(b.unit || 'grams').trim();
    if (!name) {
      res.status(400).json({ error: 'Ingredient name is required.' });
      return;
    }
    const [created] = await db
      .insert(inventory)
      .values({
        name,
        category,
        unit,
        currentStock: Math.max(0, Number(b.currentStock || 0)),
        lowStockThreshold: Math.max(0, Number(b.lowStockThreshold || 100)),
        unitCostNpr: Math.max(0, Number(b.unitCostNpr || 0)),
        consumptionPerCup: Math.max(0, Number(b.consumptionPerCup || 0)),
        appliesToAllBeverages: Boolean(b.appliesToAllBeverages),
      })
      .returning();
    res.status(201).json({ item: created });
  } catch (error) {
    console.error('Create inventory error:', error);
    res.status(500).json({ error: 'Failed to add inventory item.' });
  }
});

adminRouter.patch('/inventory/:id/adjust', async (req: AuthRequest, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid inventory ID.' });
      return;
    }
    const delta = Number(req.body?.changeAmount || 0);
    const notes = String(req.body?.notes || 'Manual adjustment').trim();
    const [item] = await db.select().from(inventory).where(eq(inventory.id, id));
    if (!item) {
      res.status(404).json({ error: 'Inventory item not found.' });
      return;
    }

    const newStock = Math.max(0, Number((item.currentStock + delta).toFixed(2)));
    const [updated] = await db
      .update(inventory)
      .set({ currentStock: newStock, updatedAt: new Date() })
      .where(eq(inventory.id, id))
      .returning();

    await db.insert(stockTransactions).values({
      inventoryId: id,
      changeAmount: delta,
      transactionType: delta >= 0 ? 'RESTOCK' : 'MANUAL_ADJUSTMENT',
      notes,
      createdByUserId: req.authUser!.id,
    });

    res.json({ item: updated });
  } catch (error) {
    console.error('Adjust stock error:', error);
    res.status(500).json({ error: 'Failed to adjust inventory stock.' });
  }
});

// ======================== REPORTS & ANALYTICS ========================
adminRouter.get('/reports', async (req, res) => {
  try {
    const range = String(req.query.range || 'monthly').toLowerCase(); // daily | weekly | monthly | yearly
    const [allOrders, allItems, allZones, allAssignments, allRiders, allPayouts] = await Promise.all([
      db.select().from(orders).orderBy(desc(orders.createdAt)),
      db.select().from(orderItems),
      db.select().from(deliveryZones),
      db.select().from(deliveryAssignments),
      db
        .select({
          id: deliveryPersonnel.id,
          fullName: users.fullName,
          phone: deliveryPersonnel.phone,
          compensationMode: deliveryPersonnel.compensationMode,
          monthlySalaryNpr: deliveryPersonnel.monthlySalaryNpr,
          deliveryFeeSharePercent: deliveryPersonnel.deliveryFeeSharePercent,
          perDeliveryFixedNpr: deliveryPersonnel.perDeliveryFixedNpr,
          chaiCommissionType: deliveryPersonnel.chaiCommissionType,
          chaiCommissionValue: deliveryPersonnel.chaiCommissionValue,
          payoutCycle: deliveryPersonnel.payoutCycle,
        })
        .from(deliveryPersonnel)
        .innerJoin(users, eq(deliveryPersonnel.userId, users.id)),
      db.select().from(riderPayouts),
    ]);

    const nowMs = Date.now();
    const windowDays = range === 'daily' ? 1 : range === 'weekly' ? 7 : range === 'yearly' ? 365 : 30;
    const cutoffMs = nowMs - windowDays * 24 * 60 * 60 * 1000;

    const filteredOrders = allOrders.filter((o) => new Date(o.createdAt).getTime() >= cutoffMs);
    const filteredOrderIds = new Set(filteredOrders.map((o) => o.id));
    const filteredItems = allItems.filter((i) => filteredOrderIds.has(i.orderId));

    const activeOrders = filteredOrders.filter(
      (o) => !['CANCELLED', 'REJECTED', 'FAILED_DELIVERY'].includes(o.status),
    );
    const activeOrderIds = new Set(activeOrders.map((o) => o.id));
    const totalRevenueNpr = activeOrders.reduce((s, o) => s + o.grandTotalNpr, 0);
    const totalChaiSubtotalNpr = activeOrders.reduce((s, o) => s + o.subtotalNpr, 0);
    const totalDeliveryFeeNpr = activeOrders.reduce((s, o) => s + o.deliveryChargeNpr, 0);
    const totalDiscountNpr = activeOrders.reduce((s, o) => s + o.discountNpr, 0);

    // Product-wise sales (only non-cancelled active orders)
    const productMap = new Map<string, { name: string; category: string; units: number; revenueNpr: number }>();
    const categoryMap = new Map<string, { category: string; units: number; revenueNpr: number }>();
    const cupsByOrder = new Map<number, number>();
    for (const item of filteredItems) {
      cupsByOrder.set(item.orderId, (cupsByOrder.get(item.orderId) ?? 0) + item.quantity);
      if (!activeOrderIds.has(item.orderId)) continue;
      const p = productMap.get(item.historicalProductName) ?? {
        name: item.historicalProductName,
        category: item.historicalCategoryName,
        units: 0,
        revenueNpr: 0,
      };
      p.units += item.quantity;
      p.revenueNpr += item.lineTotalNpr;
      productMap.set(item.historicalProductName, p);

      const c = categoryMap.get(item.historicalCategoryName) ?? {
        category: item.historicalCategoryName,
        units: 0,
        revenueNpr: 0,
      };
      c.units += item.quantity;
      c.revenueNpr += item.lineTotalNpr;
      categoryMap.set(item.historicalCategoryName, c);
    }

    // Payment method breakdown
    const paymentMap = new Map<string, { method: string; count: number; totalNpr: number }>();
    for (const o of activeOrders) {
      const prev = paymentMap.get(o.paymentMethod) ?? { method: o.paymentMethod, count: 0, totalNpr: 0 };
      prev.count += 1;
      prev.totalNpr += o.grandTotalNpr;
      paymentMap.set(o.paymentMethod, prev);
    }

    // Delivery performance by zone
    const zoneById = new Map(allZones.map((z) => [z.id, z.name]));
    const zonePerf = new Map<string, { zone: string; total: number; delivered: number; failed: number }>();
    for (const o of filteredOrders) {
      const zName = zoneById.get(o.deliveryZoneId) ?? 'Birgunj';
      const prev = zonePerf.get(zName) ?? { zone: zName, total: 0, delivered: 0, failed: 0 };
      prev.total += 1;
      if (o.status === 'DELIVERED') prev.delivered += 1;
      if (o.status === 'FAILED_DELIVERY') prev.failed += 1;
      zonePerf.set(zName, prev);
    }

    // Rider salary + commission performance & payout cost report
    const filteredOrderMap = new Map(filteredOrders.map((o) => [o.id, o]));
    const salaryDays = Math.min(30, windowDays);
    const riderPerformance = allRiders.map((r) => {
      const deliveredMetrics: DeliveredOrderMetrics[] = [];
      for (const a of allAssignments) {
        if (a.deliveryPersonnelId !== r.id) continue;
        const ord = filteredOrderMap.get(a.orderId);
        if (!ord || ord.status !== 'DELIVERED') continue;
        deliveredMetrics.push({
          orderId: ord.id,
          deliveryChargeNpr: ord.deliveryChargeNpr,
          chaiSubtotalNpr: Math.max(0, ord.subtotalNpr - ord.discountNpr),
          cupsCount: cupsByOrder.get(ord.id) ?? 1,
        });
      }

      const plan = sanitizeCompensationPlan({
        compensationMode: r.compensationMode as 'SALARY' | 'COMMISSION' | 'SALARY_PLUS_COMMISSION',
        monthlySalaryNpr: r.monthlySalaryNpr,
        deliveryFeeSharePercent: r.deliveryFeeSharePercent,
        perDeliveryFixedNpr: r.perDeliveryFixedNpr,
        chaiCommissionType: r.chaiCommissionType as 'NONE' | 'PERCENT_OF_SUBTOTAL' | 'PER_CUP',
        chaiCommissionValue: r.chaiCommissionValue,
        payoutCycle: r.payoutCycle as 'MONTHLY' | 'BIWEEKLY' | 'WEEKLY',
      });

      const calc = calculateRiderPeriodPayroll(plan, deliveredMetrics, {
        workingDays: salaryDays,
        daysInPeriod: 30,
      });

      // Scale yearly base salary accurately across 12 months instead of capping at 1 month
      const salaryEnabled =
        plan.compensationMode === 'SALARY' || plan.compensationMode === 'SALARY_PLUS_COMMISSION';
      const scaledBaseSalaryNpr =
        range === 'yearly' && salaryEnabled
          ? plan.monthlySalaryNpr * 12
          : calc.baseSalaryNpr;
      const totalAccruedNpr = scaledBaseSalaryNpr + calc.totalCommissionNpr;

      const paidInWindowNpr = allPayouts
        .filter(
          (p) =>
            p.deliveryPersonnelId === r.id &&
            p.status === 'PAID' &&
            new Date(p.paidAt ?? p.createdAt).getTime() >= cutoffMs,
        )
        .reduce((s, p) => s + p.netPayableNpr, 0);

      return {
        riderId: r.id,
        riderName: r.fullName,
        riderPhone: r.phone,
        compensationMode: plan.compensationMode,
        deliveredOrders: calc.deliveredOrdersCount,
        cupsDelivered: calc.totalCupsDelivered,
        chaiSalesNpr: calc.totalChaiSalesNpr,
        deliveryFeesCollectedNpr: calc.totalDeliveryFeesCollectedNpr,
        baseSalaryNpr: scaledBaseSalaryNpr,
        deliveryFeeCommissionNpr: calc.deliveryFeeCommissionNpr,
        chaiCommissionNpr: calc.chaiCommissionNpr,
        totalAccruedNpr,
        paidInWindowNpr,
      };
    });

    const totalAccruedSalaryNpr = riderPerformance.reduce((s, r) => s + r.baseSalaryNpr, 0);
    const totalAccruedDeliveryCommNpr = riderPerformance.reduce((s, r) => s + r.deliveryFeeCommissionNpr, 0);
    const totalAccruedChaiCommNpr = riderPerformance.reduce((s, r) => s + r.chaiCommissionNpr, 0);
    const totalRiderPayrollCostNpr = totalAccruedSalaryNpr + totalAccruedDeliveryCommNpr + totalAccruedChaiCommNpr;
    const totalPaidPayoutsNpr = riderPerformance.reduce((s, r) => s + r.paidInWindowNpr, 0);
    const netRevenueAfterDeliveryPayrollNpr = totalRevenueNpr - totalRiderPayrollCostNpr;
    const deliveryCostPercentOfRevenue =
      totalRevenueNpr > 0 ? Number(((totalRiderPayrollCostNpr / totalRevenueNpr) * 100).toFixed(1)) : 0;

    res.json({
      range,
      summary: {
        orderCount: filteredOrders.length,
        activeOrderCount: activeOrders.length,
        deliveredCount: filteredOrders.filter((o) => o.status === 'DELIVERED').length,
        cancelledCount: filteredOrders.filter((o) => ['CANCELLED', 'REJECTED'].includes(o.status)).length,
        totalRevenueNpr,
        totalChaiSubtotalNpr,
        totalDeliveryFeeNpr,
        totalDiscountNpr,
        averageOrderValueNpr: activeOrders.length > 0 ? Math.round(totalRevenueNpr / activeOrders.length) : 0,
      },
      payrollSummary: {
        totalAccruedSalaryNpr,
        totalAccruedDeliveryCommNpr,
        totalAccruedChaiCommNpr,
        totalRiderPayrollCostNpr,
        totalPaidPayoutsNpr,
        netRevenueAfterDeliveryPayrollNpr,
        deliveryCostPercentOfRevenue,
      },
      riderPerformance,
      productSales: Array.from(productMap.values()).sort((a, b) => b.revenueNpr - a.revenueNpr),
      categorySales: Array.from(categoryMap.values()).sort((a, b) => b.revenueNpr - a.revenueNpr),
      paymentBreakdown: Array.from(paymentMap.values()),
      deliveryPerformance: Array.from(zonePerf.values()),
    });
  } catch (error) {
    console.error('Admin reports error:', error);
    res.status(500).json({ error: 'Unable to generate sales report.' });
  }
});

// ======================== BUSINESS SETTINGS ========================
adminRouter.get('/settings', async (_req, res) => {
  try {
    await ensureSeeded();
    const settings = await getSettingsMap();
    delete settings['admin_claim_hash'];
    res.json({
      settings,
      envStatus: {
        esewaConfigured: Boolean(process.env['ESEWA_PRODUCT_CODE'] && process.env['ESEWA_SECRET_KEY']),
        khaltiConfigured: Boolean(process.env['KHALTI_SECRET_KEY']),
        fonepayConfigured: Boolean(process.env['FONEPAY_MERCHANT_CODE'] && process.env['FONEPAY_SECRET_KEY']),
        smsConfigured: Boolean(process.env['SMS_PROVIDER_API_KEY']),
        whatsappConfigured: Boolean(process.env['WHATSAPP_BUSINESS_TOKEN']),
      },
    });
  } catch (error) {
    console.error('Load settings error:', error);
    res.status(500).json({ error: 'Failed to load business settings.' });
  }
});

adminRouter.put('/settings', async (req, res) => {
  try {
    const allowedKeys = new Set([
      'business_name',
      'tagline',
      'shop_address',
      'contact_phone',
      'whatsapp_number',
      'contact_email',
      'opening_hours',
      'map_lat',
      'map_lng',
      'map_confirmed',
      'facebook_url',
      'instagram_url',
      'promo_banner_text',
      'promo_banner_active',
      'bank_transfer_details',
      'fonepay_merchant_label',
      'esewa_id',
      'khalti_id',
      'payment_account_name',
      'payment_qr_image',
      'enable_cod',
      'enable_fonepay_qr',
      'enable_esewa',
      'enable_khalti',
      'enable_bank_transfer',
      'sms_enabled',
      'whatsapp_enabled',
      'shop_status',
      'shop_status_message',
      'busy_extra_minutes',
      'loyalty_redeem_max_percent',
      'bulk_discount_min_cups',
      'bulk_discount_percent',
      'app_latest_version',
      'app_release_notes',
      'android_apk_url',
      'app_force_update',
    ]);

    let appUpdateConfigChanged = false;
    const entries = Object.entries(req.body ?? {});
    for (const [key, val] of entries) {
      if (!allowedKeys.has(key)) continue;
      let strVal = String(val ?? '').trim();
      if (key === 'shop_status' && !['OPEN', 'BUSY', 'CLOSED'].includes(strVal)) {
        res.status(400).json({ error: 'Shop status must be OPEN, BUSY, or CLOSED.' });
        return;
      }
      if ((key === 'facebook_url' || key === 'instagram_url') && strVal && !isSafeHttpOrAssetUrl(strVal)) {
        res.status(400).json({ error: `Invalid URL for ${key}` });
        return;
      }
      if (key === 'android_apk_url' && strVal && !isSafeUpdateDownloadUrl(strVal)) {
        res.status(400).json({
          error: 'Android APK URL must be a valid https:// direct download link (e.g., GitHub Releases .apk URL).',
        });
        return;
      }
      if (key === 'app_latest_version' && strVal) {
        strVal = normalizeVersionString(strVal);
      }
      if (key === 'payment_qr_image' && strVal) {
        if (!isSafeUploadedImageOrUrl(strVal)) {
          res.status(400).json({ error: 'QR code must be a PNG, JPEG, or WebP image (under 600KB) or https:// image URL.' });
          return;
        }
      }
      if (
        key === 'app_latest_version' ||
        key === 'app_release_notes' ||
        key === 'android_apk_url' ||
        key === 'app_force_update'
      ) {
        appUpdateConfigChanged = true;
      }
      await upsertSetting(key, strVal);
    }

    const updated = await getSettingsMap();
    delete updated['admin_claim_hash'];
    emitRealtimeEvent(['storefront', 'admin'], {
      type: 'storefront:updated',
      shopStatus: updated['shop_status'],
    });
    if (appUpdateConfigChanged) {
      emitRealtimeEvent(['storefront', 'admin', 'delivery:all'], {
        type: 'app:update-available',
      });
    }
    res.json({ settings: updated });
  } catch (error) {
    console.error('Update settings error:', error);
    res.status(500).json({ error: 'Failed to save settings.' });
  }
});

// ======================== RIDER COD CASH SETTLEMENTS ========================
adminRouter.get('/cod-settlements', async (_req, res) => {
  try {
    const [riders, assignments, allOrders, allItems, allSettlements] = await Promise.all([
      db
        .select({
          id: deliveryPersonnel.id,
          fullName: users.fullName,
          phone: deliveryPersonnel.phone,
          vehicleType: deliveryPersonnel.vehicleType,
        })
        .from(deliveryPersonnel)
        .innerJoin(users, eq(deliveryPersonnel.userId, users.id)),
      db.select().from(deliveryAssignments),
      db.select().from(orders),
      db.select().from(orderItems),
      db.select().from(codSettlements).orderBy(desc(codSettlements.settledAt)),
    ]);

    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const assignmentByOrderId = new Map(assignments.map((a) => [a.orderId, a.deliveryPersonnelId]));
    const itemQtyByOrderId = new Map<number, number>();
    for (const it of allItems) {
      itemQtyByOrderId.set(it.orderId, (itemQtyByOrderId.get(it.orderId) || 0) + it.quantity);
    }
    const riderNameMap = new Map(riders.map((r) => [r.id, r.fullName]));

    const { summary: todaySummary, perRiderToday } = computeDailyCashSummary(
      allOrders.map((o) => ({
        id: o.id,
        status: o.status,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        grandTotalNpr: o.grandTotalNpr,
        createdAt: o.createdAt,
        assignedRiderId: assignmentByOrderId.get(o.id) ?? null,
        itemCount: itemQtyByOrderId.get(o.id) || 0,
      })),
      allSettlements.map((s) => ({
        deliveryPersonnelId: s.deliveryPersonnelId,
        amountNpr: s.amountNpr,
        settledAt: s.settledAt,
      })),
      riders.map((r) => r.id),
    );

    const summaries = riders.map((r) => {
      const riderAssignments = assignments.filter((a) => a.deliveryPersonnelId === r.id);
      let deliveredCodOrders = 0;
      let totalCollectedNpr = 0;
      for (const a of riderAssignments) {
        const ord = orderMap.get(a.orderId);
        if (ord && ord.status === 'DELIVERED' && ord.paymentMethod === 'COD') {
          deliveredCodOrders += 1;
          totalCollectedNpr += ord.grandTotalNpr;
        }
      }
      const totalSettledNpr = allSettlements
        .filter((s) => s.deliveryPersonnelId === r.id)
        .reduce((sum, s) => sum + s.amountNpr, 0);
      const todayStats = perRiderToday.get(r.id);

      return {
        riderId: r.id,
        riderName: r.fullName,
        riderPhone: r.phone,
        vehicleType: r.vehicleType,
        deliveredCodOrders,
        totalCollectedNpr,
        totalSettledNpr,
        unsettledBalanceNpr: Math.max(0, totalCollectedNpr - totalSettledNpr),
        todayCodOrders: todayStats?.todayCodOrders ?? 0,
        todayCollectedNpr: todayStats?.todayCollectedNpr ?? 0,
        todaySettledNpr: todayStats?.todaySettledNpr ?? 0,
        todayUnsettledNpr: todayStats?.todayUnsettledNpr ?? 0,
      };
    });

    res.json({
      todaySummary,
      riders: summaries,
      summaries,
      settlements: allSettlements.slice(0, 60).map((s) => ({
        ...s,
        riderName: riderNameMap.get(s.deliveryPersonnelId) ?? 'Rider',
      })),
    });
  } catch (error) {
    console.error('Load COD settlements error:', error);
    res.status(500).json({ error: 'Unable to load COD settlement ledger.' });
  }
});

adminRouter.post('/cod-settlements', async (req: AuthRequest, res) => {
  try {
    const deliveryPersonnelId = Number(req.body?.deliveryPersonnelId);
    const amountNpr = Math.round(Number(req.body?.amountNpr || 0));
    const ordersCount = Math.max(0, Math.round(Number(req.body?.ordersCount || 0)));
    const notes = String(req.body?.notes || 'End-of-shift COD cash handover').trim().slice(0, 200);

    if (!Number.isInteger(deliveryPersonnelId) || deliveryPersonnelId <= 0) {
      res.status(400).json({ error: 'Please select a delivery rider.' });
      return;
    }
    if (amountNpr <= 0) {
      res.status(400).json({ error: 'Settlement amount must be greater than Rs. 0.' });
      return;
    }

    const [created] = await db
      .insert(codSettlements)
      .values({
        deliveryPersonnelId,
        amountNpr,
        ordersCount,
        notes,
        settledByUserId: req.authUser!.id,
      })
      .returning();

    emitRealtimeEvent(['admin', `delivery:${deliveryPersonnelId}`, 'delivery:all'], {
      type: 'cod:settled',
    });

    res.status(201).json({ settlement: created });
  } catch (error) {
    console.error('Record COD settlement error:', error);
    res.status(500).json({ error: 'Failed to record COD cash settlement.' });
  }
});

// ======================== ADMIN TEA SUBSCRIPTIONS ========================
adminRouter.get('/subscriptions', async (_req, res) => {
  try {
    const [subs, allUsers, allProducts, allVariants, allZones] = await Promise.all([
      db.select().from(teaSubscriptions).orderBy(desc(teaSubscriptions.createdAt)),
      db.select({ id: users.id, fullName: users.fullName }).from(users),
      db.select().from(products),
      db.select().from(productVariants),
      db.select().from(deliveryZones),
    ]);
    const userMap = new Map(allUsers.map((u) => [u.id, u.fullName]));
    const prodMap = new Map(allProducts.map((p) => [p.id, p]));
    const varMap = new Map(allVariants.map((v) => [v.id, v]));
    const zoneMap = new Map(allZones.map((z) => [z.id, z.name]));

    res.json({
      subscriptions: subs.map((s) => ({
        ...s,
        customerName: userMap.get(s.userId) ?? 'Customer',
        zoneName: zoneMap.get(s.deliveryZoneId) ?? 'Birgunj',
        productName: prodMap.get(s.productId)?.name ?? 'Siya Chiya',
        variantLabel: s.variantId ? varMap.get(s.variantId)?.label ?? 'Medium' : 'Medium',
      })),
    });
  } catch (error) {
    console.error('Admin subscriptions error:', error);
    res.status(500).json({ error: 'Unable to load tea subscriptions.' });
  }
});

adminRouter.post('/subscriptions/:id/generate-order', async (req: AuthRequest, res) => {
  try {
    const subId = parsePositiveIntId(req.params.id);
    if (!subId) {
      res.status(400).json({ error: 'Invalid subscription ID.' });
      return;
    }
    const [sub] = await db.select().from(teaSubscriptions).where(eq(teaSubscriptions.id, subId));
    if (!sub || sub.status !== 'ACTIVE') {
      res.status(400).json({ error: 'Only active subscriptions can generate today’s order.' });
      return;
    }

    const now = new Date();
    const ktmOffsetMs = (5 * 60 + 45) * 60 * 1000;
    const ktmNow = new Date(now.getTime() + ktmOffsetMs);
    const todayStr = `${ktmNow.getUTCFullYear()}-${String(ktmNow.getUTCMonth() + 1).padStart(2, '0')}-${String(ktmNow.getUTCDate()).padStart(2, '0')}`;

    if (sub.lastOrderGeneratedDate === todayStr) {
      res.status(409).json({
        error: `Today's order (${todayStr}) has already been generated for this subscription.`,
      });
      return;
    }

    const [[customer], [prod], [zone], allCats] = await Promise.all([
      db.select().from(users).where(eq(users.id, sub.userId)),
      db.select().from(products).where(eq(products.id, sub.productId)),
      db.select().from(deliveryZones).where(eq(deliveryZones.id, sub.deliveryZoneId)),
      db.select().from(productCategories),
    ]);
    if (!customer || !prod || !zone) {
      res.status(400).json({ error: 'Subscription references missing product or delivery zone.' });
      return;
    }
    const cat = allCats.find((c) => c.id === prod.categoryId);

    let variantDelta = 0;
    let variantLabel = 'Regular';
    if (sub.variantId) {
      const [v] = await db.select().from(productVariants).where(eq(productVariants.id, sub.variantId));
      if (v) {
        variantDelta = v.priceDeltaNpr;
        variantLabel = v.label;
      }
    }

    const unitPriceNpr = prod.basePriceNpr + variantDelta;
    const subtotalNpr = unitPriceNpr * sub.quantity;
    const deliveryChargeNpr =
      zone.freeDeliveryMinOrderNpr > 0 && subtotalNpr >= zone.freeDeliveryMinOrderNpr
        ? 0
        : zone.deliveryChargeNpr;
    const grandTotalNpr = subtotalNpr + deliveryChargeNpr;

    const isBeverage = (cat?.slug ?? '') !== 'snacks-bakery';
    const usesKulhad =
      prod.slug.includes('matka') ||
      sub.customizationsSummary.toLowerCase().includes('kulhad');

    const createdOrder = await db.transaction(async (tx) => {
      // Atomic guard prevents duplicate same-day dispatch on double-clicks
      const locked = await tx
        .update(teaSubscriptions)
        .set({ lastOrderGeneratedDate: todayStr, updatedAt: new Date() })
        .where(
          sql`${teaSubscriptions.id} = ${sub.id} AND ${teaSubscriptions.status} = 'ACTIVE' AND (${teaSubscriptions.lastOrderGeneratedDate} IS NULL OR ${teaSubscriptions.lastOrderGeneratedDate} <> ${todayStr})`,
        )
        .returning({ id: teaSubscriptions.id });

      if (locked.length === 0) {
        return null;
      }

      const [{ maxId }] = await tx
        .select({ maxId: sql<number>`COALESCE(MAX(${orders.id}), 0)::int` })
        .from(orders);
      let orderNumber = formatOrderNumber(now, maxId + 1);
      const existingNum = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.orderNumber, orderNumber))
        .limit(1);
      if (existingNum.length > 0) {
        orderNumber = `${orderNumber}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      }

      const [ord] = await tx
        .insert(orders)
        .values({
          orderNumber,
          userId: customer.id,
          isGuest: false,
          customerName: customer.fullName,
          customerPhone: sub.customerPhone,
          altPhone: '',
          deliveryZoneId: zone.id,
          deliveryAddress: sub.deliveryAddress,
          areaTole: sub.areaTole,
          landmark: sub.landmark,
          mapLink: '',
          deliveryInstructions: `Daily Tea Subscription (${sub.cadence} · ${sub.deliverySlot})`,
          subtotalNpr,
          discountNpr: 0,
          deliveryChargeNpr,
          grandTotalNpr,
          status: 'ORDER_CONFIRMED',
          paymentMethod: 'COD',
          paymentStatus: 'CASH_ON_DELIVERY',
          estimatedDeliveryMinutes: zone.estimatedMinutes,
          isScheduled: true,
          scheduledFor: `Today (${todayStr}) ${sub.deliverySlot}`,
          isSampleData: false,
        })
        .returning();

      await tx.insert(orderItems).values({
        orderId: ord.id,
        productId: prod.id,
        historicalProductName: prod.name,
        historicalCategoryName: cat?.name ?? 'Tea',
        historicalVariantLabel: variantLabel,
        historicalUnitPriceNpr: unitPriceNpr,
        customizationsSummary: sub.customizationsSummary,
        customizationsJson: sub.customizationsJson,
        quantity: sub.quantity,
        lineTotalNpr: subtotalNpr,
      });

      await tx.insert(payments).values({
        orderId: ord.id,
        method: 'COD',
        status: 'CASH_ON_DELIVERY',
        amountNpr: grandTotalNpr,
        transactionRef: generateTransactionRef(orderNumber, 'COD'),
      });

      await consumeInventoryForOrder(tx, {
        orderId: ord.id,
        orderNumber,
        totalBeverageCups: isBeverage ? sub.quantity : 0,
        totalKulhads: usesKulhad ? sub.quantity : 0,
      });

      return ord;
    });

    if (!createdOrder) {
      res.status(409).json({
        error: `Today's order (${todayStr}) has already been generated for this subscription.`,
      });
      return;
    }

    emitRealtimeEvent(['admin', `order:${createdOrder.orderNumber}`], {
      type: 'order:created',
      orderNumber: createdOrder.orderNumber,
      orderId: createdOrder.id,
      status: createdOrder.status,
      customerName: customer.fullName,
      grandTotalNpr,
      zoneName: zone.name,
    });

    res.status(201).json({ order: createdOrder, orderNumber: createdOrder.orderNumber });
  } catch (error) {
    console.error('Generate subscription order error:', error);
    res.status(500).json({ error: 'Unable to generate today’s subscription order.' });
  }
});
