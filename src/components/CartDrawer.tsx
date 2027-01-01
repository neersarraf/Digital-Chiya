import { useState } from 'react';
import { Minus, Plus, SlidersHorizontal, Tag, Trash2, X, ShoppingBag } from 'lucide-react';
import type { AppliedCoupon, CartItem, DeliveryZone, Language } from '../types';
import { calculateCouponDiscount, calculateDeliveryCharge, formatNpr } from '../utils/pricing';
import { t } from '../utils/i18n';
import { apiRequest } from '../lib/api';
import { SafeImage } from './SafeImage';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  zones: DeliveryZone[];
  selectedZoneId: number | null;
  onSelectZone: (zoneId: number) => void;
  appliedCoupon: AppliedCoupon | null;
  onApplyCoupon: (coupon: AppliedCoupon | null) => void;
  customerPhone?: string;
  lang: Language;
  onClose: () => void;
  onUpdateQty: (cartKey: string, delta: number) => void;
  onRemoveItem: (cartKey: string) => void;
  onEditItem: (item: CartItem) => void;
  onProceedCheckout: () => void;
  onContinueShopping: () => void;
}

export function CartDrawer({
  open,
  items,
  zones,
  selectedZoneId,
  onSelectZone,
  appliedCoupon,
  onApplyCoupon,
  customerPhone,
  lang,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onEditItem,
  onProceedCheckout,
  onContinueShopping,
}: CartDrawerProps) {
  const [couponInput, setCouponInput] = useState(appliedCoupon?.code || '');
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);

  if (!open) return null;

  const subtotalNpr = items.reduce((s, i) => s + i.unitPriceNpr * i.quantity, 0);
  const liveCouponEval = appliedCoupon
    ? calculateCouponDiscount(subtotalNpr, {
        code: appliedCoupon.code,
        discountType: appliedCoupon.discountType ?? 'FIXED',
        discountValue: appliedCoupon.discountValue ?? appliedCoupon.discountNpr,
        minOrderNpr: appliedCoupon.minOrderNpr ?? 0,
        maxDiscountNpr: appliedCoupon.maxDiscountNpr ?? null,
        firstOrderOnly: appliedCoupon.firstOrderOnly ?? false,
        expiresAt: null,
        usageLimit: null,
        usedCount: 0,
        isActive: true,
      })
    : { valid: true, discountNpr: 0 };
  const discountNpr = appliedCoupon && liveCouponEval.valid ? liveCouponEval.discountNpr : 0;
  const couponMinShortfall =
    appliedCoupon && !liveCouponEval.valid && (appliedCoupon.minOrderNpr ?? 0) > subtotalNpr
      ? (appliedCoupon.minOrderNpr ?? 0) - subtotalNpr
      : 0;
  const activeZone = zones.find((z) => z.id === selectedZoneId) || zones[0] || null;
  const deliveryFee =
    items.length > 0 && activeZone
      ? calculateDeliveryCharge(Math.max(0, subtotalNpr - discountNpr), activeZone)
      : 0;
  const grandTotalNpr = Math.max(0, subtotalNpr - discountNpr) + deliveryFee;

  const handleApplyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setCouponLoading(true);
    setCouponError(null);
    try {
      const res = await apiRequest<{
        valid: boolean;
        code: string;
        discountNpr: number;
        description: string;
        discountType?: 'PERCENTAGE' | 'FIXED';
        discountValue?: number;
        minOrderNpr?: number;
        maxDiscountNpr?: number | null;
        firstOrderOnly?: boolean;
      }>('/api/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({ code, subtotalNpr, customerPhone: customerPhone || undefined }),
      });
      onApplyCoupon({
        code: res.code,
        discountNpr: res.discountNpr,
        description: res.description,
        discountType: res.discountType,
        discountValue: res.discountValue,
        minOrderNpr: res.minOrderNpr,
        maxDiscountNpr: res.maxDiscountNpr,
        firstOrderOnly: res.firstOrderOnly,
      });
    } catch (err) {
      setCouponError(err instanceof Error ? err.message : 'Invalid coupon');
      onApplyCoupon(null);
    } finally {
      setCouponLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label="Order Bag">
      <div className="w-full max-w-md bg-[#FAF8F4] h-full flex flex-col border-l border-[#E2D8C7] shadow-2xl">
        {/* Top bar */}
        <div className="px-5 py-4 bg-white border-b border-[#E6DEC8] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-[#231710]">{t('yourBagTitle', lang)}</h2>
            <p className="text-xs text-[#6B584B] tabular-nums">
              {items.reduce((s, i) => s + i.quantity, 0)} item(s) · Birgunj Delivery
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bag drawer"
            className="p-2 text-[#6B584B] hover:text-[#231710] rounded-lg hover:bg-[#F2EDE4]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Cart items */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {items.length === 0 ? (
            <div className="text-center py-14">
              <ShoppingBag className="w-10 h-10 mx-auto text-[#A89684] mb-3" />
              <p className="font-serif text-lg text-[#231710]">{t('bagEmptyTitle', lang)}</p>
              <p className="text-sm text-[#6B584B] mt-1">
                Add items from the menu to place an order.
              </p>
              <button
                type="button"
                onClick={onContinueShopping}
                className="mt-5 px-5 py-2.5 rounded-lg bg-[#2D5A3D] text-white text-sm font-medium hover:bg-[#234730] transition-colors"
              >
                {t('exploreMenu', lang)}
              </button>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-[#E6DEC8] bg-white rounded-xl border border-[#E6DEC8]">
                {items.map((item) => (
                  <li key={item.cartKey} className="p-4 flex gap-3.5">
                    <SafeImage
                      src={item.productImage}
                      alt={item.productName}
                      className="w-16 h-16 rounded-lg object-cover shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-[#231710] leading-snug">
                          {item.productName}
                        </p>
                        <p className="text-sm font-mono tabular-nums font-semibold text-[#231710] shrink-0">
                          {formatNpr(item.unitPriceNpr * item.quantity)}
                        </p>
                      </div>
                      <p className="text-xs text-[#6B584B] mt-0.5">
                        {item.variantLabel}
                        {item.customizationsSummary ? ` · ${item.customizationsSummary}` : ''}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-[#8B7564] mt-0.5">
                        {formatNpr(item.unitPriceNpr)} each
                      </p>

                      <div className="flex items-center justify-between mt-3">
                        <div className="flex items-center border border-[#D8CCB8] rounded-md bg-[#FAF8F4]">
                          <button
                            type="button"
                            aria-label={`Decrease ${item.productName}`}
                            onClick={() => onUpdateQty(item.cartKey, -1)}
                            className="p-1.5 text-[#3B2314] hover:bg-[#EFE8DC]"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-7 text-center text-xs font-mono tabular-nums font-semibold">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase ${item.productName}`}
                            onClick={() => onUpdateQty(item.cartKey, 1)}
                            className="p-1.5 text-[#3B2314] hover:bg-[#EFE8DC]"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onEditItem(item)}
                            className="text-xs text-[#2D5A3D] hover:underline flex items-center gap-1"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${item.productName}`}
                            onClick={() => onRemoveItem(item.cartKey)}
                            className="text-xs text-[#9E3A2F] hover:underline flex items-center gap-1"
                          >
                            <Trash2 className="w-3 h-3" />
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>

              {/* Birgunj Zone Fee Estimator */}
              {zones.length > 0 && (
                <div className="bg-white rounded-xl border border-[#E6DEC8] p-4 space-y-2">
                  <label htmlFor="cart-zone-select" className="block text-xs font-semibold text-[#231710]">
                    Birgunj Delivery Area
                  </label>
                  <select
                    id="cart-zone-select"
                    value={activeZone?.id ?? ''}
                    onChange={(e) => onSelectZone(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4] text-[#231710]"
                  >
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Promo Coupon */}
              <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
                <label htmlFor="cart-coupon-input" className="block text-xs font-semibold text-[#231710] mb-2">
                  Promo Code
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Tag className="w-4 h-4 text-[#8B7564] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="cart-coupon-input"
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="Enter coupon code"
                      className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4] text-[#231710]"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={couponLoading}
                    onClick={handleApplyCoupon}
                    className="px-4 py-2 rounded-lg bg-[#3B2314] text-white text-xs font-semibold hover:bg-[#231710] whitespace-nowrap disabled:opacity-50"
                  >
                    {couponLoading ? 'Checking...' : 'Apply'}
                  </button>
                </div>
                {couponError && <p className="text-xs text-[#9E3A2F] mt-2">{couponError}</p>}
                {appliedCoupon && (
                  <div className="flex items-center justify-between text-xs mt-2 gap-2">
                    {couponMinShortfall > 0 ? (
                      <span className="text-[#9E5A14]">
                        Add {formatNpr(couponMinShortfall)} more to use <strong>{appliedCoupon.code}</strong>
                      </span>
                    ) : (
                      <span className="text-[#2D5A3D]">
                        Applied <strong>{appliedCoupon.code}</strong> (−{formatNpr(discountNpr)})
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onApplyCoupon(null);
                        setCouponInput('');
                      }}
                      className="underline text-[#6B584B] shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Totals & Checkout CTA */}
        {items.length > 0 && (
          <div className="p-5 bg-white border-t border-[#E6DEC8] space-y-3">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-[#6B584B]">
                <span>{t('subtotal', lang)}</span>
                <span className="font-mono tabular-nums">{formatNpr(subtotalNpr)}</span>
              </div>
              {discountNpr > 0 && (
                <div className="flex justify-between text-[#2D5A3D]">
                  <span>
                    {t('couponDiscount', lang)} ({appliedCoupon?.code})
                  </span>
                  <span className="font-mono tabular-nums">−{formatNpr(discountNpr)}</span>
                </div>
              )}
              {deliveryFee > 0 && (
                <div className="flex justify-between text-[#6B584B]">
                  <span>
                    {t('deliveryCharge', lang)} ({activeZone?.name || 'Birgunj'})
                  </span>
                  <span className="font-mono tabular-nums">{formatNpr(deliveryFee)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-[#E6DEC8] text-base font-semibold text-[#231710]">
                <span>{t('grandTotal', lang)}</span>
                <span className="font-mono tabular-nums">{formatNpr(grandTotalNpr)}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 pt-1">
              <button
                type="button"
                onClick={onProceedCheckout}
                className="w-full py-3 px-4 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-sm font-semibold transition-colors"
              >
                {t('proceedCheckout', lang)}
              </button>
              <button
                type="button"
                onClick={onContinueShopping}
                className="w-full py-2.5 px-4 rounded-lg border border-[#D8CCB8] text-[#3B2314] hover:bg-[#FAF8F4] text-sm font-medium transition-colors"
              >
                {t('continueShopping', lang)}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
