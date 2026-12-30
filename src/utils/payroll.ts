export type CompensationMode = 'SALARY' | 'COMMISSION' | 'SALARY_PLUS_COMMISSION';
export type ChaiCommissionType = 'NONE' | 'PERCENT_OF_SUBTOTAL' | 'PER_CUP';
export type PayoutCycle = 'MONTHLY' | 'BIWEEKLY' | 'WEEKLY';
export type PayoutPaymentMethod = 'CASH' | 'BANK_TRANSFER' | 'ESEWA' | 'KHALTI';

export interface RiderCompensationPlan {
  compensationMode: CompensationMode;
  monthlySalaryNpr: number;
  deliveryFeeSharePercent: number; // 0 to 100 (% of customer delivery charge)
  perDeliveryFixedNpr: number; // Fixed NPR per completed delivery (applies even if delivery was free)
  chaiCommissionType: ChaiCommissionType;
  chaiCommissionValue: number; // % of tea subtotal OR NPR per cup
  payoutCycle: PayoutCycle;
}

export interface DeliveredOrderMetrics {
  orderId?: number;
  deliveryChargeNpr: number;
  chaiSubtotalNpr: number; // net tea/item subtotal before delivery charge
  cupsCount: number;
}

export interface OrderCommissionBreakdown {
  deliveryFeeCommissionNpr: number;
  chaiCommissionNpr: number;
  totalOrderCommissionNpr: number;
}

export interface RiderPeriodPayrollResult {
  deliveredOrdersCount: number;
  totalCupsDelivered: number;
  totalChaiSalesNpr: number;
  totalDeliveryFeesCollectedNpr: number;
  workingDays: number;
  daysInPeriod: number;
  baseSalaryNpr: number;
  deliveryFeeCommissionNpr: number;
  chaiCommissionNpr: number;
  totalCommissionNpr: number;
  bonusNpr: number;
  deductionNpr: number;
  grossEarningsNpr: number;
  netPayableNpr: number;
  avgEarningsPerDeliveryNpr: number;
}

const VALID_MODES: CompensationMode[] = ['SALARY', 'COMMISSION', 'SALARY_PLUS_COMMISSION'];
const VALID_CHAI_TYPES: ChaiCommissionType[] = ['NONE', 'PERCENT_OF_SUBTOTAL', 'PER_CUP'];
const VALID_CYCLES: PayoutCycle[] = ['MONTHLY', 'BIWEEKLY', 'WEEKLY'];

export function sanitizeCompensationPlan(raw: Partial<RiderCompensationPlan>): RiderCompensationPlan {
  const modeRaw = String(raw.compensationMode || 'SALARY_PLUS_COMMISSION').toUpperCase() as CompensationMode;
  const compensationMode: CompensationMode = VALID_MODES.includes(modeRaw)
    ? modeRaw
    : 'SALARY_PLUS_COMMISSION';

  const chaiTypeRaw = String(raw.chaiCommissionType || 'NONE').toUpperCase() as ChaiCommissionType;
  const chaiCommissionType: ChaiCommissionType = VALID_CHAI_TYPES.includes(chaiTypeRaw)
    ? chaiTypeRaw
    : 'NONE';

  const cycleRaw = String(raw.payoutCycle || 'MONTHLY').toUpperCase() as PayoutCycle;
  const payoutCycle: PayoutCycle = VALID_CYCLES.includes(cycleRaw) ? cycleRaw : 'MONTHLY';

  const monthlySalaryNpr = Math.max(0, Math.min(500000, Math.round(Number(raw.monthlySalaryNpr || 0))));
  const deliveryFeeSharePercent = Math.max(
    0,
    Math.min(100, Number(Number(raw.deliveryFeeSharePercent || 0).toFixed(2))),
  );
  const perDeliveryFixedNpr = Math.max(0, Math.min(5000, Math.round(Number(raw.perDeliveryFixedNpr || 0))));

  const rawChaiVal = Math.max(0, Number(raw.chaiCommissionValue || 0));
  const chaiCommissionValue =
    chaiCommissionType === 'PERCENT_OF_SUBTOTAL'
      ? Math.min(50, Number(rawChaiVal.toFixed(2)))
      : chaiCommissionType === 'PER_CUP'
        ? Math.min(500, Number(rawChaiVal.toFixed(2)))
        : 0;

  return {
    compensationMode,
    monthlySalaryNpr,
    deliveryFeeSharePercent,
    perDeliveryFixedNpr,
    chaiCommissionType,
    chaiCommissionValue,
    payoutCycle,
  };
}

/**
 * Calculates a delivery partner's commission on a single delivered order.
 * Pure SALARY riders earn 0 per-order commission; COMMISSION and SALARY_PLUS_COMMISSION
 * earn delivery-fee share + fixed per-order fee + chai rate commission (% of tea subtotal or Rs./cup).
 */
export function calculateOrderRiderCommission(
  planInput: Partial<RiderCompensationPlan>,
  order: DeliveredOrderMetrics,
): OrderCommissionBreakdown {
  const plan = sanitizeCompensationPlan(planInput);
  if (plan.compensationMode === 'SALARY') {
    return {
      deliveryFeeCommissionNpr: 0,
      chaiCommissionNpr: 0,
      totalOrderCommissionNpr: 0,
    };
  }

  const fee = Math.max(0, Number(order.deliveryChargeNpr || 0));
  const chaiSubtotal = Math.max(0, Number(order.chaiSubtotalNpr || 0));
  const cups = Math.max(0, Number(order.cupsCount || 0));

  const feeShare = Math.round((fee * plan.deliveryFeeSharePercent) / 100);
  const deliveryFeeCommissionNpr = feeShare + plan.perDeliveryFixedNpr;

  let chaiCommissionNpr = 0;
  if (plan.chaiCommissionType === 'PERCENT_OF_SUBTOTAL') {
    chaiCommissionNpr = Math.round((chaiSubtotal * plan.chaiCommissionValue) / 100);
  } else if (plan.chaiCommissionType === 'PER_CUP') {
    chaiCommissionNpr = Math.round(cups * plan.chaiCommissionValue);
  }

  return {
    deliveryFeeCommissionNpr,
    chaiCommissionNpr,
    totalOrderCommissionNpr: deliveryFeeCommissionNpr + chaiCommissionNpr,
  };
}

