import crypto from 'node:crypto';
import { Router } from 'express';
import { and, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  coupons,
  customerProfiles,
  deliveryAssignments,
  deliveryPersonnel,
  deliveryZones,
  notifications,
  orderItems,
  orders,
  payments,
  productCategories,
  productCustomizations,
  products,
  productVariants,
  users,
} from '../db/schema.ts';
import { ensureSeeded, getSettingsMap } from '../db/seed.ts';
import { optionalAuth, requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  buildEsewaPaymentRequest,
  generateTransactionRef,
  initiateKhaltiPayment,
  verifyEsewaTransaction,
  verifyKhaltiPayment,
} from '../lib/payments.ts';
import { emitRealtimeEvent } from '../lib/realtime.ts';
import {
  consumeInventoryForOrder,
  restoreOrderResourcesOnCancel,
} from '../lib/orderIntegrity.ts';
import {
  calculateOrderTotals,
  calculateUnitPriceNpr,
  canCustomerCancelOrder,
  formatOrderNumber,
  isSafeHttpOrAssetUrl,
  isValidNepalMobile,
  matchesOrderPhone,
  sanitizeSelectedCustomizations,
  type CustomizationDelta,
  type OrderStatus,
  type PaymentMethod,
} from '../utils/pricing.ts';

export const orderRouter = Router();

interface CheckoutItemInput {
  productId: number;
  variantId?: number | null;
  quantity: number;
  customizationIds?: number[];
}

