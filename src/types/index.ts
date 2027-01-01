import type { OrderStatus, PaymentMethod, PaymentStatus } from '../utils/pricing';

export type Language = 'en' | 'ne';
export type AppView = 'home' | 'menu' | 'checkout' | 'track' | 'account' | 'contact' | 'admin' | 'delivery';

export interface ProductCategory {
  id: number;
  name: string;
  nameNe: string;
  slug: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProductVariant {
  id: number;
  productId: number;
  label: string;
  sizeMl: number;
  priceDeltaNpr: number;
  isDefault: boolean;
  isAvailable: boolean;
}

export interface ProductCustomization {
  id: number;
  productId: number | null;
  groupName: 'sugar' | 'milk' | 'strength' | 'ginger' | 'topping' | string;
  optionLabel: string;
  optionLabelNe: string;
  priceDeltaNpr: number;
  isDefault: boolean;
  isAvailable: boolean;
  sortOrder: number;
}

export interface Product {
  id: number;
  categoryId: number;
  categoryName: string;
  categoryNameNe: string;
  categorySlug: string;
  name: string;
  nameNe: string;
  slug: string;
  description: string;
  descriptionNe: string;
  imageUrl: string;
  basePriceNpr: number;
  isAvailable: boolean;
  isFeatured: boolean;
  isBestseller: boolean;
  isSpecial: boolean;
  isCustomizable: boolean;
  isCombo?: boolean;
  bulkMinQty?: number;
  bulkDiscountPercent?: number;
  isSampleData: boolean;
  variants: ProductVariant[];
  reviewCount: number;
  avgRating: number | null;
  createdAt?: string;
}

export interface DeliveryZone {
  id: number;
  name: string;
  nameNe: string;
  areaDescription: string;
  deliveryChargeNpr: number;
  freeDeliveryMinOrderNpr: number;
  estimatedMinutes: number;
  isActive: boolean;
}

export interface ActiveCouponSummary {
  code: string;
  description: string;
  discountType: 'PERCENTAGE' | 'FIXED';
  discountValue: number;
  minOrderNpr: number;
  maxDiscountNpr: number | null;
  firstOrderOnly: boolean;
}

export interface AppliedCoupon {
  code: string;
  discountNpr: number;
  description: string;
  discountType?: 'PERCENTAGE' | 'FIXED';
  discountValue?: number;
  minOrderNpr?: number;
  maxDiscountNpr?: number | null;
  firstOrderOnly?: boolean;
}

export interface ReviewItem {
  id: number;
  productId: number;
  customerName: string;
  rating: number;
  comment: string;
  isVerifiedPurchase: boolean;
  createdAt: string;
}

export interface PaymentGatewayInfo {
  cod: { enabled: boolean; label: string };
  esewa: { enabled: boolean; configured: boolean; apiBase: string; directId: string; accountName: string };
  khalti: { enabled: boolean; configured: boolean; apiBase: string; directId: string; accountName: string };
  fonepay: { enabled: boolean; configured: boolean; merchantLabel: string; qrImageUrl: string; accountName: string };
  bankTransfer: { enabled: boolean; configured: boolean; details: string };
}

export interface StorefrontData {
  categories: ProductCategory[];
  products: Product[];
  customizations: ProductCustomization[];
  deliveryZones: DeliveryZone[];
  activeCoupons: ActiveCouponSummary[];
  reviews: ReviewItem[];
  settings: Record<string, string>;
  paymentGateways: PaymentGatewayInfo;
}

export interface CartItem {
  cartKey: string;
  productId: number;
  productName: string;
  productImage: string;
  variantId: number | null;
  variantLabel: string;
  customizationIds: number[];
  customizationsSummary: string;
  unitPriceNpr: number;
  quantity: number;
}

export interface AuthUser {
  id: number;
  uid?: string | null;
  email: string | null;
  phone: string | null;
  fullName: string;
  role: 'CUSTOMER' | 'DELIVERY' | 'ADMIN';
}

export interface SavedAddress {
  id: number;
  zoneId: number;
  zoneName: string;
  label: string;
  fullAddress: string;
  areaTole: string;
  landmark: string;
  mapLink: string;
  isDefault: boolean;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface OrderItemRecord {
  id?: number;
  productId: number | null;
  historicalProductName: string;
  historicalCategoryName: string;
  historicalVariantLabel: string;
  historicalUnitPriceNpr: number;
  customizationsSummary: string;
  customizationsJson?: string;
  quantity: number;
  lineTotalNpr: number;
}

export interface OrderRecord {
  id: number;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  altPhone: string;
  deliveryZoneId: number;
  zoneName: string;
  deliveryAddress: string;
  areaTole: string;
  landmark: string;
  mapLink: string;
  deliveryInstructions: string;
  subtotalNpr: number;
  discountNpr: number;
  bulkDiscountNpr?: number;
  loyaltyPointsRedeemed?: number;
  loyaltyDiscountNpr?: number;
  deliveryChargeNpr: number;
  grandTotalNpr: number;
  couponCode: string | null;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  estimatedDeliveryMinutes: number;
  isScheduled?: boolean;
  scheduledFor?: string | null;
  cancelledReason?: string | null;
  cancelledBy?: string | null;
  createdAt: string;
  items: OrderItemRecord[];
  payment?: {
    transactionRef: string;
    method: PaymentMethod;
    status: PaymentStatus;
    amountNpr: number;
    gatewayTransactionId?: string | null;
    verifiedAt?: string | null;
  } | null;
  deliveryAssignment?: {
    status: string;
    riderName: string;
    riderPhone: string;
    vehicleType: string;
    vehicleNumber: string;
    deliveryNotes: string;
  } | null;
}

export interface TeaSubscriptionRecord {
  id: number;
  userId: number;
  customerName?: string;
  deliveryZoneId: number;
  zoneName: string;
  productId: number;
  productName: string;
  productImage?: string;
  variantId: number | null;
  variantLabel?: string;
  customizationsSummary: string;
  quantity: number;
  cadence: 'DAILY' | 'WEEKDAYS' | 'WEEKENDS';
  deliverySlot: string;
  customerPhone: string;
  deliveryAddress: string;
  areaTole: string;
  landmark: string;
  status: 'ACTIVE' | 'PAUSED' | 'CANCELLED';
  lastOrderGeneratedDate: string | null;
  createdAt: string;
}

export interface RiderCodSummary {
  riderId: number;
  riderName: string;
  riderPhone: string;
  vehicleType: string;
  deliveredCodOrders: number;
  totalCollectedNpr: number;
  totalSettledNpr: number;
  unsettledBalanceNpr: number;
  todayCodOrders?: number;
  todayCollectedNpr?: number;
  todaySettledNpr?: number;
  todayUnsettledNpr?: number;
}

export interface DailyCashSummary {
  dateLabel: string;
  totalOrdersCount: number;
  completedOrdersCount: number;
  totalCupsSold: number;
  totalSalesNpr: number;
  counterCashNpr: number;
  riderCodCollectedTodayNpr: number;
  riderCodSettledTodayNpr: number;
  riderCodPendingTodayNpr: number;
  digitalPaidNpr: number;
  cashInShopDrawerNpr: number;
}

export interface CodSettlementRecord {
  id: number;
  deliveryPersonnelId: number;
  riderName: string;
  amountNpr: number;
  ordersCount: number;
  notes: string;
  settledAt: string;
}
