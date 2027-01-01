export interface QuickOrderLineInput {
  unitPriceNpr: number;
  quantity: number;
}

export interface QuickOrderTotals {
  subtotalNpr: number;
  discountNpr: number;
  deliveryChargeNpr: number;
  grandTotalNpr: number;
  totalQty: number;
}

export interface DailyCashOrderInput {
  id: number;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  grandTotalNpr: number;
  createdAt: Date | string;
  assignedRiderId: number | null;
  itemCount: number;
}

export interface DailyCodSettlementInput {
  deliveryPersonnelId: number;
  amountNpr: number;
  settledAt: Date | string;
}

export interface RiderTodayCodBreakdown {
  riderId: number;
  todayCodOrders: number;
  todayCollectedNpr: number;
  todaySettledNpr: number;
  todayUnsettledNpr: number;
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

const KATHMANDU_OFFSET_MS = (5 * 60 + 45) * 60 * 1000;

export function getKathmanduDateKey(input: Date | string): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const ktm = new Date(d.getTime() + KATHMANDU_OFFSET_MS);
  const y = ktm.getUTCFullYear();
  const m = String(ktm.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ktm.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeQuickOrderTotals(
  lines: QuickOrderLineInput[],
  rawDiscountNpr = 0,
  rawDeliveryChargeNpr = 0,
): QuickOrderTotals {
  let subtotalNpr = 0;
  let totalQty = 0;
  for (const line of lines) {
    const qty = Math.max(0, Math.min(200, Math.round(Number(line.quantity) || 0)));
    const price = Math.max(0, Math.round(Number(line.unitPriceNpr) || 0));
    subtotalNpr += price * qty;
    totalQty += qty;
  }

  const discountNpr = Math.min(
    subtotalNpr,
    Math.max(0, Math.round(Number(rawDiscountNpr) || 0)),
  );
  const deliveryChargeNpr = Math.max(0, Math.min(5000, Math.round(Number(rawDeliveryChargeNpr) || 0)));
  const grandTotalNpr = Math.max(0, subtotalNpr - discountNpr) + deliveryChargeNpr;

  return {
    subtotalNpr,
    discountNpr,
    deliveryChargeNpr,
    grandTotalNpr,
    totalQty,
  };
}

export function computeDailyCashSummary(
  orders: DailyCashOrderInput[],
  settlements: DailyCodSettlementInput[],
  riderIds: number[],
  now: Date = new Date(),
): {
  summary: DailyCashSummary;
  perRiderToday: Map<number, RiderTodayCodBreakdown>;
} {
  const todayKey = getKathmanduDateKey(now);
  const perRiderToday = new Map<number, RiderTodayCodBreakdown>();
  for (const rid of riderIds) {
    perRiderToday.set(rid, {
      riderId: rid,
      todayCodOrders: 0,
      todayCollectedNpr: 0,
      todaySettledNpr: 0,
      todayUnsettledNpr: 0,
    });
  }

  let totalOrdersCount = 0;
  let completedOrdersCount = 0;
  let totalCupsSold = 0;
  let totalSalesNpr = 0;
  let counterCashNpr = 0;
  let riderCodCollectedTodayNpr = 0;
  let digitalPaidNpr = 0;

  for (const ord of orders) {
    if (getKathmanduDateKey(ord.createdAt) !== todayKey) continue;
    if (['CANCELLED', 'REJECTED', 'FAILED_DELIVERY'].includes(ord.status)) continue;

    totalOrdersCount += 1;
    totalCupsSold += Math.max(0, ord.itemCount);
    totalSalesNpr += Math.max(0, ord.grandTotalNpr);
    if (ord.status === 'DELIVERED') {
      completedOrdersCount += 1;
    }

    if (ord.paymentMethod === 'COD') {
      if (ord.assignedRiderId !== null) {
        if (ord.status === 'DELIVERED') {
          riderCodCollectedTodayNpr += ord.grandTotalNpr;
          const entry = perRiderToday.get(ord.assignedRiderId) ?? {
            riderId: ord.assignedRiderId,
            todayCodOrders: 0,
            todayCollectedNpr: 0,
            todaySettledNpr: 0,
            todayUnsettledNpr: 0,
          };
          entry.todayCodOrders += 1;
          entry.todayCollectedNpr += ord.grandTotalNpr;
          perRiderToday.set(ord.assignedRiderId, entry);
        }
      } else if (ord.status === 'DELIVERED' || ord.paymentStatus === 'PAID') {
        counterCashNpr += ord.grandTotalNpr;
      }
    } else if (ord.paymentStatus === 'PAID') {
      digitalPaidNpr += ord.grandTotalNpr;
    }
  }

  let riderCodSettledTodayNpr = 0;
  for (const s of settlements) {
    if (getKathmanduDateKey(s.settledAt) !== todayKey) continue;
    const amt = Math.max(0, s.amountNpr);
    riderCodSettledTodayNpr += amt;
    const entry = perRiderToday.get(s.deliveryPersonnelId);
    if (entry) {
      entry.todaySettledNpr += amt;
    }
  }

  for (const entry of perRiderToday.values()) {
    entry.todayUnsettledNpr = Math.max(0, entry.todayCollectedNpr - entry.todaySettledNpr);
  }

  const riderCodPendingTodayNpr = Math.max(0, riderCodCollectedTodayNpr - riderCodSettledTodayNpr);
  const cashInShopDrawerNpr = counterCashNpr + riderCodSettledTodayNpr;

  return {
    summary: {
      dateLabel: todayKey,
      totalOrdersCount,
      completedOrdersCount,
      totalCupsSold,
      totalSalesNpr,
      counterCashNpr,
      riderCodCollectedTodayNpr,
      riderCodSettledTodayNpr,
      riderCodPendingTodayNpr,
      digitalPaidNpr,
      cashInShopDrawerNpr,
    },
    perRiderToday,
  };
}

export function getUnacknowledgedPendingIds(
  orders: Array<{ id: number; status: string }>,
  acknowledgedIds: ReadonlySet<number>,
): number[] {
  return orders
    .filter((o) => o.status === 'ORDER_PLACED' && !acknowledgedIds.has(o.id))
    .map((o) => o.id);
}
