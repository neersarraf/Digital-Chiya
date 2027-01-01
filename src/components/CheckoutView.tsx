import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Gift,
  LocateFixed,
  MapPin,
  Wallet,
} from 'lucide-react';
import type {
  AppliedCoupon,
  AuthUser,
  CartItem,
  DeliveryZone,
  Language,
  OrderRecord,
  PaymentGatewayInfo,
  Product,
  SavedAddress,
} from '../types';
import {
  calculateOrderTotals,
  formatNpr,
  getAvailableDeliverySlots,
  isSafeHttpOrAssetUrl,
  isValidNepalMobile,
  type PaymentMethod,
} from '../utils/pricing';
import { t } from '../utils/i18n';
import { formatGoogleMapsPinUrl } from '../utils/recentOrders';
import { apiRequest } from '../lib/api';

interface CheckoutViewProps {
  items: CartItem[];
  products: Product[];
  zones: DeliveryZone[];
  selectedZoneId: number | null;
  onSelectZone: (zoneId: number) => void;
  appliedCoupon: AppliedCoupon | null;
  paymentGateways: PaymentGatewayInfo;
  settings: Record<string, string>;
  loyaltyPoints: number;
  user: AuthUser | null;
  savedAddresses: SavedAddress[];
  lang: Language;
  onBackToMenu: () => void;
  onOrderSuccess: (order: OrderRecord, paymentAction: Record<string, unknown>) => void;
}

const PAYMENT_OPTIONS: Array<{
  id: PaymentMethod;
  label: string;
  subtitle: string;
}> = [
  { id: 'COD', label: 'Cash on Delivery (COD)', subtitle: 'Pay in NPR cash at your doorstep in Birgunj' },
  { id: 'FONEPAY_QR', label: 'Scan & Pay (Fonepay / Mobile Banking QR)', subtitle: 'Scan Siya Chiya QR via any Nepal bank or wallet app' },
  { id: 'ESEWA', label: 'eSewa Wallet', subtitle: 'Send via eSewa ID or scan QR — verified by our team' },
  { id: 'KHALTI', label: 'Khalti Wallet', subtitle: 'Send via Khalti ID or scan QR — verified by our team' },
  { id: 'BANK_TRANSFER', label: 'Bank Transfer (Nepal)', subtitle: 'Direct bank transfer with your Order ID in remarks' },
];

