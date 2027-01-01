export type DiscountType = 'PERCENTAGE' | 'FIXED';

export type OrderStatus =
  | 'ORDER_PLACED'
  | 'ORDER_CONFIRMED'
  | 'PREPARING'
  | 'READY_FOR_PICKUP'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'FAILED_DELIVERY';

export type PaymentMethod = 'COD' | 'ESEWA' | 'KHALTI' | 'FONEPAY_QR' | 'BANK_TRANSFER';

export type PaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED' | 'CASH_ON_DELIVERY';

export interface CustomizationDelta {
  groupName: string;
  optionLabel: string;
  priceDeltaNpr: number;
}

export interface CouponInput {
  code: string;
  discountType: DiscountType;
  discountValue: number;
  minOrderNpr: number;
  maxDiscountNpr: number | null;
  firstOrderOnly: boolean;
  expiresAt: Date | string | null;
  usageLimit: number | null;
  usedCount: number;
  isActive: boolean;
}

export interface DeliveryZonePricing {
  deliveryChargeNpr: number;
  freeDeliveryMinOrderNpr: number;
  isActive: boolean;
}

export function calculateUnitPriceNpr(
  basePriceNpr: number,
  variantDeltaNpr: number,
  customizations: CustomizationDelta[],
): number {
  const customDelta = customizations.reduce((sum, item) => sum + (item.priceDeltaNpr || 0), 0);
  return Math.max(0, Math.round(basePriceNpr + variantDeltaNpr + customDelta));
}

export function calculateCouponDiscount(
  subtotalNpr: number,
  coupon: CouponInput | null,
  options: { isFirstOrder?: boolean; now?: Date } = {},
): { valid: boolean; discountNpr: number; reason?: string } {
  if (!coupon) {
    return { valid: true, discountNpr: 0 };
  }
  if (!coupon.isActive) {
    return { valid: false, discountNpr: 0, reason: 'Coupon is inactive' };
  }
  const now = options.now ?? new Date();
  if (coupon.expiresAt) {
    const exp = coupon.expiresAt instanceof Date ? coupon.expiresAt : new Date(coupon.expiresAt);
    if (exp.getTime() < now.getTime()) {
      return { valid: false, discountNpr: 0, reason: 'Coupon has expired' };
    }
  }
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, discountNpr: 0, reason: 'Coupon usage limit reached' };
  }
  if (coupon.firstOrderOnly && options.isFirstOrder === false) {
    return { valid: false, discountNpr: 0, reason: 'Coupon is valid for first orders only' };
  }
  if (subtotalNpr < coupon.minOrderNpr) {
    return {
      valid: false,
      discountNpr: 0,
      reason: `Minimum order of Rs. ${coupon.minOrderNpr} required`,
    };
  }

  let discount = 0;
  if (coupon.discountType === 'PERCENTAGE') {
    discount = Math.round((subtotalNpr * coupon.discountValue) / 100);
    if (coupon.maxDiscountNpr !== null && discount > coupon.maxDiscountNpr) {
      discount = coupon.maxDiscountNpr;
    }
  } else {
    discount = coupon.discountValue;
  }

  discount = Math.max(0, Math.min(discount, subtotalNpr));
  return { valid: true, discountNpr: discount };
}

export function calculateDeliveryCharge(
  subtotalAfterDiscountNpr: number,
  zone: DeliveryZonePricing,
): number {
  if (!zone.isActive) {
    throw new Error('Delivery is currently unavailable in this Birgunj service area');
  }
  if (zone.freeDeliveryMinOrderNpr > 0 && subtotalAfterDiscountNpr >= zone.freeDeliveryMinOrderNpr) {
    return 0;
  }
  return Math.max(0, Math.round(zone.deliveryChargeNpr));
}

export type ShopStatus = 'OPEN' | 'BUSY' | 'CLOSED';

export interface BulkDiscountOptions {
  minCups?: number;
  discountPercent?: number;
}

export interface LoyaltyRedeemOptions {
  availablePoints?: number;
  requestedPoints?: number;
  maxPercent?: number;
  minPoints?: number;
}

