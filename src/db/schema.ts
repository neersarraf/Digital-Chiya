import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Users (customers, delivery personnel, admins)
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').unique(), // Firebase Auth UID (nullable for mobile/email password accounts)
    email: text('email'),
    phone: text('phone'),
    passwordHash: text('password_hash'),
    fullName: text('full_name').notNull(),
    role: text('role').notNull().default('CUSTOMER'), // CUSTOMER | DELIVERY | ADMIN
    isActive: boolean('is_active').notNull().default(true),
    resetTokenHash: text('reset_token_hash'),
    resetTokenExpiresAt: timestamp('reset_token_expires_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_users_email').on(table.email),
    index('idx_users_phone').on(table.phone),
    index('idx_users_role').on(table.role),
  ],
);

// 2. Customer Profiles
export const customerProfiles = pgTable('customer_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  preferredLanguage: text('preferred_language').notNull().default('en'), // en | ne
  loyaltyPoints: integer('loyalty_points').notNull().default(0),
  referralCode: text('referral_code').unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 3. Product Categories
export const productCategories = pgTable('product_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  nameNe: text('name_ne').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 4. Products
export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    categoryId: integer('category_id')
      .references(() => productCategories.id, { onDelete: 'restrict' })
      .notNull(),
    name: text('name').notNull(),
    nameNe: text('name_ne').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull(),
    descriptionNe: text('description_ne').notNull().default(''),
    imageUrl: text('image_url').notNull(),
    basePriceNpr: integer('base_price_npr').notNull(),
    isAvailable: boolean('is_available').notNull().default(true),
    isFeatured: boolean('is_featured').notNull().default(false),
    isBestseller: boolean('is_bestseller').notNull().default(false),
    isSpecial: boolean('is_special').notNull().default(false),
    isCustomizable: boolean('is_customizable').notNull().default(true),
    isCombo: boolean('is_combo').notNull().default(false),
    bulkMinQty: integer('bulk_min_qty').notNull().default(0),
    bulkDiscountPercent: integer('bulk_discount_percent').notNull().default(0),
    isSampleData: boolean('is_sample_data').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_products_category').on(table.categoryId),
    index('idx_products_available').on(table.isAvailable),
  ],
);

// 5. Product Variants (Small, Medium, Large)
export const productVariants = pgTable(
  'product_variants',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    label: text('label').notNull(), // Small | Medium | Large | Regular
    sizeMl: integer('size_ml').notNull().default(180),
    priceDeltaNpr: integer('price_delta_npr').notNull().default(0),
    isDefault: boolean('is_default').notNull().default(false),
    isAvailable: boolean('is_available').notNull().default(true),
  },
  (table) => [index('idx_variants_product').on(table.productId)],
);

// 6. Product Customizations (Sugar, Milk, Strength, Ginger, Toppings)
export const productCustomizations = pgTable(
  'product_customizations',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id').references(() => products.id, { onDelete: 'cascade' }), // null = global tea customization option
    groupName: text('group_name').notNull(), // sugar | milk | strength | ginger | topping
    optionLabel: text('option_label').notNull(),
    optionLabelNe: text('option_label_ne').notNull().default(''),
    priceDeltaNpr: integer('price_delta_npr').notNull().default(0),
    isDefault: boolean('is_default').notNull().default(false),
    isAvailable: boolean('is_available').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [index('idx_customizations_group').on(table.groupName)],
);