// POST /api/orders - Create an order with strict server-side NPR price calculation & inventory consumption
orderRouter.post('/', optionalAuth, async (req: AuthRequest, res) => {
  try {
    await ensureSeeded();
    const body = req.body ?? {};
    const customerName = String(body.customerName || '').trim();
    const customerPhone = String(body.customerPhone || '').trim();
    const altPhone = String(body.altPhone || '').trim();
    const deliveryZoneId = Number(body.deliveryZoneId);
    const deliveryAddress = String(body.deliveryAddress || '').trim();
    const areaTole = String(body.areaTole || '').trim();
    const landmark = String(body.landmark || '').trim();
    const mapLink = String(body.mapLink || '').trim();
    const deliveryInstructions = String(body.deliveryInstructions || '').trim();
    const couponCode = body.couponCode ? String(body.couponCode).trim().toUpperCase() : null;
    const paymentMethod = String(body.paymentMethod || 'COD').toUpperCase() as PaymentMethod;
    const customerPaymentRef = String(body.customerPaymentRef || '').trim().slice(0, 80);
    const itemsInput: CheckoutItemInput[] = Array.isArray(body.items) ? body.items : [];

    // Validate required checkout fields
    if (customerName.length < 2) {
      res.status(400).json({ error: 'Customer full name is required.' });
      return;
    }
    if (!isValidNepalMobile(customerPhone)) {
      res.status(400).json({ error: 'Please enter a valid Nepal mobile number (e.g. 98XXXXXXXX).' });
      return;
    }
    if (altPhone && !isValidNepalMobile(altPhone)) {
      res.status(400).json({ error: 'Alternative phone number is not a valid Nepal number.' });
      return;
    }
    if (!Number.isInteger(deliveryZoneId) || deliveryZoneId <= 0) {
      res.status(400).json({ error: 'Please select a Birgunj delivery zone.' });
      return;
    }
    if (!deliveryAddress || !areaTole) {
      res.status(400).json({ error: 'Delivery address and Area / Tole are required.' });
      return;
    }
    if (mapLink && !isSafeHttpOrAssetUrl(mapLink)) {
      res.status(400).json({ error: 'Map link must be a valid https:// URL.' });
      return;
    }
    if (itemsInput.length === 0) {
      res.status(400).json({ error: 'Your cart is empty.' });
      return;
    }
    const validMethods: PaymentMethod[] = ['COD', 'ESEWA', 'KHALTI', 'FONEPAY_QR', 'BANK_TRANSFER'];
    if (!validMethods.includes(paymentMethod)) {
      res.status(400).json({ error: 'Unsupported payment method.' });
      return;
    }

    const isScheduled = Boolean(body.isScheduled);
    const scheduledFor = isScheduled ? String(body.scheduledFor || '').trim().slice(0, 80) : null;
    const requestedLoyaltyPoints = Math.max(0, Math.floor(Number(body.redeemLoyaltyPoints || 0)));

    if (isScheduled && !scheduledFor) {
      res.status(400).json({ error: 'Please select a scheduled delivery time slot.' });
      return;
    }

    const currentSettings = await getSettingsMap();
    if (currentSettings['shop_status'] === 'CLOSED') {
      res.status(400).json({
        error:
          currentSettings['shop_status_message'] ||
          'Siya Chiya Birgunj is currently closed for new orders. Please check back during opening hours.',
      });
      return;
    }

    const methodSettingKey: Record<PaymentMethod, string> = {
      COD: 'enable_cod',
      FONEPAY_QR: 'enable_fonepay_qr',
      ESEWA: 'enable_esewa',
      KHALTI: 'enable_khalti',
      BANK_TRANSFER: 'enable_bank_transfer',
    };
    if (currentSettings[methodSettingKey[paymentMethod]] === 'false') {
      res.status(400).json({ error: 'This payment method is currently disabled. Please choose another available payment option.' });
      return;
    }

    // Validate Birgunj Delivery Zone
    const [zone] = await db.select().from(deliveryZones).where(eq(deliveryZones.id, deliveryZoneId));
    if (!zone || !zone.isActive) {
      res.status(400).json({ error: 'Delivery is currently unavailable in the selected Birgunj area.' });
      return;
    }

    // Fetch referenced products, variants, categories, and customizations from PostgreSQL
    const productIds = Array.from(new Set(itemsInput.map((i) => Number(i.productId)).filter(Boolean)));
    const dbProducts = await db.select().from(products).where(inArray(products.id, productIds));
    const productMap = new Map(dbProducts.map((p) => [p.id, p]));

    const dbCategories = await db.select().from(productCategories);
    const categoryMap = new Map(dbCategories.map((c) => [c.id, c]));

    const dbVariants = await db
      .select()
      .from(productVariants)
      .where(inArray(productVariants.productId, productIds));
    const variantMap = new Map(dbVariants.map((v) => [v.id, v]));

    const dbCustomizations = await db
      .select()
      .from(productCustomizations)
      .where(eq(productCustomizations.isAvailable, true));

    // Build authoritative server-priced line items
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
      isBeverage: boolean;
      usesKulhad: boolean;
      bulkMinQty: number;
      bulkDiscountPercent: number;
    }> = [];

    for (const item of itemsInput) {
      const qty = Math.max(1, Math.min(50, Math.round(Number(item.quantity) || 1)));
      const prod = productMap.get(Number(item.productId));
      if (!prod) {
        res.status(400).json({ error: 'One of the items in your cart no longer exists.' });
        return;
      }
      if (!prod.isAvailable) {
        res.status(400).json({ error: `"${prod.name}" is currently out of stock and cannot be ordered.` });
        return;
      }

      let variantDelta = 0;
      let variantLabel = 'Regular';
      if (item.variantId) {
        const variant = variantMap.get(Number(item.variantId));
        if (!variant || variant.productId !== prod.id || !variant.isAvailable) {
          res.status(400).json({ error: `Selected size for "${prod.name}" is unavailable.` });
          return;
        }
        variantDelta = variant.priceDeltaNpr;
        variantLabel = variant.label;
      }

      const rawCustomIds = Array.isArray(item.customizationIds)
        ? item.customizationIds.map((cid) => Number(cid))
        : [];
      const sanitizedCustoms = sanitizeSelectedCustomizations(
        prod.id,
        rawCustomIds,
        dbCustomizations,
      );
      const selectedCustoms: CustomizationDelta[] = sanitizedCustoms.map((c) => ({
        groupName: c.groupName,
        optionLabel: c.optionLabel,
        priceDeltaNpr: c.priceDeltaNpr,
      }));

      const unitPriceNpr = calculateUnitPriceNpr(prod.basePriceNpr, variantDelta, selectedCustoms);
      const lineTotalNpr = unitPriceNpr * qty;
      const cat = categoryMap.get(prod.categoryId);
      const groupDisplay: Record<string, string> = {
        sugar: 'Sugar',
        milk: 'Milk',
        strength: 'Tea',
        ginger: 'Ginger',
      };
      const summary = selectedCustoms
        .map((c) =>
          c.optionLabel === 'Normal' || c.optionLabel === 'Light' || c.optionLabel === 'Strong'
            ? `${c.optionLabel} ${groupDisplay[c.groupName] || ''}`.trim()
            : c.optionLabel,
        )
        .join(', ');
      const usesKulhad =
        prod.slug.includes('matka') ||
        selectedCustoms.some((c) => c.optionLabel.toLowerCase().includes('kulhad'));

      builtItems.push({
        productId: prod.id,
        historicalProductName: prod.name,
        historicalCategoryName: cat?.name ?? 'Tea',
        historicalVariantLabel: variantLabel,
        historicalUnitPriceNpr: unitPriceNpr,
        customizationsSummary: summary,
        customizationsJson: JSON.stringify(selectedCustoms),
        quantity: qty,
        lineTotalNpr,
        isBeverage: (cat?.slug ?? '') !== 'snacks-bakery',
        usesKulhad,
        bulkMinQty: prod.bulkMinQty || 0,
        bulkDiscountPercent: prod.bulkDiscountPercent || 0,
      });
    }

    // Validate coupon if provided
    let couponRecord = null;
    if (couponCode) {
      const [foundCoupon] = await db.select().from(coupons).where(eq(coupons.code, couponCode));
      if (!foundCoupon) {
        res.status(400).json({ error: `Coupon code "${couponCode}" is invalid.` });
        return;
      }
      couponRecord = foundCoupon;
    }

    // Check first-order eligibility for logged-in user or phone (excluding cancelled/rejected orders)
    const previousOrders = await db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          req.authUser
            ? eq(orders.userId, req.authUser.id)
            : eq(orders.customerPhone, customerPhone),
          notInArray(orders.status, ['CANCELLED', 'REJECTED']),
        ),
      )
      .limit(1);
    const isFirstOrder = previousOrders.length === 0;

    // Fetch customer's live loyalty points if logged in and requesting redemption
    let availableLoyaltyPoints = 0;
    if (req.authUser && requestedLoyaltyPoints > 0) {
      const [profileRow] = await db
        .select({ loyaltyPoints: customerProfiles.loyaltyPoints })
        .from(customerProfiles)
        .where(eq(customerProfiles.userId, req.authUser.id));
      availableLoyaltyPoints = profileRow?.loyaltyPoints ?? 0;
    }

    const totals = calculateOrderTotals({
      items: builtItems.map((i) => ({
        unitPriceNpr: i.historicalUnitPriceNpr,
        quantity: i.quantity,
        bulkMinQty: i.bulkMinQty,
        bulkDiscountPercent: i.bulkDiscountPercent,
      })),
      coupon: couponRecord
        ? {
            code: couponRecord.code,
            discountType: couponRecord.discountType as 'PERCENTAGE' | 'FIXED',
            discountValue: couponRecord.discountValue,
            minOrderNpr: couponRecord.minOrderNpr,
            maxDiscountNpr: couponRecord.maxDiscountNpr,
            firstOrderOnly: couponRecord.firstOrderOnly,
            expiresAt: couponRecord.expiresAt,
            usageLimit: couponRecord.usageLimit,
            usedCount: couponRecord.usedCount,
            isActive: couponRecord.isActive,
          }
        : null,
      zone: {
        deliveryChargeNpr: zone.deliveryChargeNpr,
        freeDeliveryMinOrderNpr: zone.freeDeliveryMinOrderNpr,
        isActive: zone.isActive,
      },
      isFirstOrder,
      bulkOptions: {
        minCups: Number(currentSettings['bulk_discount_min_cups'] || 10),
        discountPercent: Number(currentSettings['bulk_discount_percent'] || 10),
      },
      loyaltyOptions: {
        availablePoints: availableLoyaltyPoints,
        requestedPoints: req.authUser ? requestedLoyaltyPoints : 0,
        maxPercent: Number(currentSettings['loyalty_redeem_max_percent'] || 25),
        minPoints: 20,
      },
    });

    if (couponRecord && !totals.couponValid) {
      res.status(400).json({ error: totals.couponReason || 'Coupon cannot be applied to this order.' });
      return;
    }

    const initialPaymentStatus = paymentMethod === 'COD' ? 'CASH_ON_DELIVERY' : 'PENDING';
    const busyExtra =
      currentSettings['shop_status'] === 'BUSY'
        ? Math.max(0, Math.round(Number(currentSettings['busy_extra_minutes'] || 15)))
        : 0;
    const estimatedDeliveryMinutes = zone.estimatedMinutes + busyExtra;

    const totalBeverageCups = builtItems
      .filter((i) => i.isBeverage)
      .reduce((sum, i) => sum + i.quantity, 0);
    const totalKulhads = builtItems
      .filter((i) => i.usesKulhad)
      .reduce((sum, i) => sum + i.quantity, 0);

    // Execute all state mutations atomically in a single PostgreSQL transaction
    let txResult: {
      createdOrder: typeof orders.$inferSelect;
      paymentRecord: typeof payments.$inferSelect;
      orderNumber: string;
      transactionRef: string;
    };

    try {
      txResult = await db.transaction(async (tx) => {
        // 1. Atomically reserve/deduct redeemed loyalty points
        if (req.authUser && totals.loyaltyPointsRedeemed > 0) {
          const deducted = await tx
            .update(customerProfiles)
            .set({
              loyaltyPoints: sql`${customerProfiles.loyaltyPoints} - ${totals.loyaltyPointsRedeemed}`,
              updatedAt: new Date(),
            })
            .where(
              sql`${customerProfiles.userId} = ${req.authUser.id} AND ${customerProfiles.loyaltyPoints} >= ${totals.loyaltyPointsRedeemed}`,
            )
            .returning({ id: customerProfiles.id });
          if (deducted.length === 0) {
            throw new Error('TX_USER_ERROR:Insufficient loyalty points balance. Please refresh and try again.');
          }
        }

        // 2. Atomically increment coupon usage respecting usageLimit
        if (couponRecord) {
          const updatedCoupon = await tx
            .update(coupons)
            .set({ usedCount: sql`${coupons.usedCount} + 1` })
            .where(
              sql`${coupons.id} = ${couponRecord.id} AND ${coupons.isActive} = true AND (${coupons.usageLimit} IS NULL OR ${coupons.usedCount} < ${coupons.usageLimit})`,
            )
            .returning({ id: coupons.id });
          if (updatedCoupon.length === 0) {
            throw new Error('TX_USER_ERROR:This coupon has reached its usage limit or is no longer active.');
          }
        }

        // 3. Generate collision-proof sequential Order ID based on MAX(id)
        const now = new Date();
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
          const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
          orderNumber = `${orderNumber}-${suffix}`;
        }

        // 4. Insert order
        const [createdOrder] = await tx
          .insert(orders)
          .values({
            orderNumber,
            userId: req.authUser?.id ?? null,
            isGuest: !req.authUser,
            customerName,
            customerPhone,
            altPhone,
            deliveryZoneId: zone.id,
            deliveryAddress,
            areaTole,
            landmark,
            mapLink,
            deliveryInstructions,
            subtotalNpr: totals.subtotalNpr,
            discountNpr: totals.discountNpr,
            bulkDiscountNpr: totals.bulkDiscountNpr,
            loyaltyPointsRedeemed: totals.loyaltyPointsRedeemed,
            loyaltyDiscountNpr: totals.loyaltyDiscountNpr,
            deliveryChargeNpr: totals.deliveryChargeNpr,
            grandTotalNpr: totals.grandTotalNpr,
            couponCode: couponRecord ? couponRecord.code : null,
            status: 'ORDER_PLACED',
            paymentMethod,
            paymentStatus: initialPaymentStatus,
            estimatedDeliveryMinutes,
            isScheduled,
            scheduledFor,
            isSampleData: false,
          })
          .returning();

        // 5. Insert order items with historical snapshots
        await tx.insert(orderItems).values(
          builtItems.map((i) => ({
            orderId: createdOrder.id,
            productId: i.productId,
            historicalProductName: i.historicalProductName,
            historicalCategoryName: i.historicalCategoryName,
            historicalVariantLabel: i.historicalVariantLabel,
            historicalUnitPriceNpr: i.historicalUnitPriceNpr,
            customizationsSummary: i.customizationsSummary,
            customizationsJson: i.customizationsJson,
            quantity: i.quantity,
            lineTotalNpr: i.lineTotalNpr,
          })),
        );

        // 6. Create payment transaction record
        const transactionRef = generateTransactionRef(orderNumber, paymentMethod);
        const [paymentRecord] = await tx
          .insert(payments)
          .values({
            orderId: createdOrder.id,
            method: paymentMethod,
            status: initialPaymentStatus,
            amountNpr: totals.grandTotalNpr,
            transactionRef,
            gatewayTransactionId: customerPaymentRef || null,
          })
          .returning();

        // 7. Award loyalty points (1 point per Rs. 20 spent) for registered customers
        if (req.authUser) {
          const earnedPoints = Math.floor(totals.grandTotalNpr / 20);
          if (earnedPoints > 0) {
            await tx
              .update(customerProfiles)
              .set({
                loyaltyPoints: sql`${customerProfiles.loyaltyPoints} + ${earnedPoints}`,
                updatedAt: new Date(),
              })
              .where(eq(customerProfiles.userId, req.authUser.id));
          }
        }

        // 8. Automatic inventory consumption for beverage cups & kulhads
        await consumeInventoryForOrder(tx, {
          orderId: createdOrder.id,
          orderNumber,
          totalBeverageCups,
          totalKulhads,
        });

        // 9. Notifications for Admin and Customer
        await tx.insert(notifications).values([
          {
            audience: 'ADMIN',
            orderId: createdOrder.id,
            channel: 'IN_APP',
            title: `New Order ${orderNumber}`,
            message: `${customerName} (${zone.name}) ordered Rs. ${totals.grandTotalNpr} via ${paymentMethod}.`,
          },
          ...(req.authUser
            ? [
                {
                  userId: req.authUser.id,
                  audience: 'CUSTOMER',
                  orderId: createdOrder.id,
                  channel: 'IN_APP',
                  title: `Order Placed: ${orderNumber}`,
                  message: `Your Siya Chiya order (Rs. ${totals.grandTotalNpr}) has been received. Estimated delivery to ${zone.name}: ${estimatedDeliveryMinutes} mins.`,
                },
              ]
            : []),
        ]);

        return { createdOrder, paymentRecord, orderNumber, transactionRef };
      });
    } catch (txErr) {
      if (txErr instanceof Error && txErr.message.startsWith('TX_USER_ERROR:')) {
        res.status(400).json({ error: txErr.message.replace('TX_USER_ERROR:', '') });
        return;
      }
      throw txErr;
    }

    const { createdOrder, paymentRecord, orderNumber, transactionRef } = txResult;

    // Real Payment Gateway Initiation (never simulates paid!)
    const settings = await getSettingsMap();
    const appBaseUrl = process.env['APP_URL'] || `${req.protocol}://${req.get('host')}`;
    let paymentAction: Record<string, unknown> = {
      method: paymentMethod,
      status: initialPaymentStatus,
      transactionRef,
    };

    if (paymentMethod === 'ESEWA') {
      const esewaReq = buildEsewaPaymentRequest({
        amountNpr: totals.grandTotalNpr,
        transactionUuid: transactionRef,
        successUrl: `${appBaseUrl}/?track=${encodeURIComponent(orderNumber)}&esewa=callback`,
        failureUrl: `${appBaseUrl}/?track=${encodeURIComponent(orderNumber)}&esewa=failed`,
      });
      paymentAction = {
        ...paymentAction,
        ...esewaReq,
        message: esewaReq.ready
          ? undefined
          : 'Pay directly via eSewa QR or eSewa ID below, then enter your Transaction ID or share your screenshot on WhatsApp for quick confirmation.',
      };
    } else if (paymentMethod === 'KHALTI') {
      const khaltiReq = await initiateKhaltiPayment({
        amountNpr: totals.grandTotalNpr,
        purchaseOrderId: orderNumber,
        purchaseOrderName: `Siya Chiya Order ${orderNumber}`,
        customerName,
        customerPhone,
        returnUrl: `${appBaseUrl}/?track=${encodeURIComponent(orderNumber)}&khalti=callback`,
        websiteUrl: appBaseUrl,
      });
      if (khaltiReq.pidx) {
        await db
          .update(payments)
          .set({ gatewayTransactionId: khaltiReq.pidx, updatedAt: new Date() })
          .where(eq(payments.id, paymentRecord.id));
      }
      paymentAction = {
        ...paymentAction,
        ...khaltiReq,
        message: khaltiReq.ready
          ? undefined
          : 'Pay directly via Khalti QR or Khalti ID below, then enter your Transaction ID or share your screenshot on WhatsApp for quick confirmation.',
      };
    } else if (paymentMethod === 'FONEPAY_QR') {
      paymentAction = {
        ...paymentAction,
        ready: false,
        merchantLabel: settings['fonepay_merchant_label'] || 'Siya Chiya Birgunj',
        message:
          'Scan the Siya Chiya QR code below and enter your payment Reference ID (or share the screenshot on WhatsApp) so we can verify your payment.',
      };
    } else if (paymentMethod === 'BANK_TRANSFER') {
      paymentAction = {
        ...paymentAction,
        ready: false,
        bankDetails: settings['bank_transfer_details'],
        message:
          'Transfer the grand total with your Order ID as remarks, then submit your transfer reference ID below for verification.',
      };
    }

    emitRealtimeEvent(['admin', `order:${orderNumber}`], {
      type: 'order:created',
      orderNumber,
      orderId: createdOrder.id,
      status: createdOrder.status,
      customerName,
      grandTotalNpr: totals.grandTotalNpr,
      zoneName: zone.name,
    });

    res.status(201).json({
      order: {
        ...createdOrder,
        zoneName: zone.name,
        items: builtItems,
        payment: paymentRecord,
      },
      payment: paymentAction,
    });
  } catch (error) {
    console.error('Create order error:', error);
    res.status(500).json({ error: 'Unable to place your order right now. Please try again.' });
  }
});

