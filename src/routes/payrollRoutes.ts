import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  deliveryAssignments,
  deliveryPersonnel,
  notifications,
  orderItems,
  orders,
  riderPayouts,
  users,
} from '../db/schema.ts';
import { requireRole, type AuthRequest } from '../middleware/auth.ts';
import { emitRealtimeEvent } from '../lib/realtime.ts';
import {
  calculateRiderPeriodPayroll,
  sanitizeCompensationPlan,
  type DeliveredOrderMetrics,
  type PayoutPaymentMethod,
} from '../utils/payroll.ts';
import { parsePositiveIntId } from '../utils/pricing.ts';

export const payrollRouter = Router();

payrollRouter.use(requireRole(['ADMIN']));

const VALID_METHODS: PayoutPaymentMethod[] = ['CASH', 'BANK_TRANSFER', 'ESEWA', 'KHALTI'];

function parseDateBounds(startRaw?: unknown, endRaw?: unknown): {
  periodStart: Date;
  periodEnd: Date;
  daysInPeriod: number;
  periodLabel: string;
} {
  const now = new Date();
  const ktmOffsetMs = (5 * 60 + 45) * 60 * 1000;
  const ktmNow = new Date(now.getTime() + ktmOffsetMs);
  const year = ktmNow.getUTCFullYear();
  const month = ktmNow.getUTCMonth();

  const defaultStart = new Date(Date.UTC(year, month, 1, 0, 0, 0) - ktmOffsetMs);
  const defaultEnd = new Date(Date.UTC(year, month + 1, 0, 23, 59, 59, 999) - ktmOffsetMs);

  let periodStart = defaultStart;
  let periodEnd = defaultEnd;
  let periodLabel = `${year}-${String(month + 1).padStart(2, '0')}`;

  if (typeof startRaw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startRaw.trim())) {
    const parsed = new Date(`${startRaw.trim()}T00:00:00+05:45`);
    if (!Number.isNaN(parsed.getTime())) periodStart = parsed;
  }
  if (typeof endRaw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(endRaw.trim())) {
    const parsed = new Date(`${endRaw.trim()}T23:59:59.999+05:45`);
    if (!Number.isNaN(parsed.getTime())) periodEnd = parsed;
  }

  if (periodEnd.getTime() < periodStart.getTime()) {
    periodEnd = new Date(periodStart.getTime() + 24 * 60 * 60 * 1000 - 1);
  }

  const diffDays = Math.max(
    1,
    Math.floor((periodEnd.getTime() - periodStart.getTime()) / (24 * 60 * 60 * 1000)) + 1,
  );
  const daysInPeriod = diffDays >= 28 && diffDays <= 31 ? 30 : Math.min(31, diffDays);

  if (typeof startRaw === 'string' && typeof endRaw === 'string' && startRaw && endRaw) {
    periodLabel = startRaw.slice(0, 7) === endRaw.slice(0, 7) && diffDays >= 28
      ? startRaw.slice(0, 7)
      : `${startRaw} to ${endRaw}`;
  }

  return { periodStart, periodEnd, daysInPeriod, periodLabel };
}