export function calculateBulkDiscount(
  items: Array<{ unitPriceNpr: number; quantity: number; bulkMinQty?: number; bulkDiscountPercent?: number }>,
  options: BulkDiscountOptions = {},
): { bulkDiscountNpr: number; totalUnits: number; appliedPercent: number } {
  const minCups = Math.max(1, Math.round(options.minCups ?? 10));
  const globalPercent = Math.max(0, Math.min(50, Math.round(options.discountPercent ?? 10)));
  let totalUnits = 0;
  let subtotal = 0;
  let itemLevelDiscount = 0;

  for (const item of items) {
    const qty = Math.max(1, Math.round(item.quantity));
    const unitPrice = Math.max(0, Math.round(item.unitPriceNpr));
    const lineTotal = qty * unitPrice;
    totalUnits += qty;
    subtotal += lineTotal;
    if (item.bulkMinQty && item.bulkMinQty > 0 && qty >= item.bulkMinQty && item.bulkDiscountPercent && item.bulkDiscountPercent > 0) {
      itemLevelDiscount += Math.round((lineTotal * Math.min(50, item.bulkDiscountPercent)) / 100);
    }
  }

  const globalDiscount =
    totalUnits >= minCups && globalPercent > 0 ? Math.round((subtotal * globalPercent) / 100) : 0;

  if (globalDiscount >= itemLevelDiscount && globalDiscount > 0) {
    return { bulkDiscountNpr: globalDiscount, totalUnits, appliedPercent: globalPercent };
  }
  return {
    bulkDiscountNpr: itemLevelDiscount,
    totalUnits,
    appliedPercent: itemLevelDiscount > 0 && subtotal > 0 ? Math.round((itemLevelDiscount / subtotal) * 100) : 0,
  };
}

export function calculateLoyaltyRedemption(
  eligibleSubtotalNpr: number,
  options: LoyaltyRedeemOptions = {},
): { pointsRedeemed: number; discountNpr: number; maxRedeemablePoints: number } {
  const available = Math.max(0, Math.floor(options.availablePoints ?? 0));
  const requested = Math.max(0, Math.floor(options.requestedPoints ?? 0));
  const maxPercent = Math.max(0, Math.min(50, Math.round(options.maxPercent ?? 25)));
  const minPoints = Math.max(0, Math.round(options.minPoints ?? 20));
  const safeSubtotal = Math.max(0, Math.round(eligibleSubtotalNpr));

  const capByPercent = Math.floor((safeSubtotal * maxPercent) / 100);
  const maxRedeemablePoints = Math.max(0, Math.min(available, capByPercent, safeSubtotal));

  if (requested < minPoints || maxRedeemablePoints < minPoints) {
    return { pointsRedeemed: 0, discountNpr: 0, maxRedeemablePoints };
  }

  const pointsRedeemed = Math.min(requested, maxRedeemablePoints);
  return {
    pointsRedeemed,
    discountNpr: pointsRedeemed, // 1 point = Rs. 1
    maxRedeemablePoints,
  };
}

export function calculateOrderTotals(params: {
  items: Array<{ unitPriceNpr: number; quantity: number; bulkMinQty?: number; bulkDiscountPercent?: number }>;
  coupon?: CouponInput | null;
  zone: DeliveryZonePricing;
  isFirstOrder?: boolean;
  now?: Date;
  bulkOptions?: BulkDiscountOptions;
  loyaltyOptions?: LoyaltyRedeemOptions;
}) {
  const subtotalNpr = params.items.reduce(
    (sum, item) => sum + Math.max(0, Math.round(item.unitPriceNpr)) * Math.max(1, Math.round(item.quantity)),
    0,
  );
  const bulkEval = calculateBulkDiscount(params.items, params.bulkOptions);
  const subtotalAfterBulk = Math.max(0, subtotalNpr - bulkEval.bulkDiscountNpr);

  const couponEval = calculateCouponDiscount(subtotalAfterBulk, params.coupon ?? null, {
    isFirstOrder: params.isFirstOrder,
    now: params.now,
  });
  const couponDiscountNpr = couponEval.valid ? couponEval.discountNpr : 0;
  const subtotalAfterCoupon = Math.max(0, subtotalAfterBulk - couponDiscountNpr);

  const loyaltyEval = calculateLoyaltyRedemption(subtotalAfterCoupon, params.loyaltyOptions);
  const loyaltyDiscountNpr = loyaltyEval.discountNpr;

  const discountNpr = bulkEval.bulkDiscountNpr + couponDiscountNpr + loyaltyDiscountNpr;
  const discountedSubtotal = Math.max(0, subtotalNpr - discountNpr);
  const deliveryChargeNpr = calculateDeliveryCharge(discountedSubtotal, params.zone);
  const grandTotalNpr = discountedSubtotal + deliveryChargeNpr;

  return {
    subtotalNpr,
    bulkDiscountNpr: bulkEval.bulkDiscountNpr,
    bulkAppliedPercent: bulkEval.appliedPercent,
    couponDiscountNpr,
    loyaltyPointsRedeemed: loyaltyEval.pointsRedeemed,
    loyaltyDiscountNpr,
    maxRedeemablePoints: loyaltyEval.maxRedeemablePoints,
    discountNpr,
    deliveryChargeNpr,
    grandTotalNpr,
    couponValid: couponEval.valid,
    couponReason: couponEval.reason,
  };
}

