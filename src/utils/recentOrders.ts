export interface RecentOrderSummary {
  orderNumber: string;
  customerPhone: string;
  grandTotalNpr: number;
  status: string;
  placedAt: string;
}

const RECENT_ORDERS_KEY = 'siya_chiya_recent_orders_v1';
const MAX_RECENT_ORDERS = 5;

export function upsertRecentOrderList(
  existing: RecentOrderSummary[],
  entry: RecentOrderSummary,
  maxItems = MAX_RECENT_ORDERS,
): RecentOrderSummary[] {
  const cleanOrderNo = entry.orderNumber.trim().toUpperCase();
  if (!cleanOrderNo) return existing.slice(0, maxItems);
  const filtered = existing.filter((item) => item.orderNumber.toUpperCase() !== cleanOrderNo);
  return [{ ...entry, orderNumber: cleanOrderNo }, ...filtered].slice(0, maxItems);
}

export function isRecentOrderWithinHours(
  placedAtIso: string,
  hours = 6,
  nowMs = Date.now(),
): boolean {
  const placedMs = new Date(placedAtIso).getTime();
  if (!Number.isFinite(placedMs)) return false;
  const diff = nowMs - placedMs;
  return diff >= 0 && diff <= hours * 60 * 60 * 1000;
}

export function formatGoogleMapsPinUrl(lat: number, lng: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '';
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return '';
  return `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

export function loadRecentOrdersFromStorage(): RecentOrderSummary[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_ORDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is RecentOrderSummary =>
          Boolean(x && typeof x.orderNumber === 'string' && typeof x.customerPhone === 'string'),
      )
      .slice(0, MAX_RECENT_ORDERS);
  } catch {
    return [];
  }
}

export function saveRecentOrdersToStorage(list: RecentOrderSummary[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RECENT_ORDERS_KEY, JSON.stringify(list.slice(0, MAX_RECENT_ORDERS)));
  } catch {
    // ignore storage quota errors
  }
}