// 7. Delivery Zones (Birgunj, Parsa service areas)
export const deliveryZones = pgTable('delivery_zones', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  nameNe: text('name_ne').notNull().default(''),
  areaDescription: text('area_description').notNull().default(''),
  deliveryChargeNpr: integer('delivery_charge_npr').notNull().default(30),
  freeDeliveryMinOrderNpr: integer('free_delivery_min_order_npr').notNull().default(400),
  estimatedMinutes: integer('estimated_minutes').notNull().default(25),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. Delivery Addresses
export const deliveryAddresses = pgTable(
  'delivery_addresses',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    zoneId: integer('zone_id')
      .references(() => deliveryZones.id, { onDelete: 'restrict' })
      .notNull(),
    label: text('label').notNull().default('Home'),
    fullAddress: text('full_address').notNull(),
    areaTole: text('area_tole').notNull(),
    landmark: text('landmark').notNull().default(''),
    mapLink: text('map_link').notNull().default(''),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_addresses_user').on(table.userId)],
);

// 9. Delivery Personnel
export const deliveryPersonnel = pgTable('delivery_personnel', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  phone: text('phone').notNull(),
  vehicleType: text('vehicle_type').notNull().default('Scooter'),
  vehicleNumber: text('vehicle_number').notNull().default(''),
  isAvailable: boolean('is_available').notNull().default(true),
  activeZoneId: integer('active_zone_id').references(() => deliveryZones.id, { onDelete: 'set null' }),
  totalDeliveries: integer('total_deliveries').notNull().default(0),
  // Compensation setup: SALARY | COMMISSION | SALARY_PLUS_COMMISSION
  compensationMode: text('compensation_mode').notNull().default('SALARY_PLUS_COMMISSION'),
  monthlySalaryNpr: integer('monthly_salary_npr').notNull().default(12000),
  deliveryFeeSharePercent: doublePrecision('delivery_fee_share_percent').notNull().default(50),
  perDeliveryFixedNpr: integer('per_delivery_fixed_npr').notNull().default(10),
  // Chai / tea sales commission: NONE | PERCENT_OF_SUBTOTAL | PER_CUP
  chaiCommissionType: text('chai_commission_type').notNull().default('PER_CUP'),
  chaiCommissionValue: doublePrecision('chai_commission_value').notNull().default(2),
  payoutCycle: text('payout_cycle').notNull().default('MONTHLY'), // MONTHLY | BIWEEKLY | WEEKLY
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 10. Coupons
export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  description: text('description').notNull().default(''),
  discountType: text('discount_type').notNull(), // PERCENTAGE | FIXED
  discountValue: integer('discount_value').notNull(),
  minOrderNpr: integer('min_order_npr').notNull().default(0),
  maxDiscountNpr: integer('max_discount_npr'),
  firstOrderOnly: boolean('first_order_only').notNull().default(false),
  expiresAt: timestamp('expires_at'),
  usageLimit: integer('usage_limit'),
  usedCount: integer('used_count').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 11. Cart Items (persisted for logged-in users / browser cart sessions)
export const cartItems = pgTable(
  'cart_items',
  {
    id: serial('id').primaryKey(),
    sessionKey: text('session_key').notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    variantId: integer('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    quantity: integer('quantity').notNull().default(1),
    customizationsJson: text('customizations_json').notNull().default('{}'),
    unitPriceNpr: integer('unit_price_npr').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_cart_session').on(table.sessionKey),
    index('idx_cart_user').on(table.userId),
  ],
);

// 12. Orders
export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(), // SC-YYYYMMDD-001
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    isGuest: boolean('is_guest').notNull().default(true),
    customerName: text('customer_name').notNull(),
    customerPhone: text('customer_phone').notNull(),
    altPhone: text('alt_phone').notNull().default(''),
    deliveryZoneId: integer('delivery_zone_id')
      .references(() => deliveryZones.id, { onDelete: 'restrict' })
      .notNull(),
    deliveryAddress: text('delivery_address').notNull(),
    areaTole: text('area_tole').notNull(),
    landmark: text('landmark').notNull().default(''),
    mapLink: text('map_link').notNull().default(''),
    deliveryInstructions: text('delivery_instructions').notNull().default(''),
    subtotalNpr: integer('subtotal_npr').notNull(),
    discountNpr: integer('discount_npr').notNull().default(0),
    bulkDiscountNpr: integer('bulk_discount_npr').notNull().default(0),
    loyaltyPointsRedeemed: integer('loyalty_points_redeemed').notNull().default(0),
    loyaltyDiscountNpr: integer('loyalty_discount_npr').notNull().default(0),
    deliveryChargeNpr: integer('delivery_charge_npr').notNull().default(0),
    grandTotalNpr: integer('grand_total_npr').notNull(),
    couponCode: text('coupon_code'),
    status: text('status').notNull().default('ORDER_PLACED'),
    // ORDER_PLACED | ORDER_CONFIRMED | PREPARING | READY_FOR_PICKUP | OUT_FOR_DELIVERY | DELIVERED | CANCELLED | REJECTED | FAILED_DELIVERY
    paymentMethod: text('payment_method').notNull().default('COD'), // COD | ESEWA | KHALTI | FONEPAY_QR | BANK_TRANSFER
    paymentStatus: text('payment_status').notNull().default('CASH_ON_DELIVERY'), // PENDING | PAID | FAILED | REFUNDED | CASH_ON_DELIVERY
    estimatedDeliveryMinutes: integer('estimated_delivery_minutes').notNull().default(25),
    isScheduled: boolean('is_scheduled').notNull().default(false),
    scheduledFor: text('scheduled_for'),
    cancelledReason: text('cancelled_reason'),
    cancelledBy: text('cancelled_by'),
    isSampleData: boolean('is_sample_data').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_orders_status').on(table.status),
    index('idx_orders_phone').on(table.customerPhone),
    index('idx_orders_created').on(table.createdAt),
  ],
);

// 13. Order Items (stores historical names & prices)
export const orderItems = pgTable(
  'order_items',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
    historicalProductName: text('historical_product_name').notNull(),
    historicalCategoryName: text('historical_category_name').notNull(),
    historicalVariantLabel: text('historical_variant_label').notNull().default('Regular'),
    historicalUnitPriceNpr: integer('historical_unit_price_npr').notNull(),
    customizationsSummary: text('customizations_summary').notNull().default(''),
    customizationsJson: text('customizations_json').notNull().default('{}'),
    quantity: integer('quantity').notNull(),
    lineTotalNpr: integer('line_total_npr').notNull(),
  },
  (table) => [index('idx_order_items_order').on(table.orderId)],
);