export function formatOrderNumber(date: Date, sequenceNumber: number): string {
  // Format in Asia/Kathmandu (UTC+05:45)
  const kathmanduMs = date.getTime() + (5 * 60 + 45) * 60 * 1000;
  const ktm = new Date(kathmanduMs);
  const yyyy = ktm.getUTCFullYear();
  const mm = String(ktm.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(ktm.getUTCDate()).padStart(2, '0');
  const seq = String(sequenceNumber).padStart(3, '0');
  return `SC-${yyyy}${mm}${dd}-${seq}`;
}

export function formatNpr(amount: number): string {
  return `Rs. ${Math.round(amount).toLocaleString('en-NP')}`;
}

export const ORDER_WORKFLOW_STEPS: OrderStatus[] = [
  'ORDER_PLACED',
  'ORDER_CONFIRMED',
  'PREPARING',
  'READY_FOR_PICKUP',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  ORDER_PLACED: ['ORDER_CONFIRMED', 'CANCELLED', 'REJECTED'],
  ORDER_CONFIRMED: ['PREPARING', 'CANCELLED', 'REJECTED'],
  PREPARING: ['READY_FOR_PICKUP', 'CANCELLED'],
  READY_FOR_PICKUP: ['OUT_FOR_DELIVERY', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'FAILED_DELIVERY'],
  DELIVERED: [],
  CANCELLED: [],
  REJECTED: [],
  FAILED_DELIVERY: ['OUT_FOR_DELIVERY', 'CANCELLED'],
};

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function canCustomerCancelOrder(status: OrderStatus): boolean {
  return status === 'ORDER_PLACED' || status === 'ORDER_CONFIRMED';
}

export interface DeliverySlotOption {
  value: string;
  label: string;
  labelNe: string;
  day: 'today' | 'tomorrow';
}

const STANDARD_DAILY_SLOTS = [
  { hour: 7, minute: 30, label: '07:30 AM – 08:00 AM', labelNe: 'बिहान ७:३० – ८:००' },
  { hour: 9, minute: 30, label: '09:30 AM – 10:00 AM', labelNe: 'बिहान ९:३० – १०:००' },
  { hour: 11, minute: 30, label: '11:30 AM – 12:00 PM', labelNe: 'बिहान ११:३० – १२:००' },
  { hour: 14, minute: 30, label: '02:30 PM – 03:00 PM', labelNe: 'दिउँसो २:३० – ३:००' },
  { hour: 16, minute: 30, label: '04:30 PM – 05:00 PM', labelNe: 'दिउँसो ४:३० – ५:००' },
  { hour: 18, minute: 30, label: '06:30 PM – 07:00 PM', labelNe: 'बेलुका ६:३० – ७:००' },
  { hour: 20, minute: 0, label: '08:00 PM – 08:30 PM', labelNe: 'बेलुका ८:०० – ८:३०' },
];

export function getAvailableDeliverySlots(now: Date = new Date()): DeliverySlotOption[] {
  const ktmOffsetMs = (5 * 60 + 45) * 60 * 1000;
  const ktmNow = new Date(now.getTime() + ktmOffsetMs);
  const currentMinutes = ktmNow.getUTCHours() * 60 + ktmNow.getUTCMinutes();
  const todayStr = `${ktmNow.getUTCFullYear()}-${String(ktmNow.getUTCMonth() + 1).padStart(2, '0')}-${String(ktmNow.getUTCDate()).padStart(2, '0')}`;

  const tomorrowKtm = new Date(ktmNow.getTime() + 24 * 60 * 60 * 1000);
  const tomorrowStr = `${tomorrowKtm.getUTCFullYear()}-${String(tomorrowKtm.getUTCMonth() + 1).padStart(2, '0')}-${String(tomorrowKtm.getUTCDate()).padStart(2, '0')}`;

  const slots: DeliverySlotOption[] = [];
  for (const s of STANDARD_DAILY_SLOTS) {
    const slotMin = s.hour * 60 + s.minute;
    if (slotMin >= currentMinutes + 45) {
      slots.push({
        value: `Today (${todayStr}) ${s.label}`,
        label: `Today · ${s.label}`,
        labelNe: `आज · ${s.labelNe}`,
        day: 'today',
      });
    }
  }
  for (const s of STANDARD_DAILY_SLOTS.slice(0, 5)) {
    slots.push({
      value: `Tomorrow (${tomorrowStr}) ${s.label}`,
      label: `Tomorrow · ${s.label}`,
      labelNe: `भोलि · ${s.labelNe}`,
      day: 'tomorrow',
    });
  }
  return slots;
}

export function isValidNepalMobile(phone: string): boolean {
  const cleaned = phone.replace(/[\s\-()]/g, '').replace(/^\+977/, '');
  return /^(97|98|96)\d{8}$/.test(cleaned) || /^051\d{6}$/.test(cleaned);
}

export function isSafeHttpOrAssetUrl(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('/src/assets/') || url.startsWith('/')) {
    return !url.startsWith('//');
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeUploadedImageOrUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('data:')) {
    if (url.length > 600_000) return false;
    return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(url);
  }
  return isSafeHttpOrAssetUrl(url);
}

