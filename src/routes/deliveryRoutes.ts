import { Router } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  codSettlements,
  deliveryAssignments,
  deliveryPersonnel,
  deliveryZones,
  notifications,
  orderItems,
  orders,
  payments,
  riderPayouts,
} from '../db/schema.ts';
import { requireRole, type AuthRequest } from '../middleware/auth.ts';
import { emitRealtimeEvent } from '../lib/realtime.ts';
import {
  canTransitionOrderStatus,
  parsePositiveIntId,
  type OrderStatus,
} from '../utils/pricing.ts';
import {
  calculateRiderPeriodPayroll,
  sanitizeCompensationPlan,
  type DeliveredOrderMetrics,
} from '../utils/payroll.ts';

export const deliveryRouter = Router();

deliveryRouter.use(requireRole(['DELIVERY', 'ADMIN']));

// GET /api/delivery/assigned - View assigned orders for the logged-in delivery partner (or all assigned if admin)
deliveryRouter.get('/assigned', async (req: AuthRequest, res) => {
  try {
    const u = req.authUser!;
    let assignments;
    let currentRiderId: number | null = null;

    if (u.role === 'ADMIN') {
      assignments = await db
        .select()
        .from(deliveryAssignments)
        .orderBy(desc(deliveryAssignments.assignedAt))
        .limit(50);
    } else {
      const [rider] = await db
        .select()
        .from(deliveryPersonnel)
        .where(eq(deliveryPersonnel.userId, u.id));
      if (!rider) {
        res.json({
          deliveries: [],
          rider: null,
          codSummary: { deliveredCodOrders: 0, totalCollectedNpr: 0, totalSettledNpr: 0, unsettledBalanceNpr: 0 },
        });
        return;
      }
      currentRiderId = rider.id;
      assignments = await db
        .select()
        .from(deliveryAssignments)
        .where(eq(deliveryAssignments.deliveryPersonnelId, rider.id))
        .orderBy(desc(deliveryAssignments.assignedAt));
    }

    const settlements = currentRiderId
      ? await db
          .select()
          .from(codSettlements)
          .where(eq(codSettlements.deliveryPersonnelId, currentRiderId))
          .orderBy(desc(codSettlements.settledAt))
      : await db.select().from(codSettlements).orderBy(desc(codSettlements.settledAt)).limit(30);

    if (assignments.length === 0) {
      const totalSettledNpr = settlements.reduce((s, r) => s + r.amountNpr, 0);
      res.json({
        deliveries: [],
        codSummary: {
          deliveredCodOrders: 0,
          totalCollectedNpr: 0,
          totalSettledNpr,
          unsettledBalanceNpr: 0,
        },
        settlements,
      });
      return;
    }

    const orderIds = assignments.map((a) => a.orderId);
    const [orderRows, itemRows, zoneRows] = await Promise.all([
      db.select().from(orders).where(inArray(orders.id, orderIds)),
      db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
      db.select().from(deliveryZones),
    ]);

    const orderById = new Map(orderRows.map((o) => [o.id, o]));
    const zoneById = new Map(zoneRows.map((z) => [z.id, z.name]));
    const itemsByOrder = new Map<number, typeof itemRows>();
    for (const i of itemRows) {
      const list = itemsByOrder.get(i.orderId) ?? [];
      list.push(i);
      itemsByOrder.set(i.orderId, list);
    }

    let deliveredCodOrders = 0;
    let totalCollectedNpr = 0;
    const deliveries = assignments
      .map((a) => {
        const order = orderById.get(a.orderId);
        if (!order) return null;
        if (order.status === 'DELIVERED' && order.paymentMethod === 'COD') {
          deliveredCodOrders += 1;
          totalCollectedNpr += order.grandTotalNpr;
        }
        return {
          assignmentId: a.id,
          assignmentStatus: a.status,
          deliveryNotes: a.deliveryNotes,
          assignedAt: a.assignedAt,
          pickedUpAt: a.pickedUpAt,
          deliveredAt: a.deliveredAt,
          order: {
            ...order,
            zoneName: zoneById.get(order.deliveryZoneId) ?? 'Birgunj',
            items: itemsByOrder.get(order.id) ?? [],
          },
        };
      })
      .filter(Boolean);

    const totalSettledNpr = settlements.reduce((s, r) => s + r.amountNpr, 0);

    res.json({
      deliveries,
      codSummary: {
        deliveredCodOrders,
        totalCollectedNpr,
        totalSettledNpr,
        unsettledBalanceNpr: Math.max(0, totalCollectedNpr - totalSettledNpr),
      },
      settlements: settlements.slice(0, 15),
    });
  } catch (error) {
    console.error('Fetch assigned deliveries error:', error);
    res.status(500).json({ error: 'Unable to load assigned deliveries.' });
  }
});