// GET /api/orders/track?orderNumber=SC-...&phone=...
orderRouter.get('/track', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const orderNumber = String(req.query.orderNumber || '').trim().toUpperCase();
    const phone = String(req.query.phone || '').trim();

    if (!orderNumber) {
      res.status(400).json({ error: 'Order ID is required to track your order.' });
      return;
    }

    const [order] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber));
    if (!order) {
      res.status(404).json({ error: 'Order not found. Please verify your Order ID.' });
      return;
    }

    // Privacy check: allow owner, ADMIN, DELIVERY, or matching phone number (min 4 digits or full normalized match)
    const isPrivileged =
      req.authUser &&
      (req.authUser.role === 'ADMIN' ||
        req.authUser.role === 'DELIVERY' ||
        order.userId === req.authUser.id);
    if (!isPrivileged) {
      if (!matchesOrderPhone(order.customerPhone, phone, 'track')) {
        res.status(403).json({
          error: 'Enter your registered mobile number (or exact last 4 digits) to view tracking details.',
        });
        return;
      }
    }

    const [items, zoneRows, paymentRows, assignmentRows] = await Promise.all([
      db.select().from(orderItems).where(eq(orderItems.orderId, order.id)),
      db.select().from(deliveryZones).where(eq(deliveryZones.id, order.deliveryZoneId)),
      db.select().from(payments).where(eq(payments.orderId, order.id)).orderBy(desc(payments.createdAt)),
      db
        .select({
          status: deliveryAssignments.status,
          assignedAt: deliveryAssignments.assignedAt,
          pickedUpAt: deliveryAssignments.pickedUpAt,
          deliveredAt: deliveryAssignments.deliveredAt,
          deliveryNotes: deliveryAssignments.deliveryNotes,
          riderName: users.fullName,
          riderPhone: deliveryPersonnel.phone,
          vehicleType: deliveryPersonnel.vehicleType,
          vehicleNumber: deliveryPersonnel.vehicleNumber,
        })
        .from(deliveryAssignments)
        .innerJoin(deliveryPersonnel, eq(deliveryAssignments.deliveryPersonnelId, deliveryPersonnel.id))
        .innerJoin(users, eq(deliveryPersonnel.userId, users.id))
        .where(eq(deliveryAssignments.orderId, order.id)),
    ]);

    res.json({
      order: {
        ...order,
        zoneName: zoneRows[0]?.name ?? 'Birgunj',
        items,
        payment: paymentRows[0] ?? null,
        deliveryAssignment: assignmentRows[0] ?? null,
      },
    });
  } catch (error) {
    console.error('Track order error:', error);
    res.status(500).json({ error: 'Unable to fetch order tracking details.' });
  }
});