/**
 * Normalizes a Nepal mobile/landline number to bare local digits (stripping +977 / 977 prefix and punctuation).
 */
export function normalizeNepalPhoneDigits(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('977')) {
    return digits.slice(3);
  }
  if (digits.length === 12 && digits.startsWith('977')) {
    return digits.slice(3);
  }
  return digits;
}

/**
 * Verifies whether a user-supplied phone matches an order's phone number.
 * - 'track': requires full normalized match OR exact last-4-digit match (minimum 4 digits required to prevent 1-digit bypass).
 * - 'mutate': requires exact full normalized phone match (minimum 7 digits) for cancellations, payment proofs, and payment verification.
 */
export function matchesOrderPhone(
  orderPhone: string,
  inputPhone: string,
  mode: 'track' | 'mutate' = 'track',
): boolean {
  const cleanOrder = normalizeNepalPhoneDigits(orderPhone);
  const cleanInput = normalizeNepalPhoneDigits(inputPhone);
  if (!cleanOrder || !cleanInput) return false;

  if (mode === 'mutate') {
    return cleanInput.length >= 7 && cleanOrder === cleanInput;
  }

  if (cleanInput.length < 4) return false;
  if (cleanOrder === cleanInput) return true;
  if (cleanInput.length === 4) {
    return cleanOrder.length >= 4 && cleanOrder.slice(-4) === cleanInput;
  }
  return cleanInput.length >= 7 && cleanOrder.endsWith(cleanInput);
}

export function parsePositiveIntId(raw: unknown): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

const SINGLE_SELECT_CUSTOMIZATION_GROUPS = new Set(['sugar', 'milk', 'strength', 'ginger']);

/**
 * Deduplicates customization IDs, filters out customizations belonging to other products,
 * and enforces at most one option per single-select group (sugar, milk, strength, ginger).
 */
export function sanitizeSelectedCustomizations<
  T extends { id: number; productId: number | null; groupName: string },
>(productId: number, requestedIds: number[], allCustomizations: T[]): T[] {
  const uniqueIds = Array.from(new Set(requestedIds.filter((id) => Number.isInteger(id) && id > 0)));
  const byId = new Map(allCustomizations.map((c) => [c.id, c]));
  const seenSingleGroups = new Set<string>();
  const result: T[] = [];

  for (const id of uniqueIds) {
    const c = byId.get(id);
    if (!c) continue;
    if (c.productId !== null && c.productId !== productId) continue;
    const groupKey = String(c.groupName || '').trim().toLowerCase();
    if (SINGLE_SELECT_CUSTOMIZATION_GROUPS.has(groupKey)) {
      if (seenSingleGroups.has(groupKey)) continue;
      seenSingleGroups.add(groupKey);
    }
    result.push(c);
  }
  return result;
}

