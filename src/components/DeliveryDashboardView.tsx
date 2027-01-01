import { useCallback, useEffect, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  ExternalLink,
  LogOut,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  Truck,
  Wallet,
  XCircle,
} from 'lucide-react';
import type { AuthUser, OrderRecord } from '../types';
import { formatNpr } from '../utils/pricing';
import {
  COMPENSATION_MODE_LABELS,
  summarizeCompensationPlan,
  type RiderCompensationPlan,
  type RiderPeriodPayrollResult,
} from '../utils/payroll';
import { apiRequest, setMemorySessionToken } from '../lib/api';
import { logOutFirebase } from '../lib/firebase';
import { showBrowserNotification, useLiveEvents } from '../hooks/useLiveEvents';

interface AssignedDelivery {
  assignmentId: number;
  assignmentStatus: string;
  deliveryNotes: string;
  assignedAt: string;
  order: OrderRecord;
}

interface RiderCodStats {
  deliveredCodOrders: number;
  totalCollectedNpr: number;
  totalSettledNpr: number;
  unsettledBalanceNpr: number;
}

interface RiderEarningsPayload {
  periodLabel?: string;
  plan: RiderCompensationPlan | null;
  currentMonth: RiderPeriodPayrollResult | null;
  payouts: Array<{
    id: number;
    periodLabel: string;
    baseSalaryNpr: number;
    deliveryFeeCommissionNpr: number;
    chaiCommissionNpr: number;
    bonusNpr: number;
    deductionNpr: number;
    netPayableNpr: number;
    status: string;
    paymentMethod: string;
    paymentReference: string;
    paidAt: string | null;
  }>;
}

interface DeliveryDashboardViewProps {
  user: AuthUser | null;
  onAuthChanged: () => Promise<void>;
}

