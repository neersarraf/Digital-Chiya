import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateUnitPriceNpr,
  calculateCouponDiscount,
  calculateDeliveryCharge,
  calculateBulkDiscount,
  calculateLoyaltyRedemption,
  calculateOrderTotals,
  formatOrderNumber,
  canTransitionOrderStatus,
  canCustomerCancelOrder,
  getAvailableDeliverySlots,
  isValidNepalMobile,
  isSafeHttpOrAssetUrl,
  isSafeUploadedImageOrUrl,
  matchesOrderPhone,
  parsePositiveIntId,
  sanitizeSelectedCustomizations,
} from './pricing';

test('calculateUnitPriceNpr sums base, variant, and customization surcharges', () => {
  const price = calculateUnitPriceNpr(80, 30, [
    { groupName: 'milk', optionLabel: 'Extra Milk', priceDeltaNpr: 15 },
    { groupName: 'topping', optionLabel: 'Kulhad Matka', priceDeltaNpr: 20 },
  ]);
  assert.equal(price, 145);
});

test('calculateCouponDiscount handles percentage cap, minimum order, and expiry', () => {
  const coupon = {
    code: 'FIRST15',
    discountType: 'PERCENTAGE' as const,
    discountValue: 15,
    minOrderNpr: 200,
    maxDiscountNpr: 75,
    firstOrderOnly: true,
    expiresAt: new Date('2027-12-31T00:00:00Z'),
    usageLimit: 100,
    usedCount: 5,
    isActive: true,
  };

  const valid = calculateCouponDiscount(600, coupon, {
    isFirstOrder: true,
    now: new Date('2026-12-30T00:00:00Z'),
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.discountNpr, 75);

  const belowMin = calculateCouponDiscount(150, coupon, {
    isFirstOrder: true,
    now: new Date('2026-12-30T00:00:00Z'),
  });
  assert.equal(belowMin.valid, false);

  const notFirst = calculateCouponDiscount(300, coupon, {
    isFirstOrder: false,
    now: new Date('2026-12-30T00:00:00Z'),
  });
  assert.equal(notFirst.valid, false);
});

test('calculateDeliveryCharge applies free delivery threshold and rejects inactive zones', () => {
  assert.equal(
    calculateDeliveryCharge(350, {
      deliveryChargeNpr: 40,
      freeDeliveryMinOrderNpr: 400,
      isActive: true,
    }),
    40,
  );
  assert.equal(
    calculateDeliveryCharge(400, {
      deliveryChargeNpr: 40,
      freeDeliveryMinOrderNpr: 400,
      isActive: true,
    }),
    0,
  );
  assert.throws(() =>
    calculateDeliveryCharge(500, {
      deliveryChargeNpr: 40,
      freeDeliveryMinOrderNpr: 400,
      isActive: false,
    }),
  );
});

test('calculateBulkDiscount applies 10% on 10+ cups or product-specific bulk threshold', () => {
  const tenCups = calculateBulkDiscount([{ unitPriceNpr: 60, quantity: 10 }], { minCups: 10, discountPercent: 10 });
  assert.equal(tenCups.bulkDiscountNpr, 60);
  assert.equal(tenCups.appliedPercent, 10);

  const nineCups = calculateBulkDiscount([{ unitPriceNpr: 60, quantity: 9 }], { minCups: 10, discountPercent: 10 });
  assert.equal(nineCups.bulkDiscountNpr, 0);

  const twoOfficeFlasks = calculateBulkDiscount(
    [{ unitPriceNpr: 520, quantity: 2, bulkMinQty: 2, bulkDiscountPercent: 10 }],
    { minCups: 10, discountPercent: 10 },
  );
  assert.equal(twoOfficeFlasks.bulkDiscountNpr, 104);
});

test('calculateLoyaltyRedemption caps at 25% of subtotal and enforces 20pt minimum', () => {
  const valid = calculateLoyaltyRedemption(400, { availablePoints: 150, requestedPoints: 120, maxPercent: 25, minPoints: 20 });
  assert.equal(valid.pointsRedeemed, 100);
  assert.equal(valid.discountNpr, 100);

  const belowMin = calculateLoyaltyRedemption(400, { availablePoints: 100, requestedPoints: 15, maxPercent: 25, minPoints: 20 });
  assert.equal(belowMin.pointsRedeemed, 0);

  const cappedByBalance = calculateLoyaltyRedemption(400, { availablePoints: 45, requestedPoints: 100, maxPercent: 25, minPoints: 20 });
  assert.equal(cappedByBalance.pointsRedeemed, 45);
});

test('calculateOrderTotals combines bulk, coupon, loyalty, and delivery charge accurately', () => {
  const result = calculateOrderTotals({
    items: [{ unitPriceNpr: 60, quantity: 10 }], // subtotal 600 -> 10% bulk = 60 -> 540
    coupon: {
      code: 'CHIYA50',
      discountType: 'FIXED',
      discountValue: 50, // -> 490
      minOrderNpr: 250,
      maxDiscountNpr: null,
      firstOrderOnly: false,
      expiresAt: null,
      usageLimit: null,
      usedCount: 0,
      isActive: true,
    },
    zone: {
      deliveryChargeNpr: 30,
      freeDeliveryMinOrderNpr: 500,
      isActive: true,
    },
    bulkOptions: { minCups: 10, discountPercent: 10 },
    loyaltyOptions: { availablePoints: 100, requestedPoints: 100, maxPercent: 25, minPoints: 20 }, // 25% of 490 = 122 -> 100 pts -> 390
  });

  assert.equal(result.subtotalNpr, 600);
  assert.equal(result.bulkDiscountNpr, 60);
  assert.equal(result.couponDiscountNpr, 50);
  assert.equal(result.loyaltyPointsRedeemed, 100);
  assert.equal(result.loyaltyDiscountNpr, 100);
  assert.equal(result.discountNpr, 210);
  assert.equal(result.deliveryChargeNpr, 30);
  assert.equal(result.grandTotalNpr, 420);
});

test('formatOrderNumber generates SC-YYYYMMDD-NNN in Asia/Kathmandu time', () => {
  const id = formatOrderNumber(new Date('2026-12-29T20:00:00Z'), 7);
  assert.equal(id, 'SC-20261230-007');
});

test('order status workflow transitions and customer self-cancel window', () => {
  assert.equal(canTransitionOrderStatus('ORDER_PLACED', 'ORDER_CONFIRMED'), true);
  assert.equal(canTransitionOrderStatus('ORDER_CONFIRMED', 'PREPARING'), true);
  assert.equal(canTransitionOrderStatus('PREPARING', 'READY_FOR_PICKUP'), true);
  assert.equal(canTransitionOrderStatus('READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'), true);
  assert.equal(canTransitionOrderStatus('OUT_FOR_DELIVERY', 'DELIVERED'), true);
  assert.equal(canTransitionOrderStatus('DELIVERED', 'CANCELLED'), false);

  assert.equal(canCustomerCancelOrder('ORDER_PLACED'), true);
  assert.equal(canCustomerCancelOrder('ORDER_CONFIRMED'), true);
  assert.equal(canCustomerCancelOrder('PREPARING'), false);
  assert.equal(canCustomerCancelOrder('OUT_FOR_DELIVERY'), false);
});

test('getAvailableDeliverySlots returns Kathmandu slots including tomorrow fallback', () => {
  // 2026-12-30 04:15 UTC = 10:00 AM NPT
  const slots = getAvailableDeliverySlots(new Date('2026-12-30T04:15:00Z'));
  assert.ok(slots.some((s) => s.day === 'today'));
  assert.ok(slots.some((s) => s.day === 'tomorrow'));
  assert.ok(slots.every((s) => !s.label.includes('07:30 AM') || s.day === 'tomorrow'));
});

test('Nepal phone, safe URL, and uploaded photo validators work accurately', () => {
  assert.equal(isValidNepalMobile('9845012345'), true);
  assert.equal(isValidNepalMobile('+977 9801234567'), true);
  assert.equal(isValidNepalMobile('051522123'), true);
  assert.equal(isValidNepalMobile('12345'), false);

  assert.equal(isSafeHttpOrAssetUrl('/src/assets/images/tea.jpg'), true);
  assert.equal(isSafeHttpOrAssetUrl('https://maps.google.com/?q=Birgunj'), true);
  assert.equal(isSafeHttpOrAssetUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpOrAssetUrl('data:text/html,<script>alert(1)</script>'), false);

  assert.equal(isSafeUploadedImageOrUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isSafeUploadedImageOrUrl('data:image/webp;base64,UklGRh4AAABXRUJQ'), true);
  assert.equal(isSafeUploadedImageOrUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
});

test('matchesOrderPhone blocks single-digit bypass and enforces full phone for mutations', () => {
  assert.equal(matchesOrderPhone('9845012345', '5', 'track'), false);
  assert.equal(matchesOrderPhone('9845012345', '345', 'track'), false);
  assert.equal(matchesOrderPhone('9845012345', '2345', 'track'), true);
  assert.equal(matchesOrderPhone('+977-9845012345', '9845012345', 'track'), true);
  assert.equal(matchesOrderPhone('9845012345', '2345', 'mutate'), false);
  assert.equal(matchesOrderPhone('+977 9845012345', '9845012345', 'mutate'), true);
  assert.equal(matchesOrderPhone('9845012345', '9845012346', 'mutate'), false);
});

test('parsePositiveIntId rejects NaN, zero, negative, and floats', () => {
  assert.equal(parsePositiveIntId('42'), 42);
  assert.equal(parsePositiveIntId(7), 7);
  assert.equal(parsePositiveIntId('0'), null);
  assert.equal(parsePositiveIntId('-3'), null);
  assert.equal(parsePositiveIntId('abc'), null);
  assert.equal(parsePositiveIntId('1.5'), null);
});

test('sanitizeSelectedCustomizations deduplicates IDs, filters foreign products, and caps single-select groups', () => {
  const catalog = [
    { id: 1, productId: null, groupName: 'sugar' },
    { id: 2, productId: null, groupName: 'sugar' },
    { id: 3, productId: null, groupName: 'topping' },
    { id: 4, productId: null, groupName: 'topping' },
    { id: 5, productId: 99, groupName: 'topping' },
  ];
  const picked = sanitizeSelectedCustomizations(10, [1, 1, 2, 3, 4, 5], catalog);
  assert.deepEqual(
    picked.map((p) => p.id),
    [1, 3, 4],
  );
});

