import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  MessageCircle,
  Phone,
  Printer,
  RefreshCw,
  Search,
  Share2,
  Truck,
  XCircle,
} from 'lucide-react';
import type { AuthUser, Language, OrderRecord, PaymentGatewayInfo } from '../types';
import { canCustomerCancelOrder, formatNpr, ORDER_WORKFLOW_STEPS } from '../utils/pricing';
import { ORDER_STATUS_LABELS, t } from '../utils/i18n';
import type { RecentOrderSummary } from '../utils/recentOrders';
import { apiRequest } from '../lib/api';
import {
  requestNotificationPermission,
  showBrowserNotification,
  useLiveEvents,
} from '../hooks/useLiveEvents';
import { ThermalReceiptModal } from './ThermalReceiptModal';

interface OrderTrackViewProps {
  initialOrder: OrderRecord | null;
  initialPaymentAction: Record<string, unknown> | null;
  paymentGateways?: PaymentGatewayInfo;
  settings?: Record<string, string>;
  recentOrders?: RecentOrderSummary[];
  quickLookupTarget?: RecentOrderSummary | null;
  user?: AuthUser | null;
  lang: Language;
  onOrderSynced?: (order: OrderRecord) => void;
  onOrderCancelled?: () => void;
}

export function OrderTrackView({
  initialOrder,
  initialPaymentAction,
  paymentGateways,
  settings,
  recentOrders = [],
  quickLookupTarget,
  user,
  lang,
  onOrderSynced,
  onOrderCancelled,
}: OrderTrackViewProps) {
  const [orderNumberInput, setOrderNumberInput] = useState(
    () =>
      initialOrder?.orderNumber ||
      (typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('track')?.toUpperCase() || ''
        : ''),
  );
  const [phoneInput, setPhoneInput] = useState(initialOrder?.customerPhone || '');
  const [order, setOrder] = useState<OrderRecord | null>(initialOrder);
  const [paymentAction] = useState<Record<string, unknown> | null>(initialPaymentAction);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [refInput, setRefInput] = useState(initialOrder?.payment?.gatewayTransactionId || '');
  const [savingRef, setSavingRef] = useState(false);

  // Browser notification opt-in
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );

  // Customer self-cancel UI
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelFeedback, setCancelFeedback] = useState<string | null>(null);

  // 80mm thermal bill modal & share state
  const [showThermalBill, setShowThermalBill] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const autoTrackTriedRef = useRef<string | null>(null);
  const callbackVerifiedRef = useRef(false);

  useEffect(() => {
    if (initialOrder) {
      setOrder(initialOrder);
      setOrderNumberInput(initialOrder.orderNumber);
      setPhoneInput(initialOrder.customerPhone);
    }
  }, [initialOrder]);

  const fetchOrder = useCallback(
    async (num: string, phone: string, silent = false) => {
      if (!num.trim()) return;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await apiRequest<{ order: OrderRecord }>(
          `/api/orders/track?orderNumber=${encodeURIComponent(num.trim())}&phone=${encodeURIComponent(phone.trim())}`,
        );
        setOrder(res.order);
        onOrderSynced?.(res.order);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Unable to locate order.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [onOrderSynced],
  );

  // Auto-load ?track=SC-... when signed in or matched in this browser's recentOrders, and auto-verify eSewa/Khalti callbacks
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const trackParam = params.get('track')?.trim().toUpperCase();
    if (!trackParam) return;

    const localMatch = recentOrders.find((r) => r.orderNumber === trackParam);
    const autoPhone = localMatch?.customerPhone || '';
    const canAutoLoad = Boolean(user || autoPhone);
    const attemptKey = `${trackParam}:${user?.id ?? 'guest'}:${autoPhone}`;

    if (canAutoLoad && autoTrackTriedRef.current !== attemptKey) {
      autoTrackTriedRef.current = attemptKey;
      setOrderNumberInput(trackParam);
      if (autoPhone) setPhoneInput(autoPhone);
      void fetchOrder(trackParam, autoPhone);
    }

    const isEsewaCallback = params.get('esewa') === 'callback';
    const isKhaltiCallback = params.get('khalti') === 'callback';
    const isEsewaFailed = params.get('esewa') === 'failed';
    const pidx = params.get('pidx') || undefined;

    if (!callbackVerifiedRef.current && isEsewaFailed) {
      callbackVerifiedRef.current = true;
      setVerifyMsg('eSewa payment was cancelled or failed. You can retry payment or submit a reference ID below.');
    } else if (!callbackVerifiedRef.current && (isEsewaCallback || isKhaltiCallback)) {
      callbackVerifiedRef.current = true;
      apiRequest<{ verified: boolean; status: string; error?: string }>(
        `/api/orders/${encodeURIComponent(trackParam)}/verify-payment`,
        { method: 'POST', body: JSON.stringify(pidx ? { pidx } : {}) },
      )
        .then((res) => {
          if (res.verified) {
            setVerifyMsg('Payment verified successfully with payment gateway!');
            if (canAutoLoad) void fetchOrder(trackParam, autoPhone, true);
          } else {
            setVerifyMsg(res.error || `Payment status: ${res.status}`);
          }
        })
        .catch((err) => {
          setVerifyMsg(err instanceof Error ? err.message : 'Unable to verify gateway callback.');
        });
    }
  }, [user, recentOrders, fetchOrder]);

  // Real-time SSE live tracking for active orders (zero polling!)
  const isActiveOrder = Boolean(
    order && !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(order.status),
  );
  useLiveEvents({
    channel: 'order',
    orderNumber: order?.orderNumber,
    phone: phoneInput || order?.customerPhone,
    enabled: isActiveOrder,
    onEvent: (msg) => {
      if (!order) return;
      if (msg.event === 'order:updated') {
        const nextStatus = typeof msg.data.status === 'string' ? msg.data.status : '';
        fetchOrder(order.orderNumber, phoneInput || order.customerPhone, true);
        if (nextStatus) {
          const label = ORDER_STATUS_LABELS[nextStatus]?.[lang] || nextStatus.replace(/_/g, ' ');
          showBrowserNotification(
            `Siya Chiya · ${order.orderNumber}`,
            `Order status updated: ${label}`,
          );
        }
      }
    },
  });

  useEffect(() => {
    if (quickLookupTarget) {
      setOrderNumberInput(quickLookupTarget.orderNumber);
      setPhoneInput(quickLookupTarget.customerPhone);
      fetchOrder(quickLookupTarget.orderNumber, quickLookupTarget.customerPhone);
    }
  }, [quickLookupTarget, fetchOrder]);

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault();
    fetchOrder(orderNumberInput, phoneInput);
  };

  const handleShareOrder = async () => {
    if (!order) return;
    const trackUrl = `${window.location.origin}/?track=${encodeURIComponent(order.orderNumber)}`;
    const text = `Track Siya Chiya Birgunj order ${order.orderNumber} (${ORDER_STATUS_LABELS[order.status]?.[lang] || order.status}): ${trackUrl}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: `Siya Chiya Order ${order.orderNumber}`, text, url: trackUrl });
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(trackUrl);
        setShareFeedback('Tracking link copied!');
        setTimeout(() => setShareFeedback(null), 2500);
      }
    } catch {
      // User dismissed share sheet
    }
  };

  const handleEnableAlerts = async () => {
    const result = await requestNotificationPermission();
    setNotifPerm(result);
  };

  const handleCancelOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setCancelling(true);
    setCancelFeedback(null);
    try {
      await apiRequest(`/api/orders/${encodeURIComponent(order.orderNumber)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({
          phone: phoneInput || order.customerPhone,
          reason: cancelReason.trim() || 'Cancelled by customer before preparation',
        }),
      });
      setCancelOpen(false);
      setCancelReason('');
      setCancelFeedback('Your order has been cancelled and any redeemed loyalty points were restored.');
      await fetchOrder(order.orderNumber, phoneInput || order.customerPhone, true);
      onOrderCancelled?.();
    } catch (err) {
      setCancelFeedback(err instanceof Error ? err.message : 'Unable to cancel order.');
    } finally {
      setCancelling(false);
    }
  };

  const handleVerifyPayment = async () => {
    if (!order) return;
    setVerifyMsg(null);
    try {
      const res = await apiRequest<{ verified: boolean; status: string; error?: string }>(
        `/api/orders/${encodeURIComponent(order.orderNumber)}/verify-payment`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      if (res.verified) {
        setVerifyMsg('Payment verified successfully with payment gateway.');
        fetchOrder(order.orderNumber, order.customerPhone, true);
      } else {
        setVerifyMsg(res.error || `Current payment status: ${res.status}`);
      }
    } catch (err) {
      setVerifyMsg(err instanceof Error ? err.message : 'Verification check failed.');
    }
  };

  const handleSubmitPaymentRef = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || !refInput.trim()) return;
    setSavingRef(true);
    setVerifyMsg(null);
    try {
      await apiRequest(`/api/orders/${encodeURIComponent(order.orderNumber)}/payment-proof`, {
        method: 'POST',
        body: JSON.stringify({
          referenceId: refInput.trim(),
          phone: phoneInput || order.customerPhone,
        }),
      });
      setVerifyMsg('Payment reference submitted! Siya Chiya will verify and mark your order Paid shortly.');
      await fetchOrder(order.orderNumber, order.customerPhone, true);
    } catch (err) {
      setVerifyMsg(err instanceof Error ? err.message : 'Unable to save payment reference.');
    } finally {
      setSavingRef(false);
    }
  };

  const whatsappNum = (settings?.['whatsapp_number'] || '9779801151000').replace(/\D/g, '');
  const activeStepIndex = order ? ORDER_WORKFLOW_STEPS.indexOf(order.status) : -1;
  const isTerminalFailure =
    order && ['CANCELLED', 'REJECTED', 'FAILED_DELIVERY'].includes(order.status);
  const canSelfCancel = order ? canCustomerCancelOrder(order.status) : false;
  const couponOnlyDiscount = order
    ? Math.max(0, order.discountNpr - (order.bulkDiscountNpr ?? 0) - (order.loyaltyDiscountNpr ?? 0))
    : 0;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="no-print flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#6B584B]">{t('trackSub', lang)}</p>
          <h1 className="text-3xl font-semibold text-[#231710] mt-1">{t('trackHeading', lang)}</h1>
        </div>
        {notifPerm !== 'unsupported' && (
          <button
            type="button"
            onClick={handleEnableAlerts}
            disabled={notifPerm === 'granted'}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border ${
              notifPerm === 'granted'
                ? 'border-[#CBE0D1] bg-[#F4FAF6] text-[#2D5A3D]'
                : 'border-[#D8CCB8] bg-white text-[#231710] hover:bg-[#FAF8F4]'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            {notifPerm === 'granted' ? t('alertsEnabled', lang) : t('enableLiveAlerts', lang)}
          </button>
        )}
      </div>

      {/* Order Lookup Form */}
      <form
        onSubmit={handleLookup}
        className="no-print bg-white rounded-xl border border-[#E6DEC8] p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
      >
        <div className="sm:col-span-5">
          <label htmlFor="track-order-id" className="block text-xs font-medium text-[#4A3B31] mb-1">
            Order ID
          </label>
          <input
            id="track-order-id"
            type="text"
            required
            value={orderNumberInput}
            onChange={(e) => setOrderNumberInput(e.target.value.toUpperCase())}
            placeholder="e.g. SC-20261230-001"
            className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
        </div>
        <div className="sm:col-span-4">
          <label htmlFor="track-phone" className="block text-xs font-medium text-[#4A3B31] mb-1">
            Mobile Number (or last 4 digits)
          </label>
          <input
            id="track-phone"
            type="tel"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            placeholder="98XXXXXXXX"
            className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
        </div>
        <div className="sm:col-span-3">
          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <Search className="w-4 h-4" />
            {loading ? 'Searching...' : t('trackButton', lang)}
          </button>
        </div>
      </form>

      {recentOrders.length > 0 && (
        <div className="no-print bg-white rounded-xl border border-[#E6DEC8] p-4 space-y-2.5">
          <p className="text-xs font-semibold text-[#4A3B31]">{t('recentOrdersHeading', lang)}</p>
          <div className="divide-y divide-[#F0E9DC]">
            {recentOrders.map((rec) => (
              <button
                key={rec.orderNumber}
                type="button"
                onClick={() => {
                  setOrderNumberInput(rec.orderNumber);
                  setPhoneInput(rec.customerPhone);
                  fetchOrder(rec.orderNumber, rec.customerPhone);
                }}
                className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#FAF8F4] px-2 rounded-lg transition-colors"
              >
                <div>
                  <span className="font-mono text-xs font-semibold text-[#231710]">{rec.orderNumber}</span>
                  <span className="text-xs text-[#6B584B] ml-2">
                    {new Date(rec.placedAt).toLocaleDateString()}
                  </span>
                </div>
                <span className="font-mono tabular-nums text-xs font-semibold text-[#2D5A3D]">
                  {formatNpr(rec.grandTotalNpr)}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-[#FDF2F0] border border-[#E6BDB7] text-sm text-[#9E3A2F]">
          {error}
        </div>
      )}

      {order && (
        <div className="bg-white rounded-xl border border-[#E6DEC8] overflow-hidden">
          {/* Header Banner */}
          <div className="p-6 bg-[#3B2314] text-[#FAF8F4] flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[#C89B6E]">Siya Chiya Birgunj · Order Receipt</p>
              <h2 className="font-mono text-2xl font-semibold mt-0.5">{order.orderNumber}</h2>
              <p className="text-xs text-[#E2D8C7] mt-1">
                Placed {new Date(order.createdAt).toLocaleString()} · Est. {order.estimatedDeliveryMinutes} mins
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 no-print">
              <button
                type="button"
                onClick={handleShareOrder}
                className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5" />
                {shareFeedback || t('shareOrder', lang)}
              </button>
              <button
                type="button"
                onClick={() => fetchOrder(order.orderNumber, phoneInput || order.customerPhone)}
                className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => setShowThermalBill(true)}
                className="px-3.5 py-2 rounded-lg bg-white text-[#231710] hover:bg-[#F2EDE4] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                {t('printReceipt', lang)}
              </button>
            </div>
          </div>

          {/* Scheduled Slot Banner */}
          {order.isScheduled && order.scheduledFor && (
            <div className="px-6 py-3 bg-[#F4FAF6] border-b border-[#CBE0D1] text-xs text-[#2D5A3D] flex items-center gap-2">
              <CalendarClock className="w-4 h-4 shrink-0" />
              <span>
                <strong>{t('scheduledSlot', lang)}:</strong> {order.scheduledFor}
              </span>
            </div>
          )}

          {/* 6-Step Progress Timeline */}
          <div className="p-6 border-b border-[#E6DEC8] space-y-4">
            {isTerminalFailure ? (
              <div className="p-4 rounded-lg bg-[#FDF2F0] border border-[#E6BDB7] text-[#9E3A2F]">
                <p className="font-semibold text-sm">
                  Status: {ORDER_STATUS_LABELS[order.status]?.[lang] || order.status}
                </p>
                {order.cancelledReason && (
                  <p className="text-xs mt-1">Reason: {order.cancelledReason}</p>
                )}
                <p className="text-xs mt-1">
                  Please contact Siya Chiya Birgunj if you need assistance or a re-delivery.
                </p>
              </div>
            ) : (
              <ol className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                {ORDER_WORKFLOW_STEPS.map((step, idx) => {
                  const completed = activeStepIndex >= idx;
                  const current = activeStepIndex === idx;
                  return (
                    <li
                      key={step}
                      className={`p-3 rounded-lg border text-center ${
                        current
                          ? 'border-[#2D5A3D] bg-[#2D5A3D]/8'
                          : completed
                            ? 'border-[#D5E3D9] bg-[#F6FAF7]'
                            : 'border-[#EFE8DC] bg-[#FAF8F4] opacity-65'
                      }`}
                    >
                      <div className="flex justify-center mb-1.5">
                        {completed ? (
                          <CheckCircle2 className="w-5 h-5 text-[#2D5A3D]" />
                        ) : (
                          <Clock className="w-5 h-5 text-[#A89684]" />
                        )}
                      </div>
                      <p className="text-xs font-semibold text-[#231710] leading-tight">
                        {ORDER_STATUS_LABELS[step]?.[lang] || step}
                      </p>
                    </li>
                  );
                })}
              </ol>
            )}

            {/* Customer Self-Cancel Window */}
            {!isTerminalFailure && order.status !== 'DELIVERED' && (
              <div className="pt-2 no-print">
                {canSelfCancel ? (
                  <div className="rounded-lg bg-[#FAF8F4] border border-[#E6DEC8] p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-[#5C4B3E]">{t('cancelWindowHint', lang)}</p>
                      {!cancelOpen && (
                        <button
                          type="button"
                          onClick={() => setCancelOpen(true)}
                          className="px-3 py-1.5 rounded-lg border border-[#E6BDB7] text-[#9E3A2F] hover:bg-[#FDF2F0] text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          {t('cancelOrder', lang)}
                        </button>
                      )}
                    </div>
                    {cancelOpen && (
                      <form onSubmit={handleCancelOrder} className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          placeholder="Optional reason (e.g. changed plan, wrong address)"
                          className="flex-1 px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-white"
                        />
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            disabled={cancelling}
                            className="px-3.5 py-2 rounded-lg bg-[#9E3A2F] text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
                          >
                            {cancelling ? 'Cancelling...' : 'Confirm Cancel'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setCancelOpen(false)}
                            className="px-3 py-2 rounded-lg border border-[#D8CCB8] text-xs text-[#5C4B3E]"
                          >
                            Keep Order
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B584B]">
                    <span>{t('cancelBlockedHint', lang)}</span>
                    <a
                      href={`https://wa.me/${whatsappNum}?text=${encodeURIComponent(
                        `Namaste Siya Chiya! Regarding my order ${order.orderNumber} (${order.status.replace(/_/g, ' ')}): `,
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#2D5A3D] hover:underline"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp Shop
                    </a>
                  </div>
                )}
              </div>
            )}

            {cancelFeedback && (
              <p className="text-xs font-medium text-[#2D5A3D] no-print">{cancelFeedback}</p>
            )}
          </div>

          {/* Payment Instructions & Reference Submission */}
          {order.paymentMethod !== 'COD' && order.paymentStatus !== 'PAID' && !isTerminalFailure && (
            <div className="p-5 bg-[#FBF6EC] border-b border-[#E6DEC8] space-y-4 no-print">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex flex-col sm:flex-row gap-4 items-start">
                  {paymentGateways?.fonepay.qrImageUrl &&
                    ['FONEPAY_QR', 'ESEWA', 'KHALTI'].includes(order.paymentMethod) && (
                      <img
                        src={paymentGateways.fonepay.qrImageUrl}
                        alt="Siya Chiya Payment QR Code"
                        className="w-32 h-32 object-contain rounded-lg border border-[#E6DEC8] bg-white p-1.5 shrink-0"
                      />
                    )}
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#231710]">
                      Complete {order.paymentMethod.replace(/_/g, ' ')} Payment · {formatNpr(order.grandTotalNpr)}
                    </p>
                    <p className="text-xs text-[#6B584B]">
                      Status: <strong className="text-[#8B5A2B]">{order.paymentStatus.replace(/_/g, ' ')}</strong>
                      {order.payment?.gatewayTransactionId && (
                        <>
                          {' '}· Submitted Ref:{' '}
                          <span className="font-mono font-semibold text-[#231710]">
                            {order.payment.gatewayTransactionId}
                          </span>
                        </>
                      )}
                    </p>
                    {order.paymentMethod === 'ESEWA' && paymentGateways?.esewa.directId && (
                      <p className="text-xs text-[#4A3B31]">
                        eSewa ID: <strong className="font-mono">{paymentGateways.esewa.directId}</strong> ({paymentGateways.esewa.accountName})
                      </p>
                    )}
                    {order.paymentMethod === 'KHALTI' && paymentGateways?.khalti.directId && (
                      <p className="text-xs text-[#4A3B31]">
                        Khalti ID: <strong className="font-mono">{paymentGateways.khalti.directId}</strong> ({paymentGateways.khalti.accountName})
                      </p>
                    )}
                    {order.paymentMethod === 'BANK_TRANSFER' && paymentGateways?.bankTransfer.details && (
                      <p className="text-xs text-[#4A3B31] whitespace-pre-line">
                        {paymentGateways.bankTransfer.details}
                      </p>
                    )}
                    {paymentAction && typeof paymentAction.message === 'string' && (
                      <p className="text-xs text-[#6B584B]">{paymentAction.message}</p>
                    )}
                  </div>
                </div>

                {((order.paymentMethod === 'ESEWA' && paymentGateways?.esewa.configured) ||
                  (order.paymentMethod === 'KHALTI' && paymentGateways?.khalti.configured)) && (
                  <button
                    type="button"
                    onClick={handleVerifyPayment}
                    className="px-4 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold hover:bg-[#234730]"
                  >
                    Verify Payment Status
                  </button>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
                <form onSubmit={handleSubmitPaymentRef} className="flex-1 flex gap-2">
                  <input
                    type="text"
                    value={refInput}
                    onChange={(e) => setRefInput(e.target.value)}
                    placeholder="Enter eSewa / Khalti / Fonepay / Bank Transaction ID"
                    aria-label="Payment Transaction Reference ID"
                    className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-white"
                  />
                  <button
                    type="submit"
                    disabled={savingRef || !refInput.trim()}
                    className="px-4 py-2 rounded-lg bg-[#3B2314] hover:bg-[#231710] text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap"
                  >
                    {savingRef ? 'Saving...' : 'Submit Ref ID'}
                  </button>
                </form>
                <a
                  href={`https://wa.me/${whatsappNum}?text=${encodeURIComponent(
                    `Namaste Siya Chiya! I paid ${formatNpr(order.grandTotalNpr)} via ${order.paymentMethod.replace(/_/g, ' ')} for Order ${order.orderNumber}.${refInput.trim() ? ` Ref: ${refInput.trim()}` : ''}`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded-lg bg-[#25D366] hover:bg-[#1FB857] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Send Proof on WhatsApp
                </a>
              </div>

              {paymentAction &&
                paymentAction.method === 'ESEWA' &&
                paymentAction.ready === true &&
                typeof paymentAction.actionUrl === 'string' &&
                typeof paymentAction.fields === 'object' &&
                paymentAction.fields !== null && (
                  <form method="POST" action={paymentAction.actionUrl}>
                    {Object.entries(paymentAction.fields as Record<string, string>).map(([k, v]) => (
                      <input key={k} type="hidden" name={k} value={v} />
                    ))}
                    <button
                      type="submit"
                      className="px-5 py-2.5 rounded-lg bg-[#60BB46] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      Pay {formatNpr(order.grandTotalNpr)} with eSewa
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </form>
                )}

              {paymentAction &&
                paymentAction.method === 'KHALTI' &&
                paymentAction.ready === true &&
                typeof paymentAction.paymentUrl === 'string' && (
                  <a
                    href={paymentAction.paymentUrl}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#5C2D91] text-white text-xs font-semibold"
                  >
                    Pay {formatNpr(order.grandTotalNpr)} with Khalti
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}

              {verifyMsg && <p className="text-xs font-medium text-[#2D5A3D]">{verifyMsg}</p>}
            </div>
          )}

          {/* Delivery Details & Assigned Rider */}
          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 border-b border-[#E6DEC8]">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#6B584B]">Delivery Destination</p>
              <p className="text-sm font-semibold text-[#231710]">{order.customerName}</p>
              <p className="text-sm text-[#4A3B31] flex items-start gap-1.5">
                <MapPin className="w-4 h-4 text-[#2D5A3D] mt-0.5 shrink-0" />
                <span>
                  {order.deliveryAddress}, {order.areaTole} ({order.zoneName}, Birgunj)
                  {order.landmark ? ` · Landmark: ${order.landmark}` : ''}
                </span>
              </p>
              <p className="text-sm text-[#4A3B31] flex items-center gap-1.5">
                <Phone className="w-4 h-4 text-[#2D5A3D] shrink-0" />
                {order.customerPhone}
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#6B584B]">Delivery Partner & Payment</p>
              {order.deliveryAssignment ? (
                <div className="p-3.5 rounded-lg bg-[#FAF8F4] border border-[#E6DEC8] space-y-1">
                  <p className="text-sm font-semibold text-[#231710] flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-[#2D5A3D]" />
                    {order.deliveryAssignment.riderName}
                  </p>
                  <p className="text-xs text-[#6B584B]">
                    {order.deliveryAssignment.vehicleType}
                    {order.deliveryAssignment.vehicleNumber ? ` · ${order.deliveryAssignment.vehicleNumber}` : ''}
                  </p>
                  <a
                    href={`tel:${order.deliveryAssignment.riderPhone}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#2D5A3D] hover:underline"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    Call Rider: {order.deliveryAssignment.riderPhone}
                  </a>
                </div>
              ) : (
                <p className="text-sm text-[#6B584B]">
                  A Birgunj delivery rider will be assigned as soon as your tea is ready.
                </p>
              )}

              <p className="text-xs text-[#6B584B] pt-1">
                Payment: <strong className="text-[#231710]">{order.paymentMethod.replace(/_/g, ' ')}</strong> ·{' '}
                <strong className="text-[#2D5A3D]">{order.paymentStatus.replace(/_/g, ' ')}</strong>
              </p>
            </div>
          </div>

          {/* Itemized Receipt */}
          <div className="p-6">
            <h3 className="font-sans text-sm font-semibold text-[#231710] mb-3">Ordered Items</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#EFE8DC] text-left text-xs text-[#6B584B]">
                  <th className="py-2 font-medium">Item</th>
                  <th className="py-2 font-medium text-right">Qty</th>
                  <th className="py-2 font-medium text-right">Unit</th>
                  <th className="py-2 font-medium text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4EFE6]">
                {order.items.map((item, i) => (
                  <tr key={i}>
                    <td className="py-3 pr-4">
                      <p className="font-medium text-[#231710]">{item.historicalProductName}</p>
                      <p className="text-xs text-[#6B584B]">
                        {item.historicalVariantLabel}
                        {item.customizationsSummary ? ` · ${item.customizationsSummary}` : ''}
                      </p>
                    </td>
                    <td className="py-3 text-right font-mono tabular-nums">{item.quantity}</td>
                    <td className="py-3 text-right font-mono tabular-nums text-[#6B584B]">
                      {formatNpr(item.historicalUnitPriceNpr)}
                    </td>
                    <td className="py-3 text-right font-mono tabular-nums font-medium text-[#231710]">
                      {formatNpr(item.lineTotalNpr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-4 pt-4 border-t border-[#E6DEC8] max-w-xs ml-auto space-y-1.5 text-sm">
              <div className="flex justify-between text-[#6B584B]">
                <span>{t('subtotal', lang)}</span>
                <span className="font-mono tabular-nums">{formatNpr(order.subtotalNpr)}</span>
              </div>
              {(order.bulkDiscountNpr ?? 0) > 0 && (
                <div className="flex justify-between text-[#2D5A3D]">
                  <span>{t('bulkDiscount', lang)}</span>
                  <span className="font-mono tabular-nums">−{formatNpr(order.bulkDiscountNpr ?? 0)}</span>
                </div>
              )}
              {couponOnlyDiscount > 0 && (
                <div className="flex justify-between text-[#2D5A3D]">
                  <span>
                    {t('couponDiscount', lang)}
                    {order.couponCode ? ` (${order.couponCode})` : ''}
                  </span>
                  <span className="font-mono tabular-nums">−{formatNpr(couponOnlyDiscount)}</span>
                </div>
              )}
              {(order.loyaltyDiscountNpr ?? 0) > 0 && (
                <div className="flex justify-between text-[#2D5A3D]">
                  <span>
                    {t('loyaltyDiscount', lang)} ({order.loyaltyPointsRedeemed} pts)
                  </span>
                  <span className="font-mono tabular-nums">−{formatNpr(order.loyaltyDiscountNpr ?? 0)}</span>
                </div>
              )}
              {order.deliveryChargeNpr > 0 && (
                <div className="flex justify-between text-[#6B584B]">
                  <span>{t('deliveryCharge', lang)}</span>
                  <span className="font-mono tabular-nums">
                    {formatNpr(order.deliveryChargeNpr)}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-[#E6DEC8] font-semibold text-base text-[#231710]">
                <span>{t('grandTotal', lang)}</span>
                <span className="font-mono tabular-nums">{formatNpr(order.grandTotalNpr)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {showThermalBill && order && (
        <ThermalReceiptModal
          order={order}
          initialMode="bill"
          allowKot={false}
          shopAddress={settings?.['shop_address']}
          shopPhone={settings?.['contact_phone']}
          lang={lang}
          onClose={() => setShowThermalBill(false)}
        />
      )}
    </div>
  );
}
