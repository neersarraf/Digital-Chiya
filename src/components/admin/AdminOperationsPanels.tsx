import { useCallback, useEffect, useState } from 'react';
import {
  Banknote,
  Bell,
  BellOff,
  CalendarClock,
  CheckCircle2,
  Clock,
  MessageCircle,
  Play,
  Printer,
  RefreshCw,
  UtensilsCrossed,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  CodSettlementRecord,
  DailyCashSummary,
  OrderRecord,
  RiderCodSummary,
  TeaSubscriptionRecord,
} from '../../types';
import { formatNpr, type OrderStatus } from '../../utils/pricing';
import { apiRequest } from '../../lib/api';
import { playOrderRingAlarm, requestNotificationPermission } from '../../hooks/useLiveEvents';

function formatWhatsAppPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('977')) return digits;
  if (digits.length === 10) return `977${digits}`;
  return digits;
}

export function buildWhatsAppOrderLink(order: OrderRecord): string {
  const phone = formatWhatsAppPhone(order.customerPhone);
  const statusText = order.status.replace(/_/g, ' ');
  const text = `Namaste ${order.customerName}! Update from Siya Chiya Birgunj: Your order ${order.orderNumber} (${formatNpr(order.grandTotalNpr)}) is now ${statusText}. Thank you for choosing Siya Chiya!`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

interface KitchenQueueProps {
  orders: OrderRecord[];
  soundEnabled: boolean;
  onToggleSound: () => void;
  onAdvanceStatus: (orderId: number, status: OrderStatus) => Promise<void>;
  onOpenPrint: (order: OrderRecord, mode: 'kot' | 'bill') => void;
}

export function AdminKitchenQueuePanel({
  orders,
  soundEnabled,
  onToggleSound,
  onAdvanceStatus,
  onOpenPrint,
}: KitchenQueueProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const activeQueue = orders
    .filter((o) =>
      ['ORDER_PLACED', 'ORDER_CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP'].includes(o.status),
    )
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const handleEnableNotifications = async () => {
    const p = await requestNotificationPermission();
    setNotifPerm(p);
  };

  return (
    <div className="space-y-5">
      {/* Live Kitchen Controls Bar */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <UtensilsCrossed className="w-4 h-4 text-[#2D5A3D]" />
          <div>
            <p className="text-sm font-semibold text-[#231710]">
              Active Kitchen Queue ({activeQueue.length})
            </p>
            <p className="text-xs text-[#6B584B]">
              Auto-syncs live when customers place or cancel orders · Oldest ticket first
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onToggleSound();
              if (!soundEnabled) playOrderRingAlarm();
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border ${
              soundEnabled
                ? 'border-[#2D5A3D] bg-[#EAF4EE] text-[#2D5A3D]'
                : 'border-[#D8CCB8] bg-[#FAF8F4] text-[#6B584B]'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            Bell Alert: {soundEnabled ? 'ON' : 'OFF'}
          </button>

          {notifPerm !== 'unsupported' && (
            <button
              type="button"
              onClick={handleEnableNotifications}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border ${
                notifPerm === 'granted'
                  ? 'border-[#2D5A3D] bg-[#EAF4EE] text-[#2D5A3D]'
                  : 'border-[#D8CCB8] bg-white text-[#231710]'
              }`}
            >
              {notifPerm === 'granted' ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
              {notifPerm === 'granted' ? 'Browser Alerts On' : 'Enable Browser Alerts'}
            </button>
          )}
        </div>
      </div>

      {activeQueue.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#E6DEC8] p-12 text-center space-y-1.5">
          <p className="font-serif text-lg text-[#231710]">Kitchen queue is all caught up</p>
          <p className="text-xs text-[#6B584B]">
            New orders from Birgunj customers will appear here automatically with a bell chime.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {activeQueue.map((o) => {
            const elapsedMin = Math.max(0, Math.floor((nowMs - new Date(o.createdAt).getTime()) / 60000));
            const isUrgent = elapsedMin >= 15;
            const nextAction: { label: string; status: OrderStatus; tone: string } | null =
              o.status === 'ORDER_PLACED'
                ? { label: 'Confirm Order', status: 'ORDER_CONFIRMED', tone: 'bg-[#2D5A3D] text-white' }
                : o.status === 'ORDER_CONFIRMED'
                  ? { label: 'Start Brewing', status: 'PREPARING', tone: 'bg-[#3B2314] text-white' }
                  : o.status === 'PREPARING'
                    ? { label: 'Mark Ready', status: 'READY_FOR_PICKUP', tone: 'bg-[#2D5A3D] text-white' }
                    : o.status === 'READY_FOR_PICKUP'
                      ? { label: 'Send Out for Delivery', status: 'OUT_FOR_DELIVERY', tone: 'bg-[#3B2314] text-white' }
                      : null;

            return (
              <div
                key={o.id}
                className={`bg-white rounded-xl border p-4 flex flex-col justify-between gap-4 ${
                  isUrgent ? 'border-[#D9822B]' : 'border-[#E6DEC8]'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2 border-b border-[#F0E9DC] pb-2.5">
                    <div>
                      <p className="font-mono text-base font-bold text-[#231710]">{o.orderNumber}</p>
                      <p className="text-xs text-[#6B584B]">
                        {o.customerName} · {o.zoneName}
                      </p>
                    </div>
                    <div className="text-right">
                      <span
                        className={`inline-flex items-center gap-1 font-mono tabular-nums text-xs font-semibold px-2 py-0.5 rounded ${
                          isUrgent ? 'bg-[#FDF2E6] text-[#B25400]' : 'bg-[#EFE8DC] text-[#3B2314]'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        {elapsedMin}m
                      </span>
                      <p className="text-[11px] font-semibold text-[#2D5A3D] mt-1">
                        {o.status.replace(/_/g, ' ')}
                      </p>
                    </div>
                  </div>

                  {o.isScheduled && o.scheduledFor && (
                    <div className="px-2.5 py-1.5 rounded-lg bg-[#EAF4EE] text-[#2D5A3D] text-xs font-semibold flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                      Scheduled: {o.scheduledFor}
                    </div>
                  )}

                  <ul className="space-y-2 text-xs">
                    {o.items.map((item, idx) => (
                      <li key={idx} className="p-2.5 rounded-lg bg-[#FAF8F4] border border-[#EFE8DC]">
                        <p className="font-semibold text-[#231710] text-sm">
                          {item.quantity}× {item.historicalProductName}{' '}
                          <span className="text-xs font-normal text-[#6B584B]">
                            ({item.historicalVariantLabel})
                          </span>
                        </p>
                        {item.customizationsSummary && (
                          <p className="text-xs font-semibold text-[#8B5A2B] mt-0.5">
                            {item.customizationsSummary}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>

                  {o.deliveryInstructions && (
                    <p className="text-xs text-[#9E3A2F] bg-[#FDF2F0] px-2.5 py-1.5 rounded-lg">
                      <strong>Note:</strong> {o.deliveryInstructions}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#F0E9DC]">
                  {nextAction && (
                    <button
                      type="button"
                      onClick={() => onAdvanceStatus(o.id, nextAction.status)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${nextAction.tone}`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {nextAction.label}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenPrint(o, 'kot')}
                    className="px-2.5 py-2 rounded-lg border border-[#D8CCB8] text-xs font-medium text-[#231710] inline-flex items-center gap-1"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    80mm KOT
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPrint(o, 'bill')}
                    className="px-2.5 py-2 rounded-lg border border-[#D8CCB8] text-xs font-medium text-[#231710] inline-flex items-center gap-1"
                  >
                    Bill
                  </button>
                  <a
                    href={buildWhatsAppOrderLink(o)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ml-auto px-2.5 py-2 rounded-lg bg-[#25D366] hover:bg-[#1FB857] text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AdminCodSettlementPanel({ refreshSignal }: { refreshSignal: number }) {
  const [todaySummary, setTodaySummary] = useState<DailyCashSummary | null>(null);
  const [riders, setRiders] = useState<RiderCodSummary[]>([]);
  const [settlements, setSettlements] = useState<CodSettlementRecord[]>([]);
  const [selectedRiderId, setSelectedRiderId] = useState<number>(0);
  const [amountNpr, setAmountNpr] = useState('');
  const [ordersCount, setOrdersCount] = useState('1');
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [settlingRiderId, setSettlingRiderId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        todaySummary?: DailyCashSummary;
        riders?: RiderCodSummary[];
        summaries?: RiderCodSummary[];
        settlements?: CodSettlementRecord[];
      }>('/api/admin/cod-settlements', { requireToken: true });
      const list = res.riders ?? res.summaries ?? [];
      setTodaySummary(res.todaySummary ?? null);
      setRiders(list);
      setSettlements(res.settlements ?? []);
      if (list.length > 0) {
        setSelectedRiderId((prev) => prev || list[0].riderId);
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to load COD settlements.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData, refreshSignal]);

  const handleRecordSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiRequest('/api/admin/cod-settlements', {
        method: 'POST',
        requireToken: true,
        body: JSON.stringify({
          deliveryPersonnelId: selectedRiderId,
          amountNpr: Number(amountNpr),
          ordersCount: Number(ordersCount) || 0,
          notes: notes.trim(),
        }),
      });
      setAmountNpr('');
      setNotes('');
      setMsg('COD cash settlement recorded successfully.');
      await loadData();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to record settlement.');
    }
  };

  const handleQuickSettleRider = async (r: RiderCodSummary) => {
    if (r.unsettledBalanceNpr <= 0) return;
    setSettlingRiderId(r.riderId);
    setMsg(null);
    try {
      await apiRequest('/api/admin/cod-settlements', {
        method: 'POST',
        requireToken: true,
        body: JSON.stringify({
          deliveryPersonnelId: r.riderId,
          amountNpr: r.unsettledBalanceNpr,
          ordersCount: r.todayCodOrders || r.deliveredCodOrders || 0,
          notes: `Full COD cash handover (${todaySummary?.dateLabel || 'Today'})`,
        }),
      });
      setMsg(`Settled ${formatNpr(r.unsettledBalanceNpr)} from ${r.riderName}.`);
      await loadData();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to settle rider balance.');
    } finally {
      setSettlingRiderId(null);
    }
  };

  const totalCollected = riders.reduce((s, r) => s + r.totalCollectedNpr, 0);
  const totalSettled = riders.reduce((s, r) => s + r.totalSettledNpr, 0);
  const totalUnsettled = riders.reduce((s, r) => s + r.unsettledBalanceNpr, 0);

  return (
    <div className="space-y-6">
      {/* Today's Shop Day-End Cash & Online Hisab */}
      {todaySummary && (
        <div className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0E9DC] pb-3">
            <div>
              <h2 className="font-sans text-base font-semibold text-[#231710]">
                Today&rsquo;s Shop Closing Hisab ({todaySummary.dateLabel})
              </h2>
              <p className="text-xs text-[#6B584B]">
                {todaySummary.totalOrdersCount} orders · {todaySummary.totalCupsSold} items sold today
              </p>
            </div>
            <span className="font-mono tabular-nums text-lg font-bold text-[#231710]">
              Total Sales: {formatNpr(todaySummary.totalSalesNpr)}
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-lg bg-[#EAF4EE] border border-[#CBE0D1] p-3.5">
              <p className="text-[11px] font-medium text-[#2D5A3D]">Cash in Shop Drawer</p>
              <p className="font-mono tabular-nums text-xl font-bold text-[#2D5A3D] mt-1">
                {formatNpr(todaySummary.cashInShopDrawerNpr)}
              </p>
              <p className="text-[11px] text-[#4A6B56] mt-0.5">
                Counter {formatNpr(todaySummary.counterCashNpr)} + Rider Submitted {formatNpr(todaySummary.riderCodSettledTodayNpr)}
              </p>
            </div>
            <div className="rounded-lg bg-[#FAF8F4] border border-[#E6DEC8] p-3.5">
              <p className="text-[11px] font-medium text-[#6B584B]">Online / QR Received</p>
              <p className="font-mono tabular-nums text-xl font-bold text-[#231710] mt-1">
                {formatNpr(todaySummary.digitalPaidNpr)}
              </p>
              <p className="text-[11px] text-[#6B584B] mt-0.5">Fonepay, eSewa, Khalti & Bank</p>
            </div>
            <div className="rounded-lg bg-[#FAF8F4] border border-[#E6DEC8] p-3.5">
              <p className="text-[11px] font-medium text-[#6B584B]">Rider COD Collected Today</p>
              <p className="font-mono tabular-nums text-xl font-bold text-[#231710] mt-1">
                {formatNpr(todaySummary.riderCodCollectedTodayNpr)}
              </p>
              <p className="text-[11px] text-[#6B584B] mt-0.5">Delivered COD orders today</p>
            </div>
            <div className="rounded-lg bg-[#FDF2F0] border border-[#E6BDB7] p-3.5">
              <p className="text-[11px] font-medium text-[#9E3A2F]">Pending with Riders (Today)</p>
              <p className="font-mono tabular-nums text-xl font-bold text-[#9E3A2F] mt-1">
                {formatNpr(todaySummary.riderCodPendingTodayNpr)}
              </p>
              <p className="text-[11px] text-[#9E3A2F] mt-0.5">Yet to submit to shop counter</p>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
          <p className="text-xs text-[#6B584B]">All-Time Delivered COD Cash</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#231710] mt-1">
            {formatNpr(totalCollected)}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
          <p className="text-xs text-[#6B584B]">Settled with Shop Counter</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#2D5A3D] mt-1">
            {formatNpr(totalSettled)}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
          <p className="text-xs text-[#6B584B]">Total Pending Cash with Riders</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#9E3A2F] mt-1">
            {formatNpr(totalUnsettled)}
          </p>
        </div>
      </div>

      {/* Record Settlement Form */}
      <form onSubmit={handleRecordSettlement} className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-4">
        <h2 className="font-sans text-base font-semibold text-[#231710] flex items-center gap-2">
          <Banknote className="w-4 h-4 text-[#2D5A3D]" />
          Record Rider COD Cash Handover
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
          <select
            value={selectedRiderId}
            onChange={(e) => {
              const id = Number(e.target.value);
              setSelectedRiderId(id);
              const found = riders.find((r) => r.riderId === id);
              if (found && found.unsettledBalanceNpr > 0) {
                setAmountNpr(String(found.unsettledBalanceNpr));
              }
            }}
            className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          >
            <option value={0}>Select Delivery Rider</option>
            {riders.map((r) => (
              <option key={r.riderId} value={r.riderId}>
                {r.riderName} (Balance: {formatNpr(r.unsettledBalanceNpr)})
              </option>
            ))}
          </select>
          <input
            type="number"
            required
            min={1}
            value={amountNpr}
            onChange={(e) => setAmountNpr(e.target.value)}
            placeholder="Cash Received (NPR)"
            className="px-3 py-2 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <input
            type="number"
            min={0}
            value={ordersCount}
            onChange={(e) => setOrdersCount(e.target.value)}
            placeholder="COD Orders"
            className="px-3 py-2 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <button
            type="submit"
            disabled={!selectedRiderId || !amountNpr}
            className="px-4 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold disabled:opacity-50"
          >
            Record Cash
          </button>
        </div>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional note (e.g. Evening shift handover)"
          className="w-full px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
        />
        {msg && <p className="text-xs text-[#2D5A3D] font-medium">{msg}</p>}
      </form>

      {/* Per-Rider COD Summary Table */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E6DEC8] flex items-center justify-between">
          <h3 className="font-sans text-sm font-semibold text-[#231710]">Rider COD Balances</h3>
          <button
            type="button"
            onClick={loadData}
            className="text-xs text-[#2D5A3D] inline-flex items-center gap-1 font-medium"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
        {riders.length === 0 ? (
          <p className="p-6 text-xs text-[#6B584B]">No riders registered yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#EFE8DC] text-left text-xs text-[#6B584B]">
                  <th className="py-2.5 px-5">Rider</th>
                  <th className="py-2.5 px-4 text-right">Today COD</th>
                  <th className="py-2.5 px-4 text-right">All-Time Collected</th>
                  <th className="py-2.5 px-4 text-right">Settled</th>
                  <th className="py-2.5 px-4 text-right">Pending Balance</th>
                  <th className="py-2.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4EFE6]">
                {riders.map((r) => (
                  <tr key={r.riderId}>
                    <td className="py-2.5 px-5">
                      <p className="font-medium text-[#231710]">{r.riderName}</p>
                      <p className="text-xs text-[#6B584B]">{r.riderPhone}</p>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                      {formatNpr(r.todayCollectedNpr ?? 0)}
                      <span className="block text-[11px] text-[#6B584B]">{r.todayCodOrders ?? 0} orders</span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatNpr(r.totalCollectedNpr)}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#2D5A3D]">
                      {formatNpr(r.totalSettledNpr)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#9E3A2F]">
                      {formatNpr(r.unsettledBalanceNpr)}
                    </td>
                    <td className="py-2.5 px-5 text-right">
                      {r.unsettledBalanceNpr > 0 ? (
                        <button
                          type="button"
                          disabled={settlingRiderId === r.riderId}
                          onClick={() => handleQuickSettleRider(r)}
                          className="px-3 py-1.5 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
                        >
                          {settlingRiderId === r.riderId ? 'Saving...' : 'Settle Full'}
                        </button>
                      ) : (
                        <span className="text-xs text-[#2D5A3D] font-medium">Clear</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Settlement Ledger */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E6DEC8]">
          <h3 className="font-sans text-sm font-semibold text-[#231710]">Recent Settlement Ledger</h3>
        </div>
        {settlements.length === 0 ? (
          <p className="p-6 text-xs text-[#6B584B]">No cash settlements recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#EFE8DC] text-left text-[#6B584B]">
                  <th className="py-2.5 px-5">Date</th>
                  <th className="py-2.5 px-4">Rider</th>
                  <th className="py-2.5 px-4">Notes</th>
                  <th className="py-2.5 px-5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4EFE6]">
                {settlements.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 px-5 text-[#6B584B]">{new Date(s.settledAt).toLocaleString()}</td>
                    <td className="py-2.5 px-4 font-medium text-[#231710]">{s.riderName}</td>
                    <td className="py-2.5 px-4 text-[#6B584B]">{s.notes || `${s.ordersCount} COD orders`}</td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums font-semibold text-[#2D5A3D]">
                      {formatNpr(s.amountNpr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminSubscriptionsPanel({
  refreshSignal,
  onOrderGenerated,
}: {
  refreshSignal: number;
  onOrderGenerated: () => Promise<void>;
}) {
  const [subscriptions, setSubscriptions] = useState<TeaSubscriptionRecord[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadSubs = useCallback(async () => {
    const res = await apiRequest<{ subscriptions: TeaSubscriptionRecord[] }>(
      '/api/admin/subscriptions',
      { requireToken: true },
    );
    setSubscriptions(res.subscriptions);
  }, []);

  useEffect(() => {
    loadSubs().catch(() => {});
  }, [loadSubs, refreshSignal]);

  const handleGenerateOrder = async (subId: number) => {
    setBusyId(subId);
    setMsg(null);
    try {
      const res = await apiRequest<{ orderNumber?: string; order?: { orderNumber?: string } }>(
        `/api/admin/subscriptions/${subId}/generate-order`,
        { method: 'POST', requireToken: true },
      );
      const generatedNo = res.orderNumber || res.order?.orderNumber || '';
      setMsg(`Generated live kitchen order ${generatedNo} from subscription!`);
      await loadSubs();
      await onOrderGenerated();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to generate order.');
    } finally {
      setBusyId(null);
    }
  };

  // Current Asia/Kathmandu YYYY-MM-DD date to prevent same-day double dispatch clicks
  const todayKathmandu = (() => {
    const ktm = new Date(Date.now() + (5 * 60 + 45) * 60 * 1000);
    return `${ktm.getUTCFullYear()}-${String(ktm.getUTCMonth() + 1).padStart(2, '0')}-${String(ktm.getUTCDate()).padStart(2, '0')}`;
  })();

  return (
    <div className="space-y-4">
      {msg && (
        <div className="p-3.5 rounded-lg bg-[#EAF4EE] border border-[#CBE0D1] text-xs text-[#2D5A3D] font-medium">
          {msg}
        </div>
      )}

      <div className="bg-white rounded-xl border border-[#E6DEC8] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E6DEC8]">
          <h2 className="font-sans text-sm font-semibold text-[#231710]">
            Active & Scheduled Birgunj Tea Subscriptions ({subscriptions.length})
          </h2>
          <p className="text-xs text-[#6B584B] mt-0.5">
            Click &ldquo;Generate Today&rsquo;s Order&rdquo; to dispatch a recurring customer&rsquo;s daily tea straight into the Kitchen Queue.
          </p>
        </div>

        {subscriptions.length === 0 ? (
          <p className="p-8 text-center text-sm text-[#6B584B]">
            No customer tea subscriptions created yet.
          </p>
        ) : (
          <div className="divide-y divide-[#F0E9DC]">
            {subscriptions.map((sub) => {
              const dispatchedToday = sub.lastOrderGeneratedDate === todayKathmandu;
              return (
                <div key={sub.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-[#231710]">
                      {sub.customerName || 'Customer'} · {sub.quantity}× {sub.productName}
                    </p>
                    <p className="text-xs text-[#2D5A3D] font-medium">
                      {sub.cadence} · {sub.deliverySlot} · {sub.status}
                    </p>
                    <p className="text-xs text-[#6B584B]">
                      {sub.deliveryAddress}, {sub.areaTole} ({sub.zoneName}) · {sub.customerPhone}
                    </p>
                    {sub.lastOrderGeneratedDate && (
                      <p className="text-[11px] text-[#8B7564]">
                        Last dispatched: {sub.lastOrderGeneratedDate}
                      </p>
                    )}
                  </div>

                  {sub.status === 'ACTIVE' && (
                    <button
                      type="button"
                      disabled={busyId === sub.id || dispatchedToday}
                      onClick={() => handleGenerateOrder(sub.id)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 ${
                        dispatchedToday
                          ? 'bg-[#EAF4EE] text-[#2D5A3D] border border-[#CBE0D1]'
                          : 'bg-[#2D5A3D] hover:bg-[#234730] text-white'
                      }`}
                    >
                      {dispatchedToday ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      {dispatchedToday
                        ? 'Dispatched Today'
                        : busyId === sub.id
                          ? 'Creating...'
                          : "Generate Today's Order"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
