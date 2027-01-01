import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDailyCashSummary,
  computeQuickOrderTotals,
  getKathmanduDateKey,
  getUnacknowledgedPendingIds,
} from './shopOps';

test('computeQuickOrderTotals calculates subtotal, clamped discount, delivery charge, and grand total', () => {
  const res = computeQuickOrderTotals(
    [
      { unitPriceNpr: 70, quantity: 3 },
      { unitPriceNpr: 65, quantity: 2 },
    ],
    20,
    25,
  );
  assert.equal(res.subtotalNpr, 340);
  assert.equal(res.discountNpr, 20);
  assert.equal(res.deliveryChargeNpr, 25);
  assert.equal(res.grandTotalNpr, 345);
  assert.equal(res.totalQty, 5);

  // Discount cannot exceed subtotal
  const clamped = computeQuickOrderTotals([{ unitPriceNpr: 50, quantity: 1 }], 500, 0);
  assert.equal(clamped.discountNpr, 50);
  assert.equal(clamped.grandTotalNpr, 0);
});

test('computeDailyCashSummary separates counter cash, rider COD collected/settled, and digital sales for today (Kathmandu)', () => {
  const now = new Date('2026-12-31T10:00:00Z'); // 15:45 NPT on 2026-12-31
  assert.equal(getKathmanduDateKey(now), '2026-12-31');

  const { summary, perRiderToday } = computeDailyCashSummary(
    [
      // Walk-in counter cash (no rider)
      {
        id: 1,
        status: 'DELIVERED',
        paymentMethod: 'COD',
        paymentStatus: 'PAID',
        grandTotalNpr: 150,
        createdAt: '2026-12-31T03:00:00Z',
        assignedRiderId: null,
        itemCount: 3,
      },
      // Rider 1 delivered COD
      {
        id: 2,
        status: 'DELIVERED',
        paymentMethod: 'COD',
        paymentStatus: 'PAID',
        grandTotalNpr: 420,
        createdAt: '2026-12-31T05:00:00Z',
        assignedRiderId: 10,
        itemCount: 6,
      },
      // Paid via Fonepay QR
      {
        id: 3,
        status: 'PREPARING',
        paymentMethod: 'FONEPAY_QR',
        paymentStatus: 'PAID',
        grandTotalNpr: 280,
        createdAt: '2026-12-31T06:00:00Z',
        assignedRiderId: 10,
        itemCount: 4,
      },
      // Cancelled order should be ignored
      {
        id: 4,
        status: 'CANCELLED',
        paymentMethod: 'COD',
        paymentStatus: 'CASH_ON_DELIVERY',
        grandTotalNpr: 500,
        createdAt: '2026-12-31T07:00:00Z',
        assignedRiderId: null,
        itemCount: 5,
      },
      // Yesterday order should be excluded from today summary
      {
        id: 5,
        status: 'DELIVERED',
        paymentMethod: 'COD',
        paymentStatus: 'PAID',
        grandTotalNpr: 900,
        createdAt: '2026-12-29T08:00:00Z',
        assignedRiderId: 10,
        itemCount: 10,
      },
    ],
    [
      {
        deliveryPersonnelId: 10,
        amountNpr: 200,
        settledAt: '2026-12-31T09:00:00Z',
      },
    ],
    [10, 11],
    now,
  );

  assert.equal(summary.totalOrdersCount, 3);
  assert.equal(summary.completedOrdersCount, 2);
  assert.equal(summary.totalCupsSold, 13);
  assert.equal(summary.totalSalesNpr, 850);
  assert.equal(summary.counterCashNpr, 150);
  assert.equal(summary.riderCodCollectedTodayNpr, 420);
  assert.equal(summary.riderCodSettledTodayNpr, 200);
  assert.equal(summary.riderCodPendingTodayNpr, 220);
  assert.equal(summary.digitalPaidNpr, 280);
  assert.equal(summary.cashInShopDrawerNpr, 350);

  const rider10 = perRiderToday.get(10);
  assert.ok(rider10);
  assert.equal(rider10.todayCodOrders, 1);
  assert.equal(rider10.todayCollectedNpr, 420);
  assert.equal(rider10.todaySettledNpr, 200);
  assert.equal(rider10.todayUnsettledNpr, 220);
});

test('getUnacknowledgedPendingIds returns only ORDER_PLACED ids not yet silenced', () => {
  const unack = getUnacknowledgedPendingIds(
    [
      { id: 1, status: 'ORDER_PLACED' },
      { id: 2, status: 'ORDER_PLACED' },
      { id: 3, status: 'PREPARING' },
      { id: 4, status: 'DELIVERED' },
    ],
    new Set([1]),
  );
  assert.deepEqual(unack, [2]);
});