// 14. Delivery Assignments
export const deliveryAssignments = pgTable(
  'delivery_assignments',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    deliveryPersonnelId: integer('delivery_personnel_id')
      .references(() => deliveryPersonnel.id, { onDelete: 'restrict' })
      .notNull(),
    assignedByUserId: integer('assigned_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('ASSIGNED'), // ASSIGNED | PICKED_UP | OUT_FOR_DELIVERY | DELIVERED | FAILED_DELIVERY
    deliveryNotes: text('delivery_notes').notNull().default(''),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
    pickedUpAt: timestamp('picked_up_at'),
    deliveredAt: timestamp('delivered_at'),
  },
  (table) => [index('idx_assignments_rider').on(table.deliveryPersonnelId)],
);

// 15. Payments
export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    method: text('method').notNull(), // COD | ESEWA | KHALTI | FONEPAY_QR | BANK_TRANSFER
    status: text('status').notNull().default('PENDING'), // PENDING | PAID | FAILED | REFUNDED | CASH_ON_DELIVERY
    amountNpr: integer('amount_npr').notNull(),
    transactionRef: text('transaction_ref').notNull().unique(),
    gatewayTransactionId: text('gateway_transaction_id'),
    gatewayPayloadJson: text('gateway_payload_json').notNull().default('{}'),
    verifiedAt: timestamp('verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_payments_order').on(table.orderId)],
);

// 16. Reviews
export const reviews = pgTable(
  'reviews',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    customerName: text('customer_name').notNull(),
    rating: integer('rating').notNull(), // 1-5
    comment: text('comment').notNull(),
    isVerifiedPurchase: boolean('is_verified_purchase').notNull().default(false),
    isApproved: boolean('is_approved').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_reviews_product').on(table.productId)],
);

// 17. Inventory (Ingredients & Supplies)
export const inventory = pgTable('inventory', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  category: text('category').notNull(), // Tea Leaves | Dairy | Sweetener | Spices | Packaging
  unit: text('unit').notNull(), // grams | ml | pcs
  currentStock: doublePrecision('current_stock').notNull().default(0),
  lowStockThreshold: doublePrecision('low_stock_threshold').notNull().default(100),
  unitCostNpr: doublePrecision('unit_cost_npr').notNull().default(0),
  consumptionPerCup: doublePrecision('consumption_per_cup').notNull().default(0),
  appliesToAllBeverages: boolean('applies_to_all_beverages').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 18. Stock Transactions
export const stockTransactions = pgTable(
  'stock_transactions',
  {
    id: serial('id').primaryKey(),
    inventoryId: integer('inventory_id')
      .references(() => inventory.id, { onDelete: 'cascade' })
      .notNull(),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    changeAmount: doublePrecision('change_amount').notNull(),
    transactionType: text('transaction_type').notNull(), // RESTOCK | ORDER_CONSUMPTION | MANUAL_ADJUSTMENT
    notes: text('notes').notNull().default(''),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_stock_tx_inventory').on(table.inventoryId)],
);

// 19. Notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    audience: text('audience').notNull().default('CUSTOMER'), // CUSTOMER | ADMIN | DELIVERY
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull().default('IN_APP'), // IN_APP | SMS | WHATSAPP
    title: text('title').notNull(),
    message: text('message').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_notifications_user').on(table.userId),
    index('idx_notifications_audience').on(table.audience),
  ],
);

// 20. Business Settings
export const businessSettings = pgTable('business_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: text('value').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 21. Customer Wishlists / Favourites
export const wishlists = pgTable(
  'wishlists',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('idx_wishlist_user_product').on(table.userId, table.productId)],
);