export function CheckoutView({
  items,
  products,
  zones,
  selectedZoneId,
  onSelectZone,
  appliedCoupon,
  paymentGateways,
  settings,
  loyaltyPoints,
  user,
  savedAddresses,
  lang,
  onBackToMenu,
  onOrderSuccess,
}: CheckoutViewProps) {
  const defaultZone = zones.find((z) => z.id === selectedZoneId) || zones[0] || null;
  const defaultSaved = savedAddresses.find((a) => a.isDefault) || savedAddresses[0] || null;
  const deliverySlots = useMemo(() => getAvailableDeliverySlots(), []);

  const [customerName, setCustomerName] = useState(user?.fullName || '');
  const [customerPhone, setCustomerPhone] = useState(user?.phone || '');
  const [altPhone, setAltPhone] = useState('');
  const [zoneId, setZoneId] = useState<number>(defaultSaved?.zoneId || defaultZone?.id || 0);
  const [deliveryAddress, setDeliveryAddress] = useState(defaultSaved?.fullAddress || '');
  const [areaTole, setAreaTole] = useState(defaultSaved?.areaTole || '');
  const [landmark, setLandmark] = useState(defaultSaved?.landmark || '');
  const [mapLink, setMapLink] = useState(defaultSaved?.mapLink || '');

  // Scheduled delivery state
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState(deliverySlots[0]?.value || '');

  // Loyalty points redemption state
  const [useLoyalty, setUseLoyalty] = useState(false);
  const [redeemPointsInput, setRedeemPointsInput] = useState(0);

  const enabledPaymentOptions = PAYMENT_OPTIONS.filter((opt) => {
    if (opt.id === 'COD') return paymentGateways.cod.enabled;
    if (opt.id === 'FONEPAY_QR') return paymentGateways.fonepay.enabled;
    if (opt.id === 'ESEWA') return paymentGateways.esewa.enabled;
    if (opt.id === 'KHALTI') return paymentGateways.khalti.enabled;
    if (opt.id === 'BANK_TRANSFER') return paymentGateways.bankTransfer.enabled;
    return true;
  });
  const effectivePaymentOptions =
    enabledPaymentOptions.length > 0 ? enabledPaymentOptions : [PAYMENT_OPTIONS[0]];

  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(effectivePaymentOptions[0].id);
  const [customerPaymentRef, setCustomerPaymentRef] = useState('');
  const [confirmedDetails, setConfirmedDetails] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enabledMethodKey = effectivePaymentOptions.map((o) => o.id).join(',');
  useEffect(() => {
    if (!effectivePaymentOptions.some((o) => o.id === paymentMethod)) {
      setPaymentMethod(effectivePaymentOptions[0].id);
    }
  }, [enabledMethodKey, paymentMethod]);

  const shopStatus = (settings['shop_status'] || 'OPEN').toUpperCase();
  const isShopClosed = shopStatus === 'CLOSED';
  const busyExtraMin = shopStatus === 'BUSY' ? Number(settings['busy_extra_minutes'] || '15') : 0;
  const bulkMinCups = Number(settings['bulk_discount_min_cups'] || '10');
  const bulkDiscountPct = Number(settings['bulk_discount_percent'] || '10');
  const loyaltyMaxPct = Number(settings['loyalty_redeem_max_percent'] || '25');

  const activeZone = zones.find((z) => z.id === zoneId) || zones[0] || null;

  const pricingItems = useMemo(
    () =>
      items.map((item) => {
        const prod = products.find((p) => p.id === item.productId);
        return {
          unitPriceNpr: item.unitPriceNpr,
          quantity: item.quantity,
          bulkMinQty: prod?.bulkMinQty,
          bulkDiscountPercent: prod?.bulkDiscountPercent,
        };
      }),
    [items, products],
  );

  const totals = useMemo(() => {
    if (!activeZone || items.length === 0) {
      return {
        subtotalNpr: 0,
        bulkDiscountNpr: 0,
        bulkAppliedPercent: 0,
        couponDiscountNpr: 0,
        loyaltyPointsRedeemed: 0,
        loyaltyDiscountNpr: 0,
        maxRedeemablePoints: 0,
        deliveryChargeNpr: 0,
        grandTotalNpr: 0,
      };
    }

    const couponInput = appliedCoupon
      ? {
          code: appliedCoupon.code,
          discountType: appliedCoupon.discountType ?? ('FIXED' as const),
          discountValue: appliedCoupon.discountValue ?? appliedCoupon.discountNpr,
          minOrderNpr: appliedCoupon.minOrderNpr ?? 0,
          maxDiscountNpr: appliedCoupon.maxDiscountNpr ?? null,
          firstOrderOnly: appliedCoupon.firstOrderOnly ?? false,
          expiresAt: null,
          usageLimit: null,
          usedCount: 0,
          isActive: true,
        }
      : null;

    return calculateOrderTotals({
      items: pricingItems,
      coupon: couponInput,
      zone: activeZone,
      bulkOptions: { minCups: bulkMinCups, discountPercent: bulkDiscountPct },
      loyaltyOptions: {
        availablePoints: user ? loyaltyPoints : 0,
        requestedPoints: user && useLoyalty ? redeemPointsInput : 0,
        maxPercent: loyaltyMaxPct,
        minPoints: 20,
      },
    });
  }, [
    activeZone,
    items.length,
    pricingItems,
    appliedCoupon,
    bulkMinCups,
    bulkDiscountPct,
    user,
    loyaltyPoints,
    useLoyalty,
    redeemPointsInput,
    loyaltyMaxPct,
  ]);

  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsFeedback, setGpsFeedback] = useState<string | null>(null);

  const handleUseCurrentGps = () => {
    setGpsFeedback(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsFeedback('GPS location is not supported on this device.');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const pinUrl = formatGoogleMapsPinUrl(pos.coords.latitude, pos.coords.longitude);
        if (pinUrl) {
          setMapLink(pinUrl);
          setGpsFeedback('Exact GPS pin attached for your Birgunj rider.');
        } else {
          setGpsFeedback('Unable to read valid GPS coordinates.');
        }
        setLocatingGps(false);
      },
      () => {
        setGpsFeedback('Location permission denied — you can still paste a Google Maps link or enter your landmark.');
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const applySavedAddress = (addr: SavedAddress) => {
    setZoneId(addr.zoneId);
    onSelectZone(addr.zoneId);
    setDeliveryAddress(addr.fullAddress);
    setAreaTole(addr.areaTole);
    setLandmark(addr.landmark);
    setMapLink(addr.mapLink);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isShopClosed) {
      setError(settings['shop_status_message'] || t('shopClosedDefault', lang));
      return;
    }
    if (items.length === 0) {
      setError('Your bag is empty. Add items before checking out.');
      return;
    }
    if (customerName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!isValidNepalMobile(customerPhone)) {
      setError('Enter a valid Nepal mobile number (e.g. 9845012345).');
      return;
    }
    if (altPhone.trim() && !isValidNepalMobile(altPhone)) {
      setError('Enter a valid Nepal alternative phone number or leave it blank.');
      return;
    }
    if (mapLink.trim() && !isSafeHttpOrAssetUrl(mapLink.trim())) {
      setError('Please enter a valid Google Maps link starting with https:// or leave it blank.');
      return;
    }
    if (!zoneId) {
      setError('Please select a Birgunj delivery zone.');
      return;
    }
    if (!deliveryAddress.trim() || !areaTole.trim()) {
      setError('Delivery address and Area / Tole are required.');
      return;
    }
    if (isScheduled && !scheduledFor) {
      setError('Please pick a scheduled delivery time slot.');
      return;
    }
    if (!confirmedDetails) {
      setError('Please review and confirm your delivery details and order total before placing the order.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await apiRequest<{
        order: OrderRecord;
        payment: Record<string, unknown>;
      }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          altPhone: altPhone.trim(),
          deliveryZoneId: zoneId,
          deliveryAddress: deliveryAddress.trim(),
          areaTole: areaTole.trim(),
          landmark: landmark.trim(),
          mapLink: mapLink.trim(),
          deliveryInstructions: deliveryInstructions.trim(),
          couponCode: appliedCoupon?.code || null,
          paymentMethod,
          customerPaymentRef: paymentMethod === 'COD' ? '' : customerPaymentRef.trim(),
          isScheduled,
          scheduledFor: isScheduled ? scheduledFor : null,
          redeemLoyaltyPoints: user && useLoyalty ? totals.loyaltyPointsRedeemed : 0,
          items: items.map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            quantity: i.quantity,
            customizationIds: i.customizationIds,
          })),
        }),
      });
      onOrderSuccess(response.order, response.payment);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setSubmitting(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center">
        <h1 className="text-3xl font-semibold text-[#231710]">{t('bagEmptyTitle', lang)}</h1>
        <p className="text-sm text-[#6B584B] mt-2">Add freshly brewed chiya or snacks from the menu first.</p>
        <button
          type="button"
          onClick={onBackToMenu}
          className="mt-6 px-6 py-3 rounded-lg bg-[#2D5A3D] text-white text-sm font-semibold"
        >
          {t('exploreMenu', lang)}
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <button
        type="button"
        onClick={onBackToMenu}
        className="inline-flex items-center gap-1.5 text-sm text-[#6B584B] hover:text-[#231710] mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        {t('backToMenu', lang)}
      </button>

      <div className="mb-6">
        <p className="text-xs text-[#6B584B]">
          {user ? `Signed in as ${user.fullName} · ${loyaltyPoints} Loyalty Points` : 'Guest Checkout · No account required'}
        </p>
        <h1 className="text-3xl font-semibold text-[#231710] mt-1">
          {t('checkoutTitle', lang)}
        </h1>
      </div>

      {isShopClosed && (
        <div role="alert" className="mb-6 p-4 rounded-xl bg-[#FDF2F0] border border-[#E6BDB7] text-[#7F2319] flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold">{t('shopClosedTitle', lang)}</p>
            <p className="text-xs mt-0.5">{settings['shop_status_message'] || t('shopClosedDefault', lang)}</p>
          </div>
        </div>
      )}

      {shopStatus === 'BUSY' && (
        <div role="status" className="mb-6 p-3.5 rounded-xl bg-[#FBF6EC] border border-[#E6D3B3] text-[#6D471D] text-xs">
          <strong>{t('shopBusyTitle', lang)}:</strong>{' '}
          {settings['shop_status_message'] || `Busy tea hour — estimated delivery includes +${busyExtraMin} mins.`}
        </div>
      )}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Delivery, Timing, Loyalty & Payment Form */}
        <div className="lg:col-span-7 space-y-6">
          {/* Saved Addresses Quick Fill */}
          {savedAddresses.length > 0 && (
            <div className="bg-white rounded-xl border border-[#E6DEC8] p-5">
              <p className="text-xs font-semibold text-[#231710] mb-3">Saved Birgunj Addresses</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {savedAddresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => applySavedAddress(addr)}
                    className="p-3 rounded-lg border border-[#E2D8C7] hover:border-[#2D5A3D] text-left bg-[#FAF8F4]"
                  >
                    <p className="text-xs font-semibold text-[#231710]">
                      {addr.label} · {addr.zoneName}
                    </p>
                    <p className="text-xs text-[#6B584B] mt-0.5 line-clamp-1">
                      {addr.areaTole}, {addr.fullAddress}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 1. Customer Contact & Delivery Location */}
          <section className="bg-white rounded-xl border border-[#E6DEC8] p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#F0E9DC] pb-3">
              <MapPin className="w-4 h-4 text-[#2D5A3D]" />
              <h2 className="font-sans text-base font-semibold text-[#231710]">
                {t('deliveryAddressHeading', lang)}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="checkout-name" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Full Name *
                </label>
                <input
                  id="checkout-name"
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Aarav Gupta"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>

              <div>
                <label htmlFor="checkout-phone" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Mobile Number (Nepal) *
                </label>
                <input
                  id="checkout-phone"
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="98XXXXXXXX"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>

              <div>
                <label htmlFor="checkout-alt-phone" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Alternative Contact (Optional)
                </label>
                <input
                  id="checkout-alt-phone"
                  type="tel"
                  value={altPhone}
                  onChange={(e) => setAltPhone(e.target.value)}
                  placeholder="Optional backup number"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>

              <div>
                <label htmlFor="checkout-zone" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Birgunj Delivery Zone *
                </label>
                <select
                  id="checkout-zone"
                  required
                  value={zoneId}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    setZoneId(id);
                    onSelectZone(id);
                  }}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                >
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="checkout-tole" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Area / Tole *
                </label>
                <input
                  id="checkout-tole"
                  type="text"
                  required
                  value={areaTole}
                  onChange={(e) => setAreaTole(e.target.value)}
                  placeholder="e.g. Adarsh Nagar Ward 10"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>

              <div>
                <label htmlFor="checkout-landmark" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Nearby Landmark
                </label>
                <input
                  id="checkout-landmark"
                  type="text"
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="e.g. Near Town Hall / Bank Gate"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="checkout-address" className="block text-xs font-medium text-[#4A3B31] mb-1">
                Full Street / House / Office Address *
              </label>
              <input
                id="checkout-address"
                type="text"
                required
                value={deliveryAddress}
                onChange={(e) => setDeliveryAddress(e.target.value)}
                placeholder="House no., building floor, shop or office name"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="checkout-map" className="block text-xs font-medium text-[#4A3B31]">
                    Google Maps Location Link (Optional)
                  </label>
                  <button
                    type="button"
                    onClick={handleUseCurrentGps}
                    disabled={locatingGps}
                    className="text-[11px] font-semibold text-[#2D5A3D] hover:underline inline-flex items-center gap-1 disabled:opacity-60"
                  >
                    <LocateFixed className="w-3.5 h-3.5" />
                    {locatingGps ? t('locatingGps', lang) : t('useMyGps', lang)}
                  </button>
                </div>
                <input
                  id="checkout-map"
                  type="url"
                  value={mapLink}
                  onChange={(e) => setMapLink(e.target.value)}
                  placeholder="https://maps.google.com/..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
                {gpsFeedback && (
                  <p className="text-[11px] text-[#5C4B3E] mt-1">{gpsFeedback}</p>
                )}
              </div>
              <div>
                <label htmlFor="checkout-notes" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Special Delivery Instructions
                </label>
                <input
                  id="checkout-notes"
                  type="text"
                  value={deliveryInstructions}
                  onChange={(e) => setDeliveryInstructions(e.target.value)}
                  placeholder="Call on arrival, send extra paper cups..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
            </div>
          </section>

          {/* 2. Delivery Timing (Now or Scheduled Time Slot) */}
          <section className="bg-white rounded-xl border border-[#E6DEC8] p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#F0E9DC] pb-3">
              <CalendarClock className="w-4 h-4 text-[#2D5A3D]" />
              <h2 className="font-sans text-base font-semibold text-[#231710]">
                {t('deliveryTimingHeading', lang)}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label
                className={`p-3.5 rounded-lg border cursor-pointer flex items-start gap-2.5 ${
                  !isScheduled
                    ? 'border-[#2D5A3D] bg-[#2D5A3D]/6'
                    : 'border-[#E2D8C7] bg-[#FAF8F4]'
                }`}
              >
                <input
                  type="radio"
                  name="deliveryTiming"
                  checked={!isScheduled}
                  onChange={() => setIsScheduled(false)}
                  className="mt-1 accent-[#2D5A3D]"
                />
                <div>
                  <p className="text-sm font-semibold text-[#231710]">{t('deliverNow', lang)}</p>
                  <p className="text-xs text-[#6B584B]">
                    Est. ~{(activeZone?.estimatedMinutes || 25) + busyExtraMin} mins to {activeZone?.name || 'Birgunj'}
                  </p>
                </div>
              </label>

              <label
                className={`p-3.5 rounded-lg border cursor-pointer flex items-start gap-2.5 ${
                  isScheduled
                    ? 'border-[#2D5A3D] bg-[#2D5A3D]/6'
                    : 'border-[#E2D8C7] bg-[#FAF8F4]'
                }`}
              >
                <input
                  type="radio"
                  name="deliveryTiming"
                  checked={isScheduled}
                  onChange={() => setIsScheduled(true)}
                  className="mt-1 accent-[#2D5A3D]"
                />
                <div>
                  <p className="text-sm font-semibold text-[#231710]">{t('scheduleLater', lang)}</p>
                  <p className="text-xs text-[#6B584B]">Pick a Birgunj delivery slot (Today / Tomorrow)</p>
                </div>
              </label>
            </div>

            {isScheduled && (
              <div>
                <label htmlFor="checkout-slot" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  {t('scheduledSlot', lang)} (Asia/Kathmandu)
                </label>
                <select
                  id="checkout-slot"
                  value={scheduledFor}
                  onChange={(e) => setScheduledFor(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                >
                  {deliverySlots.map((slot) => (
                    <option key={slot.value} value={slot.value}>
                      {lang === 'ne' ? slot.labelNe : slot.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </section>

          {/* Loyalty Points Redemption (Signed-in Customers) */}
          {user && (
            <section className="bg-white rounded-xl border border-[#E6DEC8] p-6 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-[#F0E9DC] pb-3">
                <div className="flex items-center gap-2">
                  <Gift className="w-4 h-4 text-[#2D5A3D]" />
                  <h2 className="font-sans text-base font-semibold text-[#231710]">
                    {t('redeemLoyaltyHeading', lang)}
                  </h2>
                </div>
                <span className="text-xs font-mono tabular-nums font-semibold text-[#2D5A3D]">
                  Balance: {loyaltyPoints} pts
                </span>
              </div>

              {loyaltyPoints < 20 || totals.maxRedeemablePoints < 20 ? (
                <p className="text-xs text-[#6B584B]">
                  Earn 1 point per Rs. 20 spent. Once you have at least 20 points (and up to {loyaltyMaxPct}% of your order subtotal), you can redeem 1 pt = Rs. 1 right here.
                </p>
              ) : (
                <div className="space-y-3">
                  <label className="flex items-center gap-2.5 text-sm text-[#231710] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useLoyalty}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setUseLoyalty(checked);
                        setRedeemPointsInput(checked ? totals.maxRedeemablePoints : 0);
                      }}
                      className="accent-[#2D5A3D]"
                    />
                    <span>
                      Redeem up to <strong className="font-mono">{totals.maxRedeemablePoints} pts</strong> (= {formatNpr(totals.maxRedeemablePoints)} off)
                    </span>
                  </label>

                  {useLoyalty && (
                    <div className="flex items-center gap-2.5">
                      <input
                        type="number"
                        min={20}
                        max={totals.maxRedeemablePoints}
                        value={redeemPointsInput}
                        onChange={(e) =>
                          setRedeemPointsInput(
                            Math.max(0, Math.min(totals.maxRedeemablePoints, Number(e.target.value) || 0)),
                          )
                        }
                        aria-label="Loyalty points to redeem"
                        className="w-32 px-3 py-2 text-sm font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                      />
                      <button
                        type="button"
                        onClick={() => setRedeemPointsInput(totals.maxRedeemablePoints)}
                        className="px-3 py-2 rounded-lg border border-[#D8CCB8] text-xs font-medium text-[#2D5A3D] hover:bg-[#FAF8F4]"
                      >
                        Use Max ({totals.maxRedeemablePoints})
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 3. Nepal Payment Method */}
          <section className="bg-white rounded-xl border border-[#E6DEC8] p-6 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#F0E9DC] pb-3">
              <Wallet className="w-4 h-4 text-[#2D5A3D]" />
              <h2 className="font-sans text-base font-semibold text-[#231710]">
                {t('paymentHeading', lang)}
              </h2>
            </div>

            <div className="space-y-2.5">
              {effectivePaymentOptions.map((opt) => {
                const selected = paymentMethod === opt.id;
                const qrUrl = paymentGateways.fonepay.qrImageUrl;
                const accountName = paymentGateways.fonepay.accountName || 'Siya Chiya Birgunj';

                return (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                      selected
                        ? 'border-[#2D5A3D] bg-[#2D5A3D]/6'
                        : 'border-[#E2D8C7] bg-[#FAF8F4] hover:border-[#B8A68E]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value={opt.id}
                      checked={selected}
                      onChange={() => setPaymentMethod(opt.id)}
                      className="mt-1 accent-[#2D5A3D]"
                    />
                    <div className="flex-1 space-y-2">
                      <div>
                        <p className="text-sm font-semibold text-[#231710]">{opt.label}</p>
                        <p className="text-xs text-[#6B584B]">{opt.subtitle}</p>
                      </div>

                      {selected && opt.id !== 'COD' && (
                        <div className="p-3 rounded-lg bg-white border border-[#E6DEC8] space-y-2.5">
                          <div className="flex flex-col sm:flex-row gap-3 items-start">
                            {qrUrl && (opt.id === 'FONEPAY_QR' || opt.id === 'ESEWA' || opt.id === 'KHALTI') && (
                              <img
                                src={qrUrl}
                                alt="Siya Chiya Payment QR Code"
                                className="w-28 h-28 object-contain rounded-lg border border-[#E6DEC8] bg-white p-1 shrink-0"
                              />
                            )}
                            <div className="text-xs text-[#4A3B31] space-y-1">
                              <p className="font-semibold text-[#231710]">
                                Pay {formatNpr(totals.grandTotalNpr)} to {accountName}
                              </p>
                              {opt.id === 'ESEWA' && (
                                <p>
                                  eSewa ID:{' '}
                                  <span className="font-mono font-semibold text-[#231710]">
                                    {paymentGateways.esewa.directId || 'Scan QR or confirm on WhatsApp after ordering'}
                                  </span>
                                </p>
                              )}
                              {opt.id === 'KHALTI' && (
                                <p>
                                  Khalti ID:{' '}
                                  <span className="font-mono font-semibold text-[#231710]">
                                    {paymentGateways.khalti.directId || 'Scan QR or confirm on WhatsApp after ordering'}
                                  </span>
                                </p>
                              )}
                              {opt.id === 'FONEPAY_QR' && (
                                <p>
                                  Merchant:{' '}
                                  <span className="font-semibold text-[#231710]">
                                    {paymentGateways.fonepay.merchantLabel}
                                  </span>
                                </p>
                              )}
                              {opt.id === 'BANK_TRANSFER' && (
                                <p className="whitespace-pre-line">{paymentGateways.bankTransfer.details}</p>
                              )}
                              <p className="text-[11px] text-[#6B584B]">
                                You can pay now and enter the Transaction ID below, or pay right after placing your order on the tracking page.
                              </p>
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="checkout-payment-ref"
                              className="block text-[11px] font-medium text-[#4A3B31] mb-1"
                            >
                              Transaction / Reference ID (Optional — or submit after placing order)
                            </label>
                            <input
                              id="checkout-payment-ref"
                              type="text"
                              value={customerPaymentRef}
                              onChange={(e) => setCustomerPaymentRef(e.target.value)}
                              placeholder="e.g. eSewa / Khalti / Bank Ref ID"
                              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right: Order Confirmation Summary */}
        <aside className="lg:col-span-5 bg-white rounded-xl border border-[#E6DEC8] p-6 space-y-5 lg:sticky lg:top-24">
          <div className="flex items-center justify-between border-b border-[#F0E9DC] pb-3">
            <h2 className="font-sans text-base font-semibold text-[#231710]">{t('orderSummary', lang)}</h2>
            <span className="text-xs text-[#6B584B] font-mono tabular-nums">
              {items.reduce((s, i) => s + i.quantity, 0)} item(s)
            </span>
          </div>

          <ul className="divide-y divide-[#F0E9DC] max-h-64 overflow-y-auto">
            {items.map((item) => (
              <li key={item.cartKey} className="py-3 flex justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-[#231710]">
                    {item.quantity} × {item.productName}
                  </p>
                  <p className="text-xs text-[#6B584B]">
                    {item.variantLabel}
                    {item.customizationsSummary ? ` · ${item.customizationsSummary}` : ''}
                  </p>
                </div>
                <span className="font-mono tabular-nums font-medium text-[#231710] shrink-0">
                  {formatNpr(item.unitPriceNpr * item.quantity)}
                </span>
              </li>
            ))}
          </ul>

          <div className="space-y-2 pt-3 border-t border-[#E6DEC8] text-sm">
            <div className="flex justify-between text-[#6B584B]">
              <span>{t('subtotal', lang)}</span>
              <span className="font-mono tabular-nums">{formatNpr(totals.subtotalNpr)}</span>
            </div>
            {totals.bulkDiscountNpr > 0 && (
              <div className="flex justify-between text-[#2D5A3D]">
                <span>
                  {t('bulkDiscount', lang)} ({totals.bulkAppliedPercent}%)
                </span>
                <span className="font-mono tabular-nums">−{formatNpr(totals.bulkDiscountNpr)}</span>
              </div>
            )}
            {totals.couponDiscountNpr > 0 && (
              <div className="flex justify-between text-[#2D5A3D]">
                <span>
                  {t('couponDiscount', lang)} ({appliedCoupon?.code})
                </span>
                <span className="font-mono tabular-nums">−{formatNpr(totals.couponDiscountNpr)}</span>
              </div>
            )}
            {totals.loyaltyDiscountNpr > 0 && (
              <div className="flex justify-between text-[#2D5A3D]">
                <span>
                  {t('loyaltyDiscount', lang)} ({totals.loyaltyPointsRedeemed} pts)
                </span>
                <span className="font-mono tabular-nums">−{formatNpr(totals.loyaltyDiscountNpr)}</span>
              </div>
            )}
            {totals.deliveryChargeNpr > 0 && (
              <div className="flex justify-between text-[#6B584B]">
                <span>
                  {t('deliveryCharge', lang)} ({activeZone?.name || 'Birgunj'})
                </span>
                <span className="font-mono tabular-nums">
                  {formatNpr(totals.deliveryChargeNpr)}
                </span>
              </div>
            )}
            <div className="flex justify-between pt-3 border-t border-[#E6DEC8] text-lg font-semibold text-[#231710]">
              <span>{t('grandTotal', lang)}</span>
              <span className="font-mono tabular-nums">{formatNpr(totals.grandTotalNpr)}</span>
            </div>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#FAF8F4] border border-[#E6DEC8] cursor-pointer">
            <input
              type="checkbox"
              checked={confirmedDetails}
              onChange={(e) => setConfirmedDetails(e.target.checked)}
              className="mt-0.5 accent-[#2D5A3D]"
            />
            <span className="text-xs text-[#4A3B31] leading-relaxed">
              I confirm my Birgunj delivery address, mobile number, customizations, and final payable amount of{' '}
              <strong className="font-mono tabular-nums">{formatNpr(totals.grandTotalNpr)}</strong>.
            </span>
          </label>

          {error && (
            <div role="alert" className="p-3 rounded-lg bg-[#FDF2F0] border border-[#E6BDB7] text-xs text-[#9E3A2F]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || isShopClosed}
            className="w-full py-3.5 px-5 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            {submitting
              ? 'Placing Your Order...'
              : `${t('placeOrder', lang)} · ${formatNpr(totals.grandTotalNpr)}`}
          </button>
        </aside>
      </form>
    </div>
  );
}