// GET /api/orders/my - Authenticated customer's order history
orderRouter.get('/my', requireAuth, async (req: AuthRequest, res) => {
  try {
    const userOrders = await db
      .select()
      .from(orders)
      .where(eq(orders.userId, req.authUser!.id))
      .orderBy(desc(orders.createdAt))
      .limit(50);

    if (userOrders.length === 0) {
      res.json({ orders: [] });
      return;
    }

    const orderIds = userOrders.map((o) => o.id);
    const [allItems, allZones] = await Promise.all([
      db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
      db.select().from(deliveryZones),
    ]);

    const itemsByOrder = new Map<number, typeof allItems>();
    for (const i of allItems) {
      const list = itemsByOrder.get(i.orderId) ?? [];
      list.push(i);
      itemsByOrder.set(i.orderId, list);
    }
    const zoneById = new Map(allZones.map((z) => [z.id, z.name]));

    res.json({
      orders: userOrders.map((o) => ({
        ...o,
        zoneName: zoneById.get(o.deliveryZoneId) ?? 'Birgunj',
        items: itemsByOrder.get(o.id) ?? [],
      })),
    });
  } catch (error) {
    console.error('Fetch customer orders error:', error);
    res.status(500).json({ error: 'Unable to load your order history.' });
  }
});