// GET /api/admin/payroll/preview - Live salary + commission calculation for every rider over a period
payrollRouter.get('/preview', async (req, res) => {
  try {
    const { periodStart, periodEnd, daysInPeriod, periodLabel } = parseDateBounds(
      req.query.startDate,
      req.query.endDate,
    );

    const [riders, assignments, allOrders, allItems, allPayouts] = await Promise.all([
      db
        .select({
          id: deliveryPersonnel.id,
          userId: deliveryPersonnel.userId,
          fullName: users.fullName,
          phone: deliveryPersonnel.phone,
          vehicleType: deliveryPersonnel.vehicleType,
          vehicleNumber: deliveryPersonnel.vehicleNumber,
          isAvailable: deliveryPersonnel.isAvailable,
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
        .innerJoin(users, eq(deliveryPersonnel.userId, users.id)),
      db.select().from(deliveryAssignments),
      db.select().from(orders),
      db.select().from(orderItems),
      db.select().from(riderPayouts).orderBy(desc(riderPayouts.createdAt)),
    ]);

    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const cupsByOrder = new Map<number, number>();
    for (const item of allItems) {
      cupsByOrder.set(item.orderId, (cupsByOrder.get(item.orderId) ?? 0) + item.quantity);
    }

    const startMs = periodStart.getTime();
    const endMs = periodEnd.getTime();

    const riderRows = riders.map((r) => {
      const plan = sanitizeCompensationPlan({
        compensationMode: r.compensationMode as 'SALARY' | 'COMMISSION' | 'SALARY_PLUS_COMMISSION',
        monthlySalaryNpr: r.monthlySalaryNpr,
        deliveryFeeSharePercent: r.deliveryFeeSharePercent,
        perDeliveryFixedNpr: r.perDeliveryFixedNpr,
        chaiCommissionType: r.chaiCommissionType as 'NONE' | 'PERCENT_OF_SUBTOTAL' | 'PER_CUP',
        chaiCommissionValue: r.chaiCommissionValue,
        payoutCycle: r.payoutCycle as 'MONTHLY' | 'BIWEEKLY' | 'WEEKLY',
      });

      const deliveredMetrics: DeliveredOrderMetrics[] = [];
      for (const a of assignments) {
        if (a.deliveryPersonnelId !== r.id) continue;
        const ord = orderMap.get(a.orderId);
        if (!ord || ord.status !== 'DELIVERED') continue;
        const ts = new Date(a.deliveredAt ?? ord.updatedAt ?? ord.createdAt).getTime();
        if (ts < startMs || ts > endMs) continue;

        deliveredMetrics.push({
          orderId: ord.id,
          deliveryChargeNpr: ord.deliveryChargeNpr,
          chaiSubtotalNpr: Math.max(0, ord.subtotalNpr - ord.discountNpr),
          cupsCount: cupsByOrder.get(ord.id) ?? 1,
        });
      }

      const calc = calculateRiderPeriodPayroll(plan, deliveredMetrics, {
        workingDays: daysInPeriod,
        daysInPeriod,
      });

      const periodPayouts = allPayouts.filter(
        (p) =>
          p.deliveryPersonnelId === r.id &&
          p.status === 'PAID' &&
          new Date(p.periodEnd).getTime() >= startMs &&
          new Date(p.periodStart).getTime() <= endMs,
      );
      const alreadyPaidNpr = periodPayouts.reduce((sum, p) => sum + p.netPayableNpr, 0);

      return {
        riderId: r.id,
        riderName: r.fullName,
        riderPhone: r.phone,
        vehicleType: r.vehicleType,
        vehicleNumber: r.vehicleNumber,
        plan,
        metrics: calc,
        alreadyPaidNpr,
        remainingBalanceNpr: Math.max(0, calc.netPayableNpr - alreadyPaidNpr),
      };
    });

    const totals = riderRows.reduce(
      (acc, row) => {
        acc.totalBaseSalaryNpr += row.metrics.baseSalaryNpr;
        acc.totalDeliveryCommissionNpr += row.metrics.deliveryFeeCommissionNpr;
        acc.totalChaiCommissionNpr += row.metrics.chaiCommissionNpr;
        acc.totalGrossPayrollNpr += row.metrics.grossEarningsNpr;
        acc.totalAlreadyPaidNpr += row.alreadyPaidNpr;
        acc.totalRemainingNpr += row.remainingBalanceNpr;
        acc.totalDeliveredOrders += row.metrics.deliveredOrdersCount;
        acc.totalCupsDelivered += row.metrics.totalCupsDelivered;
        acc.totalDeliveryFeesCollectedNpr += row.metrics.totalDeliveryFeesCollectedNpr;
        acc.totalChaiSalesNpr += row.metrics.totalChaiSalesNpr;
        return acc;
      },
      {
        totalBaseSalaryNpr: 0,
        totalDeliveryCommissionNpr: 0,
        totalChaiCommissionNpr: 0,
        totalGrossPayrollNpr: 0,
        totalAlreadyPaidNpr: 0,
        totalRemainingNpr: 0,
        totalDeliveredOrders: 0,
        totalCupsDelivered: 0,
        totalDeliveryFeesCollectedNpr: 0,
        totalChaiSalesNpr: 0,
      },
    );

    const riderNameMap = new Map(riders.map((r) => [r.id, { name: r.fullName, phone: r.phone }]));

    res.json({
      period: {
        label: periodLabel,
        startIso: periodStart.toISOString(),
        endIso: periodEnd.toISOString(),
        daysInPeriod,
      },
      totals,
      riders: riderRows,
      payoutHistory: allPayouts.slice(0, 60).map((p) => ({
        ...p,
        riderName: riderNameMap.get(p.deliveryPersonnelId)?.name ?? 'Rider',
        riderPhone: riderNameMap.get(p.deliveryPersonnelId)?.phone ?? '',
      })),
    });
  } catch (error) {
    console.error('Payroll preview error:', error);
    res.status(500).json({ error: 'Unable to calculate delivery payroll.' });
  }
});

// POST /api/admin/payroll/distribute - Create and distribute a verified salary + commission payout
payrollRouter.post('/distribute', async (req: AuthRequest, res) => {
  try {
    const b = req.body ?? {};
    const deliveryPersonnelId = Number(b.deliveryPersonnelId);
    if (!Number.isInteger(deliveryPersonnelId) || deliveryPersonnelId <= 0) {
      res.status(400).json({ error: 'Please select a delivery rider.' });
      return;
    }

    const [rider] = await db
      .select({
        id: deliveryPersonnel.id,
        userId: deliveryPersonnel.userId,
        fullName: users.fullName,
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
      .where(eq(deliveryPersonnel.id, deliveryPersonnelId));

    if (!rider) {
      res.status(404).json({ error: 'Delivery partner not found.' });
      return;
    }

    const { periodStart, periodEnd, daysInPeriod: defaultDays, periodLabel: defaultLabel } = parseDateBounds(
      b.startDate,
      b.endDate,
    );
    const periodLabel = String(b.periodLabel || defaultLabel).trim().slice(0, 60);
    const daysInPeriod = Math.max(1, Math.min(366, Math.round(Number(b.daysInPeriod || defaultDays))));
    const workingDays = Math.max(0, Math.min(daysInPeriod, Math.round(Number(b.workingDays ?? daysInPeriod))));
    const bonusNpr = Math.max(0, Math.round(Number(b.bonusNpr || 0)));
    const deductionNpr = Math.max(0, Math.round(Number(b.deductionNpr || 0)));
    const status = String(b.status || 'PAID').toUpperCase() === 'DRAFT' ? 'DRAFT' : 'PAID';
    const rawMethod = String(b.paymentMethod || 'CASH').toUpperCase() as PayoutPaymentMethod;
    const paymentMethod: PayoutPaymentMethod = VALID_METHODS.includes(rawMethod) ? rawMethod : 'CASH';
    const paymentReference = String(b.paymentReference || '').trim().slice(0, 120);
    const notes = String(b.notes || '').trim().slice(0, 300);

    // Server-authoritative recalculation of delivered orders for this rider in the pay period
    const [assignments, allOrders, allItems] = await Promise.all([
      db
        .select()
        .from(deliveryAssignments)
        .where(eq(deliveryAssignments.deliveryPersonnelId, deliveryPersonnelId)),
      db.select().from(orders),
      db.select().from(orderItems),
    ]);

    const orderMap = new Map(allOrders.map((o) => [o.id, o]));
    const cupsByOrder = new Map<number, number>();
    for (const item of allItems) {
      cupsByOrder.set(item.orderId, (cupsByOrder.get(item.orderId) ?? 0) + item.quantity);
    }

    const startMs = periodStart.getTime();
    const endMs = periodEnd.getTime();
    const deliveredMetrics: DeliveredOrderMetrics[] = [];
    for (const a of assignments) {
      const ord = orderMap.get(a.orderId);
      if (!ord || ord.status !== 'DELIVERED') continue;
      const ts = new Date(a.deliveredAt ?? ord.updatedAt ?? ord.createdAt).getTime();
      if (ts < startMs || ts > endMs) continue;
      deliveredMetrics.push({
        orderId: ord.id,
        deliveryChargeNpr: ord.deliveryChargeNpr,
        chaiSubtotalNpr: Math.max(0, ord.subtotalNpr - ord.discountNpr),
        cupsCount: cupsByOrder.get(ord.id) ?? 1,
      });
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

    const calc = calculateRiderPeriodPayroll(plan, deliveredMetrics, {
      workingDays,
      daysInPeriod,
      bonusNpr,
      deductionNpr,
    });

    const now = new Date();
    const [created] = await db
      .insert(riderPayouts)
      .values({
        deliveryPersonnelId,
        periodLabel,
        periodStart,
        periodEnd,
        compensationModeSnapshot: plan.compensationMode,
        workingDays: calc.workingDays,
        daysInPeriod: calc.daysInPeriod,
        deliveredOrdersCount: calc.deliveredOrdersCount,
        totalCupsDelivered: calc.totalCupsDelivered,
        totalChaiSalesNpr: calc.totalChaiSalesNpr,
        totalDeliveryFeesCollectedNpr: calc.totalDeliveryFeesCollectedNpr,
        baseSalaryNpr: calc.baseSalaryNpr,
        deliveryFeeCommissionNpr: calc.deliveryFeeCommissionNpr,
        chaiCommissionNpr: calc.chaiCommissionNpr,
        bonusNpr: calc.bonusNpr,
        deductionNpr: calc.deductionNpr,
        netPayableNpr: calc.netPayableNpr,
        status,
        paymentMethod,
        paymentReference,
        notes,
        createdByUserId: req.authUser!.id,
        paidAt: status === 'PAID' ? now : null,
      })
      .returning();

    if (status === 'PAID') {
      await db.insert(notifications).values({
        userId: rider.userId,
        audience: 'DELIVERY',
        channel: 'IN_APP',
        title: `Salary & Commission Paid (${periodLabel})`,
        message: `Rs. ${calc.netPayableNpr.toLocaleString('en-NP')} distributed via ${paymentMethod.replace(/_/g, ' ')}.`,
      });
    }

    emitRealtimeEvent(['admin', `delivery:${deliveryPersonnelId}`, 'delivery:all'], {
      type: 'payroll:updated',
      payoutId: created.id,
    });

    res.status(201).json({ payout: { ...created, riderName: rider.fullName } });
  } catch (error) {
    console.error('Distribute payroll error:', error);
    res.status(500).json({ error: 'Unable to record salary & commission payout.' });
  }
});

// PATCH /api/admin/payroll/payouts/:id - Mark a draft payout as PAID or update reference/notes
payrollRouter.patch('/payouts/:id', async (req, res) => {
  try {
    const id = parsePositiveIntId(req.params.id);
    if (!id) {
      res.status(400).json({ error: 'Invalid payout ID.' });
      return;
    }
    const [existing] = await db.select().from(riderPayouts).where(eq(riderPayouts.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Payout record not found.' });
      return;
    }

    const b = req.body ?? {};
    const update: Record<string, unknown> = {};
    if (b.status === 'PAID' || b.status === 'DRAFT') {
      update.status = b.status;
      if (b.status === 'PAID' && !existing.paidAt) {
        update.paidAt = new Date();
      } else if (b.status === 'DRAFT') {
        update.paidAt = null;
      }
    }
    if (b.paymentMethod) {
      const m = String(b.paymentMethod).toUpperCase() as PayoutPaymentMethod;
      if (VALID_METHODS.includes(m)) update.paymentMethod = m;
    }
    if (b.paymentReference !== undefined) {
      update.paymentReference = String(b.paymentReference).trim().slice(0, 120);
    }
    if (b.notes !== undefined) {
      update.notes = String(b.notes).trim().slice(0, 300);
    }

    const [updated] = await db
      .update(riderPayouts)
      .set(update)
      .where(eq(riderPayouts.id, id))
      .returning();

    if (existing.status !== 'PAID' && updated.status === 'PAID') {
      const [riderRow] = await db
        .select({ userId: deliveryPersonnel.userId })
        .from(deliveryPersonnel)
        .where(eq(deliveryPersonnel.id, existing.deliveryPersonnelId));
      if (riderRow) {
        await db.insert(notifications).values({
          userId: riderRow.userId,
          audience: 'DELIVERY',
          channel: 'IN_APP',
          title: `Salary & Commission Paid (${updated.periodLabel})`,
          message: `Rs. ${updated.netPayableNpr.toLocaleString('en-NP')} marked as paid via ${updated.paymentMethod.replace(/_/g, ' ')}.`,
        });
      }
    }

    emitRealtimeEvent(['admin', `delivery:${existing.deliveryPersonnelId}`, 'delivery:all'], {
      type: 'payroll:updated',
      payoutId: id,
    });

    res.json({ payout: updated });
  } catch (error) {
    console.error('Update payout error:', error);
    res.status(500).json({ error: 'Unable to update payout.' });
  }
});