// PATCH /api/delivery/orders/:orderId/status - Delivery personnel updates delivery progress
deliveryRouter.patch('/orders/:orderId/status', async (req: AuthRequest, res) => {
  try {
    const orderId = parsePositiveIntId(req.params.orderId);
    if (!orderId) {
      res.status(400).json({ error: 'Invalid order ID.' });
      return;
    }
    const nextStatus = String(req.body?.status || '').toUpperCase() as OrderStatus;
    const deliveryNotes = String(req.body?.deliveryNotes || '').trim();

    const allowedDeliveryStatuses: OrderStatus[] = [
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'FAILED_DELIVERY',
    ];
    if (!allowedDeliveryStatuses.includes(nextStatus)) {
      res.status(400).json({
        error: 'Delivery staff can update status to OUT_FOR_DELIVERY, DELIVERED, or FAILED_DELIVERY.',
      });
      return;
    }

    const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const [assignment] = await db
      .select()
      .from(deliveryAssignments)
      .where(eq(deliveryAssignments.orderId, orderId));

    if (!assignment) {
      res.status(404).json({ error: 'No delivery assignment found for this order.' });
      return;
    }

    if (req.authUser!.role === 'DELIVERY') {
      const [rider] = await db
        .select()
        .from(deliveryPersonnel)
        .where(eq(deliveryPersonnel.userId, req.authUser!.id));
      if (!rider || rider.id !== assignment.deliveryPersonnelId) {
        res.status(403).json({ error: 'You are not assigned to this delivery.' });
        return;
      }
    }

    if (!canTransitionOrderStatus(order.status as OrderStatus, nextStatus)) {
      res.status(400).json({
        error: `Cannot move order from ${order.status} directly to ${nextStatus}.`,
      });
      return;
    }

    // Idempotent no-op if already in target status (only save notes if provided)
    if (order.status === nextStatus) {
      if (deliveryNotes) {
        await db
          .update(deliveryAssignments)
          .set({ deliveryNotes })
          .where(eq(deliveryAssignments.id, assignment.id));
      }
      res.json({ ok: true, status: nextStatus });
      return;
    }

    const now = new Date();
    const orderUpdate: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: now,
    };
    if (nextStatus === 'DELIVERED' && order.paymentMethod === 'COD') {
      orderUpdate.paymentStatus = 'PAID';
    }

    const transitioned = await db.transaction(async (tx) => {
      const [updatedOrder] = await tx
        .update(orders)
        .set(orderUpdate)
        .where(and(eq(orders.id, orderId), eq(orders.status, order.status)))
        .returning({ id: orders.id });

      if (!updatedOrder) {
        return false;
      }

      if (nextStatus === 'DELIVERED' && order.paymentMethod === 'COD') {
        await tx
          .update(payments)
          .set({ status: 'PAID', verifiedAt: now, updatedAt: now })
          .where(eq(payments.orderId, orderId));
      }

      await tx
        .update(deliveryAssignments)
        .set({
          status: nextStatus,
          deliveryNotes: deliveryNotes || assignment.deliveryNotes,
          pickedUpAt: nextStatus === 'OUT_FOR_DELIVERY' ? now : assignment.pickedUpAt,
          deliveredAt: nextStatus === 'DELIVERED' ? now : assignment.deliveredAt,
        })
        .where(eq(deliveryAssignments.id, assignment.id));

      if (nextStatus === 'DELIVERED') {
        await tx
          .update(deliveryPersonnel)
          .set({ totalDeliveries: sql`${deliveryPersonnel.totalDeliveries} + 1` })
          .where(eq(deliveryPersonnel.id, assignment.deliveryPersonnelId));
      }

      const statusLabel = nextStatus.replace(/_/g, ' ').toLowerCase();
      await tx.insert(notifications).values([
        {
          audience: 'ADMIN',
          orderId,
          channel: 'IN_APP',
          title: `Delivery Update: ${order.orderNumber}`,
          message: `Order ${order.orderNumber} is now ${statusLabel}.`,
        },
        ...(order.userId
          ? [
              {
                userId: order.userId,
                audience: 'CUSTOMER',
                orderId,
                channel: 'IN_APP',
                title:
                  nextStatus === 'OUT_FOR_DELIVERY'
                    ? `Your Chiya is Out for Delivery!`
                    : nextStatus === 'DELIVERED'
                      ? `Order ${order.orderNumber} Delivered`
                      : `Delivery Attempt Failed`,
                message:
                  nextStatus === 'OUT_FOR_DELIVERY'
                    ? `Our Birgunj delivery rider has picked up order ${order.orderNumber} and is on the way.`
                    : nextStatus === 'DELIVERED'
                      ? `Enjoy your fresh Siya Chiya! Thank you for ordering.`
                      : `Delivery could not be completed. ${deliveryNotes || 'Please contact Siya Chiya support.'}`,
              },
            ]
          : []),
      ]);

      return true;
    });

    if (!transitioned) {
      res.status(409).json({ error: 'Order status was updated by another request. Please refresh.' });
      return;
    }

    emitRealtimeEvent(
      ['admin', `order:${order.orderNumber}`, `delivery:${assignment.deliveryPersonnelId}`, 'delivery:all'],
      {
        type: 'order:updated',
        orderNumber: order.orderNumber,
        orderId,
        status: nextStatus,
      },
    );

    res.json({ ok: true, status: nextStatus });
  } catch (error) {
    console.error('Delivery status update error:', error);
    res.status(500).json({ error: 'Unable to update delivery status.' });
  }
});