// POST /api/orders/:orderNumber/verify-payment - Real server-side gateway verification
orderRouter.post('/:orderNumber/verify-payment', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const orderNumber = String(req.params.orderNumber || '').toUpperCase();
    const [order] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const [payment] = await db
      .select()
      .from(payments)
      .where(eq(payments.orderId, order.id))
      .orderBy(desc(payments.createdAt));

    if (!payment) {
      res.status(404).json({ error: 'No payment record found for this order.' });
      return;
    }

    if (payment.status === 'PAID') {
      res.json({ verified: true, status: 'PAID', gatewayRef: payment.gatewayTransactionId ?? undefined });
      return;
    }

    let result: { verified: boolean; status: string; gatewayRef?: string; raw?: unknown; error?: string } = {
      verified: false,
      status: payment.status,
      error: 'Automatic verification is supported for eSewa and Khalti when merchant keys are configured.',
    };

    if (payment.method === 'ESEWA') {
      result = await verifyEsewaTransaction({
        transactionUuid: payment.transactionRef,
        totalAmountNpr: payment.amountNpr,
      });
    } else if (payment.method === 'KHALTI') {
      // Lock verification to the server-initiated pidx to prevent cross-order pidx replay
      const storedPidx = String(payment.gatewayTransactionId || '').trim();
      const suppliedPidx = String(req.body?.pidx || '').trim();
      if (!storedPidx) {
        res.status(400).json({ error: 'No server-initiated Khalti session exists for this order.' });
        return;
      }
      if (suppliedPidx && suppliedPidx !== storedPidx) {
        res.status(403).json({ error: 'Khalti payment reference does not match this order.' });
        return;
      }
      result = await verifyKhaltiPayment(storedPidx, payment.amountNpr);
    }

    if (result.verified) {
      await db
        .update(payments)
        .set({
          status: 'PAID',
          gatewayTransactionId: result.gatewayRef ?? payment.gatewayTransactionId,
          gatewayPayloadJson: JSON.stringify(result.raw ?? {}),
          verifiedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(payments.id, payment.id));

      await db
        .update(orders)
        .set({ paymentStatus: 'PAID', updatedAt: new Date() })
        .where(eq(orders.id, order.id));

      await db.insert(notifications).values({
        audience: 'ADMIN',
        orderId: order.id,
        channel: 'IN_APP',
        title: `Payment Verified: ${order.orderNumber}`,
        message: `Rs. ${payment.amountNpr} via ${payment.method} verified by gateway.`,
      });
    }

    res.json(result);
  } catch (error) {
    console.error('Verify payment error:', error);
    res.status(500).json({ error: 'Payment verification failed.' });
  }
});

