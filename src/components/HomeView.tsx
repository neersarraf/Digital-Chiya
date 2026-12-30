import { useState } from 'react';
import { ArrowRight, Check, Clock, Copy, Heart, MapPin, Phone, ShieldCheck, Star, Truck } from 'lucide-react';
import type { Language, Product, StorefrontData } from '../types';
import { formatNpr } from '../utils/pricing';
import { t } from '../utils/i18n';
import type { RecentOrderSummary } from '../utils/recentOrders';
import { SafeImage } from './SafeImage';

interface HomeViewProps {
  storefront: StorefrontData;
  lang: Language;
  wishlistIds: number[];
  latestRecentOrder?: RecentOrderSummary | null;
  onToggleWishlist: (productId: number) => void;
  onSelectProduct: (product: Product) => void;
  onGoMenu: (categorySlug?: string) => void;
  onGoContact: () => void;
  onGoAccount: () => void;
  onTrackRecentOrder?: (order: RecentOrderSummary) => void;
}

const HERO_IMG = '/src/assets/images/hero_masala_chiya_1798616929804.jpg';

export function HomeView({
  storefront,
  lang,
  wishlistIds,
  latestRecentOrder,
  onToggleWishlist,
  onSelectProduct,
  onGoMenu,
  onGoContact,
  onGoAccount,
  onTrackRecentOrder,
}: HomeViewProps) {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const handleCopyCoupon = (code: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCode(code);
    setTimeout(() => {
      setCopiedCode((prev) => (prev === code ? null : prev));
    }, 2200);
  };
  const featured = storefront.products.filter((p) => p.isFeatured && p.isAvailable).slice(0, 6);
  const bestsellers = storefront.products.filter((p) => p.isBestseller && p.isAvailable).slice(0, 3);
  const { settings, deliveryZones, activeCoupons, reviews } = storefront;
  const shopStatus = (settings['shop_status'] || 'OPEN').toUpperCase();
  const shopStatusMsg = settings['shop_status_message'] || '';
  const busyExtraMin = Number(settings['busy_extra_minutes'] || '15');

  return (
    <div className="space-y-20 pb-20">
      {/* Quick 1-Tap Track Bar for Recent Device Order */}
      {latestRecentOrder && onTrackRecentOrder && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5">
          <div className="rounded-xl bg-[#F4FAF6] border border-[#CBE0D1] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Truck className="w-4 h-4 text-[#2D5A3D] shrink-0" />
              <div className="min-w-0 text-xs">
                <p className="font-semibold text-[#231710] truncate">
                  {t('trackLatestOrder', lang)} ·{' '}
                  <span className="font-mono">{latestRecentOrder.orderNumber}</span>
                </p>
                <p className="text-[#5C4B3E]">
                  {formatNpr(latestRecentOrder.grandTotalNpr)} · Live Birgunj order updates
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onTrackRecentOrder(latestRecentOrder)}
              className="px-4 py-2 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {t('navTrack', lang)}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Live Shop Open/Busy/Closed Notice */}
      {shopStatus === 'CLOSED' && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
          <div
            role="status"
            className="rounded-xl bg-[#FDF2F0] border border-[#E6BDB7] px-5 py-4 text-[#7F2319] flex flex-wrap items-center justify-between gap-3"
          >
            <div>
              <p className="text-sm font-semibold">{t('shopClosedTitle', lang)}</p>
              <p className="text-xs mt-0.5 text-[#9E3A2F]">
                {shopStatusMsg || t('shopClosedDefault', lang)}
              </p>
            </div>
            <span className="text-xs font-mono font-semibold">{settings['opening_hours'] || '6:00 AM – 9:30 PM'}</span>
          </div>
        </div>
      )}

      {shopStatus === 'BUSY' && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
          <div
            role="status"
            className="rounded-xl bg-[#FBF6EC] border border-[#E6D3B3] px-5 py-3.5 text-[#6D471D] flex flex-wrap items-center justify-between gap-3"
          >
            <div>
              <p className="text-sm font-semibold">{t('shopBusyTitle', lang)}</p>
              <p className="text-xs mt-0.5">
                {shopStatusMsg || `High tea demand right now — please allow an extra ~${busyExtraMin} minutes for fresh brewing.`}
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold">+{busyExtraMin} min</span>
          </div>
        </div>
      )}

      {/* Editorial Split Hero */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 lg:pt-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between py-2 lg:py-6">
            <div>
              <p className="text-sm font-medium text-[#2D5A3D] tracking-normal">
                {t('tagline', lang)} · Birgunj, Parsa, Nepal
              </p>
              <h1 className="mt-4 text-4xl sm:text-5xl lg:text-[3.5rem] font-semibold text-[#231710] leading-[1.08] tracking-tight">
                {t('heroHeadline', lang)}
              </h1>
              <p className="mt-5 text-base sm:text-lg text-[#5C4B3E] leading-relaxed max-w-xl">
                {t('heroSub', lang)}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onGoMenu()}
                  className="px-7 py-3.5 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-sm font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                >
                  {t('orderNow', lang)}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onGoMenu('combos-office')}
                  className="px-6 py-3.5 rounded-lg border border-[#D4C7B4] bg-white hover:bg-[#F2EDE4] text-[#231710] text-sm font-medium transition-colors whitespace-nowrap"
                >
                  {t('combosAndOffice', lang)}
                </button>
              </div>
              <p className="mt-3 text-xs text-[#6B584B]">
                {t('bulkHint', lang)}
              </p>
            </div>

            {/* Clean unboxed service facts */}
            <div className="mt-10 pt-6 border-t border-[#E6DEC8] grid grid-cols-3 gap-3 sm:gap-4">
              <div>
                <p className="font-mono tabular-nums text-sm sm:text-lg font-semibold text-[#231710] whitespace-nowrap">18–30 min</p>
                <p className="text-xs text-[#6B584B] mt-0.5">Hot delivery in Birgunj</p>
              </div>
              <div>
                <p className="font-mono tabular-nums text-sm sm:text-lg font-semibold text-[#231710] whitespace-nowrap">Rs. 45+</p>
                <p className="text-xs text-[#6B584B] mt-0.5">Made to your taste</p>
              </div>
              <div>
                <p className="font-mono tabular-nums text-sm sm:text-lg font-semibold text-[#231710] whitespace-nowrap">6AM–9:30PM</p>
                <p className="text-xs text-[#6B584B] mt-0.5">Brewed fresh daily</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[320px] lg:min-h-[460px] rounded-2xl overflow-hidden border border-[#E6DEC8]">
              <SafeImage
                src={HERO_IMG}
                alt="Freshly brewed Nepali Masala Chiya poured from a brass kettle into a terracotta kulhad at Siya Chiya Birgunj"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent p-6 text-white">
                <p className="text-xs text-white/80">Brewed to order in Adarsh Nagar, Birgunj</p>
                <p className="font-serif text-xl font-medium mt-1">
                  Siya Signature Matka Masala Chiya
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Special Offers Strip (Real Active Coupons from DB) */}
      {activeCoupons.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-xl bg-[#3B2314] text-[#FAF8F4] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <p className="text-xs text-[#C89B6E] font-medium">Current Offers in Birgunj</p>
              <h2 className="text-2xl font-semibold mt-1">Fresh Brew Savings</h2>
              <p className="text-sm text-[#E2D8C7] mt-1">
                Apply these verified codes in your bag before checkout.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {activeCoupons.slice(0, 2).map((c) => {
                const isCopied = copiedCode === c.code;
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => handleCopyCoupon(c.code)}
                    className="text-left rounded-lg bg-white/8 hover:bg-white/14 border border-white/15 px-4 py-3 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-mono text-sm font-semibold text-[#F4D5A6] inline-flex items-center gap-1.5">
                        {c.code}
                        {isCopied ? (
                          <Check className="w-3.5 h-3.5 text-[#6FCF97]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-white/70" />
                        )}
                      </span>
                      <span className="text-xs text-white/80 font-mono tabular-nums">
                        {isCopied ? t('copiedCode', lang) : `Min ${formatNpr(c.minOrderNpr)}`}
                      </span>
                    </div>
                    <p className="text-xs text-[#E2D8C7] mt-1">{c.description}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Featured Brews & Bestsellers Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-xs text-[#6B584B]">Curated Daily Menu</p>
            <h2 className="text-3xl font-semibold text-[#231710] mt-1">
              {t('featuredTitle', lang)}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onGoMenu()}
            className="text-sm font-medium text-[#2D5A3D] hover:underline inline-flex items-center gap-1.5"
          >
            {t('exploreMenu', lang)}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
          {featured.map((product) => {
            const liked = wishlistIds.includes(product.id);
            return (
              <article
                key={product.id}
                className="group bg-white rounded-xl border border-[#E6DEC8] overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md"
              >
                <div className="relative aspect-[4/3] bg-[#F2EDE4] overflow-hidden">
                  <SafeImage
                    src={product.imageUrl}
                    alt={product.name}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                  <button
                    type="button"
                    aria-label={liked ? `Remove ${product.name} from favourites` : `Save ${product.name} to favourites`}
                    onClick={() => onToggleWishlist(product.id)}
                    className="absolute top-3 right-3 p-2 rounded-full bg-white/90 text-[#3B2314] hover:bg-white transition-colors"
                  >
                    <Heart className={`w-4 h-4 ${liked ? 'fill-[#9E3A2F] text-[#9E3A2F]' : ''}`} />
                  </button>
                </div>

                <div className="p-5 flex-1 flex flex-col">
                  <div className="flex items-center gap-2 text-xs text-[#6B584B]">
                    <span>{lang === 'ne' ? product.categoryNameNe : product.categoryName}</span>
                    {product.isBestseller && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#2D5A3D] font-medium">Bestseller</span>
                      </>
                    )}
                    {product.isSpecial && !product.isBestseller && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#8B5A2B] font-medium">House Special</span>
                      </>
                    )}
                  </div>

                  <h3 className="text-lg font-semibold text-[#231710] mt-1.5 leading-snug">
                    {lang === 'ne' && product.nameNe ? product.nameNe : product.name}
                  </h3>
                  <p className="text-sm text-[#6B584B] mt-1.5 line-clamp-2 flex-1">
                    {lang === 'ne' && product.descriptionNe ? product.descriptionNe : product.description}
                  </p>

                  <div className="mt-5 pt-4 border-t border-[#F0E9DC] flex items-center justify-between gap-3">
                    <div>
                      <span className="font-mono tabular-nums text-base font-semibold text-[#231710]">
                        {formatNpr(product.basePriceNpr)}
                      </span>
                      {product.variants.length > 1 && (
                        <span className="text-xs text-[#8B7564] ml-1.5">onwards</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectProduct(product)}
                      className="px-4 py-2 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      {product.isCustomizable ? t('customizeAdd', lang) : t('quickAdd', lang)}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Bestselling Trio Highlight */}
        {bestsellers.length > 0 && (
          <div className="mt-14 pt-12 border-t border-[#E6DEC8]">
            <h3 className="text-2xl font-semibold text-[#231710] mb-6">
              {t('bestsellersTitle', lang)}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {bestsellers.map((p, idx) => (
                <div
                  key={p.id}
                  className="bg-[#F4EFE6] rounded-xl p-5 flex items-center justify-between gap-4 border border-[#E6DEC8]"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-mono text-[#6B584B]">0{idx + 1}. {p.categoryName}</p>
                    <p className="font-serif text-base font-semibold text-[#231710] mt-1 truncate">
                      {lang === 'ne' && p.nameNe ? p.nameNe : p.name}
                    </p>
                    <p className="font-mono tabular-nums text-sm text-[#2D5A3D] font-semibold mt-1">
                      {formatNpr(p.basePriceNpr)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectProduct(p)}
                    className="px-3.5 py-2 rounded-lg bg-white border border-[#D8CCB8] hover:border-[#2D5A3D] text-xs font-semibold text-[#231710] whitespace-nowrap shrink-0"
                  >
                    Order
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Why Choose Siya Chiya & Birgunj Service Areas */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-6">
            <div>
              <p className="text-xs text-[#6B584B]">Crafted in Parsa</p>
              <h2 className="text-3xl font-semibold text-[#231710] mt-1">
                {t('whyChooseTitle', lang)}
              </h2>
            </div>
            <div className="space-y-5">
              <div className="flex gap-4">
                <div className="w-10 h-10 rounded-lg bg-[#EFE8DC] text-[#2D5A3D] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-sans text-base font-semibold text-[#231710]">
                    Freshly Brewed Per Order
                  </h3>
                  <p className="text-sm text-[#6B584B] mt-1">
                    Never reheated. Every kettle is simmered fresh with crushed Ilam ginger, green cardamom, and your exact sugar, milk, and strength preference.
                  </p>
                </div>
              </div>
              <div className="flex gap-4">
                <div className="w-10 h-10 rounded-lg bg-[#EFE8DC] text-[#2D5A3D] flex items-center justify-center shrink-0">
                  <Truck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-sans text-base font-semibold text-[#231710]">
                    Spill-Proof Insulated Flasks
                  </h3>
                  <p className="text-sm text-[#6B584B] mt-1">
                    Delivered hot to homes, clinics, banks, and shops across Adarsh Nagar, Ghantaghar, Maisthan, Shreepur, and Powerhouse Chowk.
                  </p>
                </div>
              </div>
              <div className="flex gap-4">
                <div className="w-10 h-10 rounded-lg bg-[#EFE8DC] text-[#2D5A3D] flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-sans text-base font-semibold text-[#231710]">
                    Flexible Nepal Payments
                  </h3>
                  <p className="text-sm text-[#6B584B] mt-1">
                    Pay with Cash on Delivery at your doorstep or via eSewa, Khalti, Fonepay QR, and Bank Transfer with verified transaction receipts.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white rounded-xl border border-[#E6DEC8] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E6DEC8] flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold text-[#231710]">
                  {t('deliveryZonesTitle', lang)}
                </h3>
                <p className="text-xs text-[#6B584B]">
                  Live delivery fees & free-delivery minimums managed by Siya Chiya
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#EFE8DC] text-left text-xs text-[#6B584B]">
                    <th className="py-3 px-6 font-medium">Birgunj Area</th>
                    <th className="py-3 px-4 font-medium text-right">Fee</th>
                    <th className="py-3 px-4 font-medium text-right">Free Delivery</th>
                    <th className="py-3 px-6 font-medium text-right">Est. Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F4EFE6]">
                  {deliveryZones.map((zone) => (
                    <tr key={zone.id} className="hover:bg-[#FAF8F4]">
                      <td className="py-3 px-6">
                        <p className="font-medium text-[#231710]">{zone.name}</p>
                        <p className="text-xs text-[#6B584B]">{zone.areaDescription}</p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#231710]">
                        {formatNpr(zone.deliveryChargeNpr)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#2D5A3D]">
                        ≥ {formatNpr(zone.freeDeliveryMinOrderNpr)}
                      </td>
                      <td className="py-3 px-6 text-right font-mono tabular-nums text-[#6B584B]">
                        {zone.estimatedMinutes} min
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Genuine Customer Reviews (Never fabricated) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white rounded-xl border border-[#E6DEC8] p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div>
              <p className="text-xs text-[#6B584B]">Verified Feedback</p>
              <h2 className="text-2xl font-semibold text-[#231710] mt-0.5">
                Customer Reviews from Birgunj
              </h2>
            </div>
            <button
              type="button"
              onClick={onGoAccount}
              className="px-4 py-2 rounded-lg border border-[#D4C7B4] text-sm font-medium text-[#231710] hover:bg-[#FAF8F4]"
            >
              Share a Review
            </button>
          </div>

          {reviews.length === 0 ? (
            <div className="py-8 text-center border border-dashed border-[#E2D8C7] rounded-lg bg-[#FAF8F4]">
              <p className="font-serif text-lg text-[#231710]">Be the first to review Siya Chiya</p>
              <p className="text-sm text-[#6B584B] mt-1 max-w-md mx-auto">
                We only publish authentic reviews from real customers. Sign in to your account after your first cup and tell Birgunj what you loved.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {reviews.slice(0, 6).map((r) => (
                <div key={r.id} className="p-4 rounded-lg bg-[#FAF8F4] border border-[#EFE8DC]">
                  <div className="flex items-center gap-1 text-[#C88A2E] mb-2" aria-label={`${r.rating} out of 5 stars`}>
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`w-3.5 h-3.5 ${i < r.rating ? 'fill-[#C88A2E]' : 'text-[#D8CCB8]'}`}
                      />
                    ))}
                  </div>
                  <p className="text-sm text-[#231710] leading-relaxed">“{r.comment}”</p>
                  <p className="text-xs text-[#6B584B] mt-3">
                    {r.customerName} · Verified Customer
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Contact & Location Strip */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-xl bg-[#EFE8DC] border border-[#E2D8C7] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <h2 className="text-2xl font-semibold text-[#231710]">Visit or Call Siya Chiya</h2>
            <p className="text-sm text-[#5C4B3E] flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#2D5A3D] shrink-0" />
              {settings['shop_address']}
            </p>
            <p className="text-sm text-[#5C4B3E] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#2D5A3D] shrink-0" />
              {settings['opening_hours']}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={`tel:${settings['contact_phone']}`}
              className="px-5 py-2.5 rounded-lg bg-[#3B2314] text-white text-sm font-medium hover:bg-[#231710] inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Phone className="w-4 h-4" />
              {settings['contact_phone']}
            </a>
            <button
              type="button"
              onClick={onGoContact}
              className="px-5 py-2.5 rounded-lg bg-white border border-[#D4C7B4] text-[#231710] text-sm font-medium hover:bg-[#FAF8F4] whitespace-nowrap"
            >
              Contact & Location Map
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
