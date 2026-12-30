import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatGoogleMapsPinUrl,
  isRecentOrderWithinHours,
  upsertRecentOrderList,
  type RecentOrderSummary,
} from './recentOrders';

test('upsertRecentOrderList deduplicates by orderNumber and caps at maxItems', () => {
  const base: RecentOrderSummary[] = [
    { orderNumber: 'SC-20261230-001', customerPhone: '9801111111', grandTotalNpr: 150, status: 'ORDER_PLACED', placedAt: '2026-12-30T05:00:00Z' },
    { orderNumber: 'SC-20261230-002', customerPhone: '9801111111', grandTotalNpr: 220, status: 'PREPARING', placedAt: '2026-12-30T05:10:00Z' },
  ];

  const updated = upsertRecentOrderList(
    base,
    { orderNumber: 'sc-20261230-001', customerPhone: '9801111111', grandTotalNpr: 150, status: 'DELIVERED', placedAt: '2026-12-30T05:30:00Z' },
    2,
  );
  assert.equal(updated.length, 2);
  assert.equal(updated[0].orderNumber, 'SC-20261230-001');
  assert.equal(updated[0].status, 'DELIVERED');
  assert.equal(updated[1].orderNumber, 'SC-20261230-002');
});

test('isRecentOrderWithinHours validates active tracking window', () => {
  const now = new Date('2026-12-30T10:00:00Z').getTime();
  assert.equal(isRecentOrderWithinHours('2026-12-30T08:00:00Z', 6, now), true);
  assert.equal(isRecentOrderWithinHours('2026-12-30T01:00:00Z', 6, now), false);
  assert.equal(isRecentOrderWithinHours('invalid-date', 6, now), false);
});

test('formatGoogleMapsPinUrl formats valid Birgunj GPS coordinates and rejects out-of-range values', () => {
  assert.equal(
    formatGoogleMapsPinUrl(27.0104123, 84.8777456),
    'https://maps.google.com/?q=27.010412,84.877746',
  );
  assert.equal(formatGoogleMapsPinUrl(999, 84.8), '');
  assert.equal(formatGoogleMapsPinUrl(Number.NaN, 84.8), '');
});