// POST /api/orders/:orderNumber/payment-proof - Customer submits direct QR/Wallet/Bank Transaction Reference ID for manual Admin verification
orderRouter.post('/:orderNumber/payment-proof', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const orderNumber = String(req.params.orderNumber || '').trim().toUpperCase();
    const referenceId = String(req.body?.referenceId || '').trim().slice(0, 80);
    const phone = String(req.body?.phone || '').trim();

    if (referenceId.length < 3) {
      res.status(400).json({ error: 'Please enter a valid payment Transaction / Reference ID (at least 3 characters).' });
      return;
    }

    const [order] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const isPrivileged =
      req.authUser &&
      (req.authUser.role === 'ADMIN' || order.userId === req.authUser.id);
    if (!isPrivileged) {
      if (!matchesOrderPhone(order.customerPhone, phone, 'mutate')) {
        res.status(403).json({
          error: 'Enter the full mobile number used for this order to submit payment reference.',
        });
        return;
      }
    }

    const [payment] = await db
      .select()
      .from(payments)
      .where(eq(payments.orderId, order.id))
      .orderBy(desc(payments.createdAt));

    if (!payment) {
      res.status(404).json({ error: 'No payment record found for this order.' });
      return;
    }

    const [updated] = await db
      .update(payments)
      .set({
        gatewayTransactionId: referenceId,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, payment.id))
      .returning();

    await db.insert(notifications).values({
      audience: 'ADMIN',
      orderId: order.id,
      channel: 'IN_APP',
      title: `Payment Ref Received: ${order.orderNumber}`,
      message: `${order.customerName} submitted ${order.paymentMethod.replace(/_/g, ' ')} ref "${referenceId}" for Rs. ${order.grandTotalNpr}.`,
    });

    emitRealtimeEvent(['admin', `order:${order.orderNumber}`], {
      type: 'order:updated',
      orderNumber: order.orderNumber,
      orderId: order.id,
      status: order.status,
    });

    res.json({ payment: updated });
  } catch (error) {
    console.error('Submit payment proof error:', error);
    res.status(500).json({ error: 'Unable to save payment reference right now.' });
  }
});