export function DeliveryDashboardView({ user, onAuthChanged }: DeliveryDashboardViewProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<AssignedDelivery[]>([]);
  const [codSummary, setCodSummary] = useState<RiderCodStats | null>(null);
  const [earnings, setEarnings] = useState<RiderEarningsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notesByOrder, setNotesByOrder] = useState<Record<number, string>>({});

  const isAuthorized = user && (user.role === 'DELIVERY' || user.role === 'ADMIN');

  const loadDeliveries = useCallback(async () => {
    if (!isAuthorized) return;
    setLoading(true);
    setError(null);
    try {
      const [res, earnRes] = await Promise.all([
        apiRequest<{
          deliveries: AssignedDelivery[];
          codSummary?: RiderCodStats | null;
        }>('/api/delivery/assigned', {
          requireToken: true,
        }),
        apiRequest<RiderEarningsPayload>('/api/delivery/earnings', {
          requireToken: true,
        }).catch(() => null),
      ]);
      setDeliveries(res.deliveries);
      setCodSummary(res.codSummary ?? null);
      setEarnings(earnRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load deliveries.');
    } finally {
      setLoading(false);
    }
  }, [isAuthorized]);

  useEffect(() => {
    loadDeliveries();
  }, [loadDeliveries]);

  // Real-time SSE sync for newly assigned deliveries, cash settlements & salary payouts
  useLiveEvents({
    channel: 'delivery',
    enabled: Boolean(isAuthorized),
    onEvent: (msg) => {
      if (msg.event === 'delivery:assigned') {
        const ordNo = typeof msg.data.orderNumber === 'string' ? msg.data.orderNumber : 'New Delivery';
        showBrowserNotification('Siya Chiya Delivery Assigned', `Order ${ordNo} assigned to you.`);
        loadDeliveries();
      } else if (['order:updated', 'cod:settled', 'payroll:updated'].includes(msg.event)) {
        loadDeliveries();
      }
    },
  });

  const handleRiderLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      if (res.user.role !== 'DELIVERY' && res.user.role !== 'ADMIN') {
        setLoginError('This account does not have delivery partner permissions.');
        return;
      }
      setMemorySessionToken(res.token);
      await onAuthChanged();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login failed.');
    }
  };

  const handleUpdateStatus = async (
    orderId: number,
    status: 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED_DELIVERY',
  ) => {
    setError(null);
    try {
      await apiRequest(`/api/delivery/orders/${orderId}/status`, {
        method: 'PATCH',
        requireToken: true,
        body: JSON.stringify({
          status,
          deliveryNotes: notesByOrder[orderId] || '',
        }),
      });
      await loadDeliveries();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      // handled
    }
  };

  const handleRiderSignOut = async () => {
    setMemorySessionToken(null);
    await logOutFirebase().catch(() => {});
    await onAuthChanged();
  };

  if (!isAuthorized) {
    return (
      <div className="max-w-md mx-auto px-4 py-14">
        <div className="bg-white rounded-xl border border-[#E6DEC8] p-6 sm:p-8 space-y-5">
          <div>
            <p className="text-xs text-[#6B584B]">Siya Chiya Birgunj Operations</p>
            <h1 className="text-2xl font-semibold text-[#231710] mt-1">Delivery Partner Login</h1>
            <p className="text-xs text-[#6B584B] mt-1">
              Sign in with the mobile number and password registered by the Siya Chiya Admin.
            </p>
          </div>
          <form onSubmit={handleRiderLogin} className="space-y-4">
            <div>
              <label htmlFor="rider-id" className="block text-xs font-medium text-[#4A3B31] mb-1">
                Registered Mobile Number or Email
              </label>
              <input
                id="rider-id"
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="98XXXXXXXX"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
            </div>
            <div>
              <label htmlFor="rider-pw" className="block text-xs font-medium text-[#4A3B31] mb-1">
                Password
              </label>
              <input
                id="rider-pw"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
            </div>
            {loginError && (
              <p role="alert" className="text-xs text-[#9E3A2F] bg-[#FDF2F0] p-3 rounded-lg border border-[#E6BDB7]">
                {loginError}
              </p>
            )}
            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-sm font-semibold"
            >
              Sign In to Delivery Portal
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E6DEC8] pb-5">
        <div>
          <p className="text-xs text-[#6B584B]">Birgunj Dispatch · {user.fullName}</p>
          <h1 className="text-3xl font-semibold text-[#231710] mt-0.5">Assigned Deliveries</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadDeliveries}
            className="px-4 py-2 rounded-lg border border-[#D8CCB8] bg-white text-xs font-semibold text-[#231710] inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Queue
          </button>
          <button
            type="button"
            onClick={handleRiderSignOut}
            className="px-3.5 py-2 rounded-lg border border-[#E6BDB7] bg-white text-xs font-semibold text-[#9E3A2F] hover:bg-[#FDF2F0] inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* COD Shift Cash Summary */}
      {codSummary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
            <p className="text-xs text-[#6B584B] flex items-center gap-1">
              <Banknote className="w-3.5 h-3.5 text-[#2D5A3D]" />
              Delivered COD
            </p>
            <p className="font-mono tabular-nums text-lg font-semibold text-[#231710] mt-1">
              {codSummary.deliveredCodOrders} orders
            </p>
          </div>
          <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
            <p className="text-xs text-[#6B584B]">Cash Collected</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-[#231710] mt-1">
              {formatNpr(codSummary.totalCollectedNpr)}
            </p>
          </div>
          <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
            <p className="text-xs text-[#6B584B]">Settled with Shop</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-[#2D5A3D] mt-1">
              {formatNpr(codSummary.totalSettledNpr)}
            </p>
          </div>
          <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
            <p className="text-xs text-[#6B584B]">Cash in Hand</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-[#9E3A2F] mt-1">
              {formatNpr(codSummary.unsettledBalanceNpr)}
            </p>
          </div>
        </div>
      )}

      {/* Rider Salary & Commission Earnings Card */}
      {earnings?.plan && earnings.currentMonth && (
        <div className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#2D5A3D] flex items-center gap-1.5">
                <Wallet className="w-4 h-4" />
                My Pay Plan & Earnings ({earnings.periodLabel})
              </p>
              <p className="text-sm font-semibold text-[#231710] mt-0.5">
                {COMPENSATION_MODE_LABELS[earnings.plan.compensationMode]} ({earnings.plan.payoutCycle})
              </p>
              <p className="text-xs text-[#6B584B]">{summarizeCompensationPlan(earnings.plan)}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-[#6B584B]">Estimated This Month</p>
              <p className="font-mono tabular-nums text-xl font-semibold text-[#2D5A3D]">
                {formatNpr(earnings.currentMonth.grossEarningsNpr)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="p-3 rounded-lg bg-[#FAF8F4] border border-[#EFE8DC]">
              <p className="text-[#6B584B]">Base Salary</p>
              <p className="font-mono tabular-nums font-semibold text-[#231710] mt-0.5">
                {formatNpr(earnings.currentMonth.baseSalaryNpr)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-[#FAF8F4] border border-[#EFE8DC]">
              <p className="text-[#6B584B]">Delivery Charge Comm.</p>
              <p className="font-mono tabular-nums font-semibold text-[#2D5A3D] mt-0.5">
                {formatNpr(earnings.currentMonth.deliveryFeeCommissionNpr)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-[#FAF8F4] border border-[#EFE8DC]">
              <p className="text-[#6B584B]">Chai Rate Comm.</p>
              <p className="font-mono tabular-nums font-semibold text-[#8B5A2B] mt-0.5">
                {formatNpr(earnings.currentMonth.chaiCommissionNpr)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-[#FAF8F4] border border-[#EFE8DC]">
              <p className="text-[#6B584B]">Month Deliveries</p>
              <p className="font-mono tabular-nums font-semibold text-[#231710] mt-0.5">
                {earnings.currentMonth.deliveredOrdersCount} ord · {earnings.currentMonth.totalCupsDelivered} cups
              </p>
            </div>
          </div>

          {earnings.payouts.length > 0 && (
            <div className="pt-3 border-t border-[#EFE8DC]">
              <p className="text-xs font-semibold text-[#231710] mb-2">Recent Salary & Commission Slips</p>
              <div className="space-y-1.5 text-xs">
                {earnings.payouts.slice(0, 5).map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[#FAF8F4] border border-[#EFE8DC]"
                  >
                    <div>
                      <span className="font-semibold text-[#231710]">{p.periodLabel}</span>
                      <span className="text-[#6B584B] ml-2">
                        Salary {formatNpr(p.baseSalaryNpr)} · Deliv {formatNpr(p.deliveryFeeCommissionNpr)} · Chai{' '}
                        {formatNpr(p.chaiCommissionNpr)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span className="font-semibold text-[#2D5A3D]">{formatNpr(p.netPayableNpr)}</span>
                      <span className="text-[11px] text-[#6B584B]">
                        {p.status} · {p.paymentMethod.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-[#FDF2F0] border border-[#E6BDB7] text-xs text-[#9E3A2F]">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-[#6B584B]">Loading assigned orders...</p>
      ) : deliveries.length === 0 ? (
        <div className="bg-white rounded-xl border border-[#E6DEC8] p-12 text-center">
          <Truck className="w-9 h-9 mx-auto text-[#A89684] mb-3" />
          <p className="font-serif text-lg text-[#231710]">No deliveries assigned right now</p>
          <p className="text-sm text-[#6B584B] mt-1">
            When Admin assigns a Birgunj order to you, it will appear here with customer contact and address details.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {deliveries.map((d) => {
            const o = d.order;
            const done = ['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status);
            return (
              <div key={d.assignmentId} className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#F0E9DC] pb-3">
                  <div>
                    <p className="font-mono text-base font-semibold text-[#231710]">{o.orderNumber}</p>
                    <p className="text-xs text-[#6B584B]">
                      Status: <strong className="text-[#2D5A3D]">{o.status.replace(/_/g, ' ')}</strong> ·{' '}
                      Payment: <strong>{o.paymentMethod}</strong> ({o.paymentStatus.replace(/_/g, ' ')})
                    </p>
                  </div>
                  <p className="font-mono tabular-nums text-lg font-semibold text-[#231710]">
                    {formatNpr(o.grandTotalNpr)}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                  <div className="space-y-1.5">
                    <p className="font-semibold text-[#231710]">{o.customerName}</p>
                    <div className="flex flex-wrap items-center gap-3">
                      <a
                        href={`tel:${o.customerPhone}`}
                        className="inline-flex items-center gap-1.5 text-sm font-mono text-[#2D5A3D] font-semibold hover:underline"
                      >
                        <Phone className="w-4 h-4" />
                        {o.customerPhone}
                      </a>
                      <a
                        href={`https://wa.me/${o.customerPhone.replace(/\D/g, '').length === 10 ? `977${o.customerPhone.replace(/\D/g, '')}` : o.customerPhone.replace(/\D/g, '')}?text=${encodeURIComponent(
                          `Namaste ${o.customerName}! I am your Siya Chiya Birgunj rider on the way with your fresh order ${o.orderNumber} (${formatNpr(o.grandTotalNpr)}).`,
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#25D366] text-white text-xs font-semibold hover:bg-[#1FB857]"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                      </a>
                    </div>
                    {o.altPhone && (
                      <p className="text-xs text-[#6B584B]">Alt: {o.altPhone}</p>
                    )}
                    <p className="text-xs text-[#4A3B31] flex items-start gap-1.5 pt-1">
                      <MapPin className="w-4 h-4 text-[#2D5A3D] shrink-0 mt-0.5" />
                      <span>
                        {o.deliveryAddress}, {o.areaTole} ({o.zoneName})
                        {o.landmark ? ` · Landmark: ${o.landmark}` : ''}
                      </span>
                    </p>
                    {o.deliveryInstructions && (
                      <p className="text-xs text-[#8B5A2B]">Note: {o.deliveryInstructions}</p>
                    )}
                    {o.mapLink && (
                      <a
                        href={o.mapLink}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#2D5A3D] hover:underline"
                      >
                        Open Customer Map Pin <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>

                  <div className="bg-[#FAF8F4] rounded-lg p-3.5 border border-[#EFE8DC]">
                    <p className="text-xs font-semibold text-[#6B584B] mb-2">Order Items</p>
                    <ul className="space-y-1.5 text-xs text-[#231710]">
                      {o.items.map((item, idx) => (
                        <li key={idx}>
                          <strong>{item.quantity}×</strong> {item.historicalProductName} ({item.historicalVariantLabel})
                          {item.customizationsSummary ? ` — ${item.customizationsSummary}` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {!done && (
                  <div className="pt-3 border-t border-[#F0E9DC] flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      value={notesByOrder[o.id] || ''}
                      onChange={(e) => setNotesByOrder((p) => ({ ...p, [o.id]: e.target.value }))}
                      placeholder="Optional delivery note..."
                      className="flex-1 min-w-[200px] px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                    />
                    {o.status === 'READY_FOR_PICKUP' || o.status === 'FAILED_DELIVERY' ? (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(o.id, 'OUT_FOR_DELIVERY')}
                        className="px-4 py-2 rounded-lg bg-[#3B2314] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Truck className="w-3.5 h-3.5" />
                        Mark Out for Delivery
                      </button>
                    ) : null}
                    {o.status === 'OUT_FOR_DELIVERY' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleUpdateStatus(o.id, 'DELIVERED')}
                          className="px-4 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Confirm Delivered
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateStatus(o.id, 'FAILED_DELIVERY')}
                          className="px-4 py-2 rounded-lg border border-[#E6BDB7] text-[#9E3A2F] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Failed Delivery
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
