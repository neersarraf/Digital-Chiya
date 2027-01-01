import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Minus,
  Phone,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Store,
  Trash2,
} from 'lucide-react';
import type { DeliveryZone, OrderRecord, Product, ProductCategory } from '../../types';
import { formatNpr, type OrderStatus, type PaymentMethod } from '../../utils/pricing';
import { computeQuickOrderTotals } from '../../utils/shopOps';
import { apiRequest } from '../../lib/api';
import type { AdminRider } from './AdminCatalogPanels';

interface QuickLineItem {
  key: string;
  productId: number;
  productName: string;
  variantId: number | null;
  variantLabel: string;
  unitPriceNpr: number;
  quantity: number;
  note: string;
}

interface AdminQuickOrderPanelProps {
  products: Product[];
  categories: ProductCategory[];
  zones: DeliveryZone[];
  riders: AdminRider[];
  onOrderCreated: (order: OrderRecord, openPrint: boolean) => Promise<void>;
}

export function AdminQuickOrderPanel({
  products,
  categories,
  zones,
  riders,
  onOrderCreated,
}: AdminQuickOrderPanelProps) {
  const [orderType, setOrderType] = useState<'COUNTER' | 'PHONE_DELIVERY'>('COUNTER');
  const [search, setSearch] = useState('');
  const [catId, setCatId] = useState<number>(0);
  const [lines, setLines] = useState<QuickLineItem[]>([]);

  // Customer & delivery fields
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryZoneId, setDeliveryZoneId] = useState<number>(() => zones.find((z) => z.isActive)?.id || zones[0]?.id || 0);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [areaTole, setAreaTole] = useState('');
  const [landmark, setLandmark] = useState('');
  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const [deliveryPersonnelId, setDeliveryPersonnelId] = useState<number>(0);

  // Payment & totals
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('COD');
  const [markPaid, setMarkPaid] = useState(true);
  const [initialStatus, setInitialStatus] = useState<OrderStatus>('DELIVERED');
  const [discountNpr, setDiscountNpr] = useState('');
  const [deliveryChargeOverride, setDeliveryChargeOverride] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastCreated, setLastCreated] = useState<OrderRecord | null>(null);

  const activeZone = useMemo(
    () => zones.find((z) => z.id === deliveryZoneId) || zones.find((z) => z.isActive) || zones[0] || null,
    [zones, deliveryZoneId],
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.isAvailable) return false;
      if (catId > 0 && p.categoryId !== catId) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.categoryName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [products, catId, search]);

  const effectiveDeliveryFee =
    orderType === 'COUNTER'
      ? 0
      : deliveryChargeOverride !== ''
        ? Math.max(0, Number(deliveryChargeOverride) || 0)
        : activeZone?.deliveryChargeNpr || 0;

  const totals = useMemo(
    () =>
      computeQuickOrderTotals(
        lines.map((l) => ({ unitPriceNpr: l.unitPriceNpr, quantity: l.quantity })),
        Number(discountNpr) || 0,
        effectiveDeliveryFee,
      ),
    [lines, discountNpr, effectiveDeliveryFee],
  );

  const switchOrderType = (next: 'COUNTER' | 'PHONE_DELIVERY') => {
    setOrderType(next);
    setError(null);
    if (next === 'COUNTER') {
      setMarkPaid(true);
      setInitialStatus('DELIVERED');
      setDeliveryPersonnelId(0);
    } else {
      setMarkPaid(paymentMethod !== 'COD');
      setInitialStatus('ORDER_CONFIRMED');
      if (!deliveryZoneId && zones.length > 0) {
        setDeliveryZoneId(zones.find((z) => z.isActive)?.id || zones[0].id);
      }
    }
  };

  const addProductVariant = (product: Product, variantId?: number | null) => {
    const chosenVariant =
      product.variants.find((v) => v.id === variantId) ||
      product.variants.find((v) => v.isDefault) ||
      product.variants[0] ||
      null;
    const key = `${product.id}:${chosenVariant?.id ?? 'default'}`;
    const unitPriceNpr = product.basePriceNpr + (chosenVariant?.priceDeltaNpr || 0);

    setLines((prev) => {
      const existing = prev.find((l) => l.key === key);
      if (existing) {
        return prev.map((l) => (l.key === key ? { ...l, quantity: Math.min(200, l.quantity + 1) } : l));
      }
      return [
        ...prev,
        {
          key,
          productId: product.id,
          productName: product.name,
          variantId: chosenVariant?.id ?? null,
          variantLabel: chosenVariant?.label || 'Regular',
          unitPriceNpr,
          quantity: 1,
          note: '',
        },
      ];
    });
  };

  const updateLineQty = (key: string, delta: number) => {
    setLines((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
  };

  const updateLineNote = (key: string, note: string) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, note } : l)));
  };

  const submitQuickOrder = async (openPrint: boolean) => {
    if (lines.length === 0) {
      setError('Add at least one item from the menu first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ order: OrderRecord }>('/api/admin/orders/quick', {
        method: 'POST',
        requireToken: true,
        body: JSON.stringify({
          orderType,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          deliveryZoneId: activeZone?.id || 0,
          deliveryAddress: deliveryAddress.trim(),
          areaTole: areaTole.trim(),
          landmark: landmark.trim(),
          deliveryInstructions: deliveryInstructions.trim(),
          deliveryPersonnelId: orderType === 'PHONE_DELIVERY' ? deliveryPersonnelId : 0,
          paymentMethod,
          markPaid,
          initialStatus,
          discountNpr: Number(discountNpr) || 0,
          deliveryChargeNpr: orderType === 'COUNTER' ? 0 : effectiveDeliveryFee,
          items: lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            quantity: l.quantity,
            note: l.note.trim(),
          })),
        }),
      });

      setLastCreated(res.order);
      setLines([]);
      setCustomerName('');
      setCustomerPhone('');
      setDeliveryAddress('');
      setAreaTole('');
      setLandmark('');
      setDeliveryInstructions('');
      setDiscountNpr('');
      setDeliveryChargeOverride('');
      setDeliveryPersonnelId(0);
      await onOrderCreated(res.order, openPrint);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save shop order.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Mode Switch + Quick Feedback */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-lg bg-[#EFE8DC] border border-[#DFD4C2]">
          <button
            type="button"
            onClick={() => switchOrderType('COUNTER')}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              orderType === 'COUNTER' ? 'bg-[#3B2314] text-white' : 'text-[#5C4B3E] hover:text-[#231710]'
            }`}
          >
            <Store className="w-3.5 h-3.5" />
            Walk-in Counter
          </button>
          <button
            type="button"
            onClick={() => switchOrderType('PHONE_DELIVERY')}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              orderType === 'PHONE_DELIVERY' ? 'bg-[#2D5A3D] text-white' : 'text-[#5C4B3E] hover:text-[#231710]'
            }`}
          >
            <Phone className="w-3.5 h-3.5" />
            Phone / WhatsApp Delivery
          </button>
        </div>

        <p className="text-xs text-[#6B584B]">
          {orderType === 'COUNTER'
            ? 'Fast shop counter entry — automatically adds to today’s cash & stock.'
            : 'Enter phone/WhatsApp delivery order and assign a rider right away.'}
        </p>
      </div>

      {lastCreated && (
        <div className="p-3.5 rounded-xl bg-[#EAF4EE] border border-[#CBE0D1] flex flex-wrap items-center justify-between gap-3 text-xs text-[#2D5A3D]">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            Saved order <span className="font-mono">{lastCreated.orderNumber}</span> ({formatNpr(lastCreated.grandTotalNpr)})
          </span>
          <button
            type="button"
            onClick={() => onOrderCreated(lastCreated, true)}
            className="px-3 py-1.5 rounded-lg bg-[#2D5A3D] text-white font-semibold inline-flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            Print 80mm Bill
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-[#FDF2F0] border border-[#E6BDB7] text-xs text-[#9E3A2F]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Tap-to-Add Menu Picker */}
        <div className="xl:col-span-7 bg-white rounded-xl border border-[#E6DEC8] p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#8B7564] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tea, coffee, samosa..."
                aria-label="Search shop menu items"
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
            </div>
            <select
              aria-label="Filter menu by category"
              value={catId}
              onChange={(e) => setCatId(Number(e.target.value))}
              className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            >
              <option value={0}>All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[540px] overflow-y-auto pr-1">
            {filteredProducts.map((p) => (
              <div
                key={p.id}
                className="rounded-lg border border-[#E6DEC8] bg-[#FAF8F4] p-3 flex flex-col justify-between gap-2.5"
              >
                <div>
                  <p className="text-xs text-[#6B584B]">{p.categoryName}</p>
                  <p className="text-sm font-semibold text-[#231710] leading-snug mt-0.5">{p.name}</p>
                </div>

                {p.variants.length > 1 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {p.variants.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => addProductVariant(p, v.id)}
                        className="px-2.5 py-1.5 rounded-md bg-white border border-[#D8CCB8] hover:border-[#2D5A3D] hover:bg-[#EAF4EE] text-[11px] font-semibold text-[#231710] transition-colors"
                      >
                        + {v.label} · {formatNpr(p.basePriceNpr + v.priceDeltaNpr)}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#2D5A3D]">
                      {formatNpr(p.basePriceNpr + (p.variants[0]?.priceDeltaNpr || 0))}
                    </span>
                    <button
                      type="button"
                      onClick={() => addProductVariant(p, p.variants[0]?.id ?? null)}
                      className="px-3 py-1.5 rounded-md bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Right: Current Ticket + Customer & Payment */}
        <div className="xl:col-span-5 bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#EFE8DC] pb-3">
            <h2 className="font-sans text-sm font-semibold text-[#231710] inline-flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-[#2D5A3D]" />
              Order Ticket ({totals.totalQty})
            </h2>
            {lines.length > 0 && (
              <button
                type="button"
                onClick={() => setLines([])}
                className="text-xs text-[#9E3A2F] hover:underline"
              >
                Clear
              </button>
            )}
          </div>

          {lines.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#6B584B]">
              Tap items on the left to add them to this order.
            </p>
          ) : (
            <ul className="divide-y divide-[#F0E9DC] max-h-60 overflow-y-auto">
              {lines.map((l) => (
                <li key={l.key} className="py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#231710] truncate">{l.productName}</p>
                      <p className="text-[11px] text-[#6B584B]">
                        {l.variantLabel} · {formatNpr(l.unitPriceNpr)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`Decrease ${l.productName}`}
                        onClick={() => updateLineQty(l.key, -1)}
                        className="p-1 rounded border border-[#D8CCB8] bg-[#FAF8F4] text-[#231710]"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-6 text-center font-mono text-xs font-semibold">{l.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Increase ${l.productName}`}
                        onClick={() => updateLineQty(l.key, 1)}
                        className="p-1 rounded border border-[#D8CCB8] bg-[#FAF8F4] text-[#231710]"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${l.productName}`}
                        onClick={() => updateLineQty(l.key, -l.quantity)}
                        className="p-1 text-[#9E3A2F] hover:bg-[#FDF2F0] rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={l.note}
                    onChange={(e) => updateLineNote(l.key, e.target.value)}
                    placeholder="Optional tea note (e.g. less sugar, extra ginger)"
                    className="w-full px-2.5 py-1 text-[11px] rounded border border-[#EFE8DC] bg-[#FAF8F4]"
                  />
                </li>
              ))}
            </ul>
          )}

          {/* Customer / Delivery Inputs */}
          <div className="space-y-2.5 pt-3 border-t border-[#EFE8DC]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder={orderType === 'COUNTER' ? 'Customer Name (Optional)' : 'Customer Name *'}
                className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
              <input
                type="tel"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder={orderType === 'COUNTER' ? 'Mobile (Optional)' : 'Mobile (98XXXXXXXX) *'}
                className="px-3 py-2 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
            </div>

            {orderType === 'PHONE_DELIVERY' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    aria-label="Birgunj Delivery Zone"
                    value={activeZone?.id || 0}
                    onChange={(e) => setDeliveryZoneId(Number(e.target.value))}
                    className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                  >
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={areaTole}
                    onChange={(e) => setAreaTole(e.target.value)}
                    placeholder="Area / Tole / Ward"
                    className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                  />
                </div>
                <input
                  type="text"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Full House / Shop Address *"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={landmark}
                    onChange={(e) => setLandmark(e.target.value)}
                    placeholder="Nearby Landmark (Optional)"
                    className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                  />
                  <select
                    aria-label="Assign Delivery Rider"
                    value={deliveryPersonnelId}
                    onChange={(e) => setDeliveryPersonnelId(Number(e.target.value))}
                    className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                  >
                    <option value={0}>Assign Rider (Optional)</option>
                    {riders.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.fullName} ({r.phone})
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <input
              type="text"
              value={deliveryInstructions}
              onChange={(e) => setDeliveryInstructions(e.target.value)}
              placeholder="Order note (Optional)"
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
          </div>

          {/* Payment & Status */}
          <div className="space-y-2.5 pt-3 border-t border-[#EFE8DC]">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-[#6B584B] mb-1">Payment</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => {
                    const m = e.target.value as PaymentMethod;
                    setPaymentMethod(m);
                    if (orderType === 'PHONE_DELIVERY') {
                      setMarkPaid(m !== 'COD');
                    }
                  }}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                >
                  <option value="COD">Cash / COD</option>
                  <option value="FONEPAY_QR">Fonepay QR</option>
                  <option value="ESEWA">eSewa</option>
                  <option value="KHALTI">Khalti</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#6B584B] mb-1">Order Status</label>
                <select
                  value={initialStatus}
                  onChange={(e) => setInitialStatus(e.target.value as OrderStatus)}
                  className="w-full px-2.5 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                >
                  <option value="ORDER_CONFIRMED">Confirmed (Kitchen)</option>
                  <option value="PREPARING">Preparing</option>
                  <option value="DELIVERED">Completed / Handed Over</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-[#6B584B] mb-1">Discount (Rs.)</label>
                <input
                  type="number"
                  min={0}
                  value={discountNpr}
                  onChange={(e) => setDiscountNpr(e.target.value)}
                  placeholder="0"
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              {orderType === 'PHONE_DELIVERY' && (
                <div>
                  <label className="block text-[11px] font-medium text-[#6B584B] mb-1">Delivery Fee (Rs.)</label>
                  <input
                    type="number"
                    min={0}
                    value={deliveryChargeOverride}
                    onChange={(e) => setDeliveryChargeOverride(e.target.value)}
                    placeholder={String(activeZone?.deliveryChargeNpr || 0)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                  />
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs text-[#231710] cursor-pointer">
              <input
                type="checkbox"
                checked={markPaid}
                onChange={(e) => setMarkPaid(e.target.checked)}
                className="accent-[#2D5A3D]"
              />
              Payment already received (Mark Paid)
            </label>
          </div>

          {/* Totals & Actions */}
          <div className="pt-3 border-t border-[#E6DEC8] space-y-2 text-xs">
            <div className="flex justify-between text-[#6B584B]">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatNpr(totals.subtotalNpr)}</span>
            </div>
            {totals.discountNpr > 0 && (
              <div className="flex justify-between text-[#2D5A3D]">
                <span>Discount</span>
                <span className="font-mono tabular-nums">−{formatNpr(totals.discountNpr)}</span>
              </div>
            )}
            {totals.deliveryChargeNpr > 0 && (
              <div className="flex justify-between text-[#6B584B]">
                <span>Delivery Fee</span>
                <span className="font-mono tabular-nums">{formatNpr(totals.deliveryChargeNpr)}</span>
              </div>
            )}
            <div className="flex justify-between pt-2 border-t border-[#EFE8DC] text-base font-semibold text-[#231710]">
              <span>Total</span>
              <span className="font-mono tabular-nums">{formatNpr(totals.grandTotalNpr)}</span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2">
              <button
                type="button"
                disabled={busy || lines.length === 0}
                onClick={() => submitQuickOrder(false)}
                className="py-2.5 px-3 rounded-lg bg-[#3B2314] hover:bg-[#231710] text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy ? 'Saving...' : 'Save Order'}
              </button>
              <button
                type="button"
                disabled={busy || lines.length === 0}
                onClick={() => submitQuickOrder(true)}
                className="py-2.5 px-3 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Printer className="w-3.5 h-3.5" />
                Save & Print Bill
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