// 22. Recurring Tea Subscriptions (Daily / Weekday / Weekend Birgunj deliveries)
export const teaSubscriptions = pgTable(
  'tea_subscriptions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    deliveryZoneId: integer('delivery_zone_id')
      .references(() => deliveryZones.id, { onDelete: 'restrict' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    variantId: integer('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    customizationsSummary: text('customizations_summary').notNull().default('Normal Sugar, Normal Milk'),
    customizationsJson: text('customizations_json').notNull().default('[]'),
    quantity: integer('quantity').notNull().default(1),
    cadence: text('cadence').notNull().default('DAILY'), // DAILY | WEEKDAYS | WEEKENDS
    deliverySlot: text('delivery_slot').notNull().default('07:30 AM'),
    customerPhone: text('customer_phone').notNull(),
    deliveryAddress: text('delivery_address').notNull(),
    areaTole: text('area_tole').notNull(),
    landmark: text('landmark').notNull().default(''),
    status: text('status').notNull().default('ACTIVE'), // ACTIVE | PAUSED | CANCELLED
    lastOrderGeneratedDate: text('last_order_generated_date'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_subscriptions_user').on(table.userId),
    index('idx_subscriptions_status').on(table.status),
  ],
);

// 23. Rider COD Cash Settlements Ledger
export const codSettlements = pgTable(
  'cod_settlements',
  {
    id: serial('id').primaryKey(),
    deliveryPersonnelId: integer('delivery_personnel_id')
      .references(() => deliveryPersonnel.id, { onDelete: 'restrict' })
      .notNull(),
    amountNpr: integer('amount_npr').notNull(),
    ordersCount: integer('orders_count').notNull().default(0),
    notes: text('notes').notNull().default(''),
    settledByUserId: integer('settled_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    settledAt: timestamp('settled_at').defaultNow().notNull(),
  },
  (table) => [index('idx_cod_settlements_rider').on(table.deliveryPersonnelId)],
);

// 24. Rider Salary & Commission Payout Distribution Ledger
export const riderPayouts = pgTable(
  'rider_payouts',
  {
    id: serial('id').primaryKey(),
    deliveryPersonnelId: integer('delivery_personnel_id')
      .references(() => deliveryPersonnel.id, { onDelete: 'restrict' })
      .notNull(),
    periodLabel: text('period_label').notNull(), // e.g. 2026-12 or 2026-12-01 to 2026-12-15
    periodStart: timestamp('period_start').notNull(),
    periodEnd: timestamp('period_end').notNull(),
    compensationModeSnapshot: text('compensation_mode_snapshot').notNull().default('SALARY_PLUS_COMMISSION'),
    workingDays: integer('working_days').notNull().default(30),
    daysInPeriod: integer('days_in_period').notNull().default(30),
    deliveredOrdersCount: integer('delivered_orders_count').notNull().default(0),
    totalCupsDelivered: integer('total_cups_delivered').notNull().default(0),
    totalChaiSalesNpr: integer('total_chai_sales_npr').notNull().default(0),
    totalDeliveryFeesCollectedNpr: integer('total_delivery_fees_collected_npr').notNull().default(0),
    baseSalaryNpr: integer('base_salary_npr').notNull().default(0),
    deliveryFeeCommissionNpr: integer('delivery_fee_commission_npr').notNull().default(0),
    chaiCommissionNpr: integer('chai_commission_npr').notNull().default(0),
    bonusNpr: integer('bonus_npr').notNull().default(0),
    deductionNpr: integer('deduction_npr').notNull().default(0),
    netPayableNpr: integer('net_payable_npr').notNull().default(0),
    status: text('status').notNull().default('PAID'), // DRAFT | PAID
    paymentMethod: text('payment_method').notNull().default('CASH'), // CASH | BANK_TRANSFER | ESEWA | KHALTI
    paymentReference: text('payment_reference').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_rider_payouts_rider').on(table.deliveryPersonnelId),
    index('idx_rider_payouts_period').on(table.periodLabel),
  ],
);

// Drizzle Relations
export const productCategoriesRelations = relations(productCategories, ({ many }) => ({
  products: many(products),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(productCategories, {
    fields: [products.categoryId],
    references: [productCategories.id],
  }),
  variants: many(productVariants),
  reviews: many(reviews),
}));

export const productVariantsRelations = relations(productVariants, ({ one }) => ({
  product: one(products, {
    fields: [productVariants.productId],
    references: [products.id],
  }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, {
    fields: [orders.userId],
    references: [users.id],
  }),
  deliveryZone: one(deliveryZones, {
    fields: [orders.deliveryZoneId],
    references: [deliveryZones.id],
  }),
  items: many(orderItems),
  payments: many(payments),
  assignment: one(deliveryAssignments, {
    fields: [orders.id],
    references: [deliveryAssignments.orderId],
  }),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  product: one(products, {
    fields: [orderItems.productId],
    references: [products.id],
  }),
}));