/**
 * Computes full salary + commission payroll for a delivery partner over a given period.
 */
export function calculateRiderPeriodPayroll(
  planInput: Partial<RiderCompensationPlan>,
  deliveredOrders: DeliveredOrderMetrics[],
  options?: {
    workingDays?: number;
    daysInPeriod?: number;
    bonusNpr?: number;
    deductionNpr?: number;
  },
): RiderPeriodPayrollResult {
  const plan = sanitizeCompensationPlan(planInput);
  const daysInPeriod = Math.max(1, Math.min(366, Math.round(Number(options?.daysInPeriod ?? 30))));
  const workingDays = Math.max(0, Math.min(daysInPeriod, Math.round(Number(options?.workingDays ?? daysInPeriod))));
  const bonusNpr = Math.max(0, Math.round(Number(options?.bonusNpr ?? 0)));
  const deductionNpr = Math.max(0, Math.round(Number(options?.deductionNpr ?? 0)));

  let totalCupsDelivered = 0;
  let totalChaiSalesNpr = 0;
  let totalDeliveryFeesCollectedNpr = 0;
  let deliveryFeeCommissionNpr = 0;
  let chaiCommissionNpr = 0;

  for (const ord of deliveredOrders) {
    totalCupsDelivered += Math.max(0, Math.round(Number(ord.cupsCount || 0)));
    totalChaiSalesNpr += Math.max(0, Math.round(Number(ord.chaiSubtotalNpr || 0)));
    totalDeliveryFeesCollectedNpr += Math.max(0, Math.round(Number(ord.deliveryChargeNpr || 0)));

    const comm = calculateOrderRiderCommission(plan, ord);
    deliveryFeeCommissionNpr += comm.deliveryFeeCommissionNpr;
    chaiCommissionNpr += comm.chaiCommissionNpr;
  }

  // Monthly salary is scaled to a 30-day standard month when period length differs (e.g. weekly/biweekly/custom)
  const salaryEnabled =
    plan.compensationMode === 'SALARY' || plan.compensationMode === 'SALARY_PLUS_COMMISSION';
  const periodSalaryProration =
    daysInPeriod === 30 ? workingDays / 30 : Math.min(1, workingDays / 30);
  const baseSalaryNpr = salaryEnabled
    ? Math.round(plan.monthlySalaryNpr * periodSalaryProration)
    : 0;

  const totalCommissionNpr = deliveryFeeCommissionNpr + chaiCommissionNpr;
  const grossEarningsNpr = baseSalaryNpr + totalCommissionNpr;
  const netPayableNpr = Math.max(0, grossEarningsNpr + bonusNpr - deductionNpr);
  const deliveredOrdersCount = deliveredOrders.length;
  const avgEarningsPerDeliveryNpr =
    deliveredOrdersCount > 0 ? Math.round(grossEarningsNpr / deliveredOrdersCount) : 0;

  return {
    deliveredOrdersCount,
    totalCupsDelivered,
    totalChaiSalesNpr,
    totalDeliveryFeesCollectedNpr,
    workingDays,
    daysInPeriod,
    baseSalaryNpr,
    deliveryFeeCommissionNpr,
    chaiCommissionNpr,
    totalCommissionNpr,
    bonusNpr,
    deductionNpr,
    grossEarningsNpr,
    netPayableNpr,
    avgEarningsPerDeliveryNpr,
  };
}

export function summarizeCompensationPlan(planInput: Partial<RiderCompensationPlan>): string {
  const p = sanitizeCompensationPlan(planInput);
  const parts: string[] = [];

  if (p.compensationMode === 'SALARY' || p.compensationMode === 'SALARY_PLUS_COMMISSION') {
    parts.push(`Rs. ${p.monthlySalaryNpr.toLocaleString('en-NP')}/mo`);
  }

  if (p.compensationMode === 'COMMISSION' || p.compensationMode === 'SALARY_PLUS_COMMISSION') {
    if (p.deliveryFeeSharePercent > 0) {
      parts.push(`${p.deliveryFeeSharePercent}% delivery charge`);
    }
    if (p.perDeliveryFixedNpr > 0) {
      parts.push(`Rs. ${p.perDeliveryFixedNpr}/order`);
    }
    if (p.chaiCommissionType === 'PERCENT_OF_SUBTOTAL' && p.chaiCommissionValue > 0) {
      parts.push(`${p.chaiCommissionValue}% chai rate`);
    } else if (p.chaiCommissionType === 'PER_CUP' && p.chaiCommissionValue > 0) {
      parts.push(`Rs. ${p.chaiCommissionValue}/cup`);
    }
  }

  return parts.length > 0 ? parts.join(' + ') : 'Not configured';
}

export const COMPENSATION_MODE_LABELS: Record<CompensationMode, string> = {
  SALARY: 'Fixed Salary Only',
  COMMISSION: 'Commission Only',
  SALARY_PLUS_COMMISSION: 'Salary + Commission',
};