// POST /api/orders/:orderNumber/cancel - Customer self-cancel before preparation starts (restores stock & loyalty points)
orderRouter.post('/:orderNumber/cancel', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const orderNumber = String(req.params.orderNumber || '').trim().toUpperCase();
    const phone = String(req.body?.phone || '').trim();
    const reason = String(req.body?.reason || 'Cancelled by customer before preparation').trim().slice(0, 200);

    const [order] = await db.select().from(orders).where(eq(orders.orderNumber, orderNumber));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const isPrivileged =
      req.authUser &&
      (req.authUser.role === 'ADMIN' || order.userId === req.authUser.id);
    if (!isPrivileged) {
      if (!matchesOrderPhone(order.customerPhone, phone, 'mutate')) {
        res.status(403).json({
          error: 'Enter the full mobile number used for this order to cancel it.',
        });
        return;
      }
    }

    if (!canCustomerCancelOrder(order.status as OrderStatus)) {
      res.status(400).json({
        error:
          'Preparation has already started for this order, so self-cancellation is closed. Please call or WhatsApp Siya Chiya Birgunj directly.',
      });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      // Atomic conditional update guarantees stock/loyalty/coupon restoration runs at most once
      const [cancelled] = await tx
        .update(orders)
        .set({
          status: 'CANCELLED',
          cancelledReason: reason,
          cancelledBy: req.authUser?.role === 'ADMIN' ? 'ADMIN' : 'CUSTOMER',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(orders.id, order.id),
            inArray(orders.status, ['ORDER_PLACED', 'ORDER_CONFIRMED']),
          ),
        )
        .returning();

      if (!cancelled) {
        return null;
      }

      await restoreOrderResourcesOnCancel(tx, cancelled);

      await tx.insert(notifications).values({
        audience: 'ADMIN',
        orderId: order.id,
        channel: 'IN_APP',
        title: `Order Cancelled: ${order.orderNumber}`,
        message: `${order.customerName} cancelled order before preparation. Reason: ${reason}`,
      });

      return cancelled;
    });

    if (!updated) {
      res.status(409).json({
        error: 'This order has already been cancelled or moved into preparation.',
      });
      return;
    }

    emitRealtimeEvent(['admin', `order:${order.orderNumber}`], {
      type: 'order:updated',
      orderNumber: order.orderNumber,
      orderId: order.id,
      status: 'CANCELLED',
    });

    res.json({ order: updated });
  } catch (error) {
    console.error('Customer cancel order error:', error);
    res.status(500).json({ error: 'Unable to cancel order right now.' });
  }
});
