import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateOrderRiderCommission,
  calculateRiderPeriodPayroll,
  sanitizeCompensationPlan,
  summarizeCompensationPlan,
} from './payroll';

test('pure SALARY rider earns pro-rated monthly salary and zero commission', () => {
  const plan = sanitizeCompensationPlan({
    compensationMode: 'SALARY',
    monthlySalaryNpr: 15000,
    deliveryFeeSharePercent: 80,
    perDeliveryFixedNpr: 25,
    chaiCommissionType: 'PERCENT_OF_SUBTOTAL',
    chaiCommissionValue: 10,
  });

  const orderComm = calculateOrderRiderCommission(plan, {
    deliveryChargeNpr: 40,
    chaiSubtotalNpr: 500,
    cupsCount: 5,
  });
  assert.equal(orderComm.totalOrderCommissionNpr, 0);

  // Full 30-day month
  const fullMonth = calculateRiderPeriodPayroll(
    plan,
    [{ deliveryChargeNpr: 40, chaiSubtotalNpr: 500, cupsCount: 5 }],
    { workingDays: 30, daysInPeriod: 30, bonusNpr: 1000, deductionNpr: 500 },
  );
  assert.equal(fullMonth.baseSalaryNpr, 15000);
  assert.equal(fullMonth.totalCommissionNpr, 0);
  assert.equal(fullMonth.netPayableNpr, 15500);

  // Half month (15 working days)
  const halfMonth = calculateRiderPeriodPayroll(plan, [], { workingDays: 15, daysInPeriod: 30 });
  assert.equal(halfMonth.baseSalaryNpr, 7500);
});

test('pure COMMISSION rider earns delivery charge share + fixed per-order + percent of chai rate', () => {
  const plan = sanitizeCompensationPlan({
    compensationMode: 'COMMISSION',
    monthlySalaryNpr: 18000, // should be ignored in COMMISSION mode
    deliveryFeeSharePercent: 50, // 50% of delivery fee
    perDeliveryFixedNpr: 15, // Rs. 15 per order even on free delivery
    chaiCommissionType: 'PERCENT_OF_SUBTOTAL',
    chaiCommissionValue: 5, // 5% of tea subtotal
  });

  const orders = [
    { deliveryChargeNpr: 40, chaiSubtotalNpr: 300, cupsCount: 4 }, // fee comm: 20 + 15 = 35; chai: 15
    { deliveryChargeNpr: 0, chaiSubtotalNpr: 600, cupsCount: 8 }, // fee comm: 0 + 15 = 15; chai: 30
  ];

  const res = calculateRiderPeriodPayroll(plan, orders, { workingDays: 30, daysInPeriod: 30 });
  assert.equal(res.baseSalaryNpr, 0);
  assert.equal(res.deliveryFeeCommissionNpr, 50);
  assert.equal(res.chaiCommissionNpr, 45);
  assert.equal(res.totalCommissionNpr, 95);
  assert.equal(res.netPayableNpr, 95);
  assert.equal(res.totalCupsDelivered, 12);
});

test('SALARY_PLUS_COMMISSION hybrid rider earns base salary + delivery charge share + per-cup chai commission', () => {
  const plan = sanitizeCompensationPlan({
    compensationMode: 'SALARY_PLUS_COMMISSION',
    monthlySalaryNpr: 12000,
    deliveryFeeSharePercent: 100,
    perDeliveryFixedNpr: 10,
    chaiCommissionType: 'PER_CUP',
    chaiCommissionValue: 3, // Rs. 3 per cup delivered
  });

  const orders = [
    { deliveryChargeNpr: 30, chaiSubtotalNpr: 240, cupsCount: 3 }, // fee: 30+10=40; cups: 9
    { deliveryChargeNpr: 50, chaiSubtotalNpr: 520, cupsCount: 10 }, // fee: 50+10=60; cups: 30
  ];

  const res = calculateRiderPeriodPayroll(plan, orders, {
    workingDays: 30,
    daysInPeriod: 30,
    bonusNpr: 500,
    deductionNpr: 200,
  });

  assert.equal(res.baseSalaryNpr, 12000);
  assert.equal(res.deliveryFeeCommissionNpr, 100);
  assert.equal(res.chaiCommissionNpr, 39);
  assert.equal(res.grossEarningsNpr, 12139);
  assert.equal(res.netPayableNpr, 12439);
});

test('deductions never produce negative net payable and invalid values are clamped', () => {
  const plan = sanitizeCompensationPlan({
    compensationMode: 'COMMISSION',
    deliveryFeeSharePercent: 250, // clamps to 100
    perDeliveryFixedNpr: -50, // clamps to 0
    chaiCommissionType: 'PERCENT_OF_SUBTOTAL',
    chaiCommissionValue: 99, // clamps to 50
  });
  assert.equal(plan.deliveryFeeSharePercent, 100);
  assert.equal(plan.perDeliveryFixedNpr, 0);
  assert.equal(plan.chaiCommissionValue, 50);

  const res = calculateRiderPeriodPayroll(plan, [], { deductionNpr: 5000 });
  assert.equal(res.netPayableNpr, 0);
});

test('summarizeCompensationPlan produces clear human-readable labels', () => {
  const summary = summarizeCompensationPlan({
    compensationMode: 'SALARY_PLUS_COMMISSION',
    monthlySalaryNpr: 12000,
    deliveryFeeSharePercent: 50,
    perDeliveryFixedNpr: 10,
    chaiCommissionType: 'PER_CUP',
    chaiCommissionValue: 2,
  });
  assert.match(summary, /12,000\/mo/);
  assert.match(summary, /50% delivery charge/);
  assert.match(summary, /Rs\. 10\/order/);
  assert.match(summary, /Rs\. 2\/cup/);
});