// GET /api/delivery/earnings - Rider's own compensation plan, current-month live earnings & payslip history
deliveryRouter.get('/earnings', async (req: AuthRequest, res) => {
  try {
    const u = req.authUser!;
    const [rider] = await db
      .select()
      .from(deliveryPersonnel)
      .where(eq(deliveryPersonnel.userId, u.id));

    if (!rider) {
      res.json({ plan: null, currentMonth: null, payouts: [] });
      return;
    }

    const plan = sanitizeCompensationPlan({
      compensationMode: rider.compensationMode as 'SALARY' | 'COMMISSION' | 'SALARY_PLUS_COMMISSION',
      monthlySalaryNpr: rider.monthlySalaryNpr,
      deliveryFeeSharePercent: rider.deliveryFeeSharePercent,
      perDeliveryFixedNpr: rider.perDeliveryFixedNpr,
      chaiCommissionType: rider.chaiCommissionType as 'NONE' | 'PERCENT_OF_SUBTOTAL' | 'PER_CUP',
      chaiCommissionValue: rider.chaiCommissionValue,
      payoutCycle: rider.payoutCycle as 'MONTHLY' | 'BIWEEKLY' | 'WEEKLY',
    });

    const now = new Date();
    const ktmOffsetMs = (5 * 60 + 45) * 60 * 1000;
    const ktmNow = new Date(now.getTime() + ktmOffsetMs);
    const monthStartMs = Date.UTC(ktmNow.getUTCFullYear(), ktmNow.getUTCMonth(), 1, 0, 0, 0) - ktmOffsetMs;
    const periodLabel = `${ktmNow.getUTCFullYear()}-${String(ktmNow.getUTCMonth() + 1).padStart(2, '0')}`;

    const [assignments, payouts] = await Promise.all([
      db
        .select()
        .from(deliveryAssignments)
        .where(eq(deliveryAssignments.deliveryPersonnelId, rider.id)),
      db
        .select()
        .from(riderPayouts)
        .where(eq(riderPayouts.deliveryPersonnelId, rider.id))
        .orderBy(desc(riderPayouts.createdAt))
        .limit(24),
    ]);

    const orderIds = assignments.map((a) => a.orderId);
    let deliveredMetrics: DeliveredOrderMetrics[] = [];
    if (orderIds.length > 0) {
      const [orderRows, itemRows] = await Promise.all([
        db.select().from(orders).where(inArray(orders.id, orderIds)),
        db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
      ]);
      const orderMap = new Map(orderRows.map((o) => [o.id, o]));
      const cupsByOrder = new Map<number, number>();
      for (const i of itemRows) {
        cupsByOrder.set(i.orderId, (cupsByOrder.get(i.orderId) ?? 0) + i.quantity);
      }

      for (const a of assignments) {
        const ord = orderMap.get(a.orderId);
        if (!ord || ord.status !== 'DELIVERED') continue;
        const ts = new Date(a.deliveredAt ?? ord.updatedAt ?? ord.createdAt).getTime();
        if (ts < monthStartMs) continue;
        deliveredMetrics.push({
          orderId: ord.id,
          deliveryChargeNpr: ord.deliveryChargeNpr,
          chaiSubtotalNpr: Math.max(0, ord.subtotalNpr - ord.discountNpr),
          cupsCount: cupsByOrder.get(ord.id) ?? 1,
        });
      }
    }

    const currentMonth = calculateRiderPeriodPayroll(plan, deliveredMetrics, {
      workingDays: 30,
      daysInPeriod: 30,
    });

    res.json({
      periodLabel,
      plan,
      currentMonth,
      payouts,
    });
  } catch (error) {
    console.error('Delivery earnings load error:', error);
    res.status(500).json({ error: 'Unable to load rider earnings.' });
  }
});
