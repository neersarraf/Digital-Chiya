import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Menu, MessageCircle, RefreshCw, ShoppingBag, X } from 'lucide-react';
import type {
  AppliedCoupon,
  AppView,
  AuthUser,
  CartItem,
  Language,
  NotificationItem,
  OrderRecord,
  Product,
  SavedAddress,
  StorefrontData,
} from './types';
import { apiRequest } from './lib/api';
import { auth } from './lib/firebase';
import { calculateUnitPriceNpr } from './utils/pricing';
import { t } from './utils/i18n';
import { SiyaChiyaLogo } from './components/Logo';
import { HomeView } from './components/HomeView';
import { MenuView } from './components/MenuView';
import { ProductCustomizeModal } from './components/ProductCustomizeModal';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutView } from './components/CheckoutView';
import { OrderTrackView } from './components/OrderTrackView';
import { AccountView } from './components/AccountView';
import { ContactView } from './components/ContactView';
import { AdminDashboardView } from './components/AdminDashboardView';
import { DeliveryDashboardView } from './components/DeliveryDashboardView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PWAUpdateBanner } from './components/PWAUpdateBanner';
import { MobileBottomNav, MobileFloatingBagBar } from './components/MobileAppChrome';
import { useLiveEvents } from './hooks/useLiveEvents';
import { checkForAppUpdate, CURRENT_APP_VERSION } from './lib/inAppUpdater';
import {
  isRecentOrderWithinHours,
  loadRecentOrdersFromStorage,
  saveRecentOrdersToStorage,
  upsertRecentOrderList,
  type RecentOrderSummary,
} from './utils/recentOrders';

const CART_STORAGE_KEY = 'siya_chiya_cart_v1';
const LANG_STORAGE_KEY = 'siya_chiya_lang_v1';

export default function App() {
  const [view, setView] = useState<AppView>('home');
  const [menuCategorySlug, setMenuCategorySlug] = useState<string>('all');
  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      return saved === 'ne' ? 'ne' : 'en';
    } catch {
      return 'en';
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [promoDismissed, setPromoDismissed] = useState(false);
  const [recentOrders, setRecentOrders] = useState<RecentOrderSummary[]>(() =>
    loadRecentOrdersFromStorage(),
  );
  const [quickLookupTarget, setQuickLookupTarget] = useState<RecentOrderSummary | null>(null);

  const [storefront, setStorefront] = useState<StorefrontData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Cart state persisted in localStorage across navigation
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [selectedZoneId, setSelectedZoneId] = useState<number | null>(null);
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);

  // Customization modal state
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(null);
  const [editingCartItem, setEditingCartItem] = useState<CartItem | null>(null);

  // Active tracked order
  const [trackedOrder, setTrackedOrder] = useState<OrderRecord | null>(null);
  const [trackedPaymentAction, setTrackedPaymentAction] = useState<Record<string, unknown> | null>(null);

  // Authenticated User state
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loyaltyPoints, setLoyaltyPoints] = useState(0);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [wishlistIds, setWishlistIds] = useState<number[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // Persist cart & language preference
  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore storage quota errors
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // ignore storage quota errors
    }
  }, [lang]);

  const loadStorefront = useCallback(async () => {
    try {
      setLoadError(null);
      const data = await apiRequest<StorefrontData>('/api/storefront');
      setStorefront(data);
      if (data.deliveryZones.length > 0) {
        setSelectedZoneId((prev) => prev ?? data.deliveryZones[0].id);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to Siya Chiya server.');
    }
  }, []);

  const refreshAuthMe = useCallback(async () => {
    try {
      const me = await apiRequest<{
        user: AuthUser;
        profile: { loyaltyPoints: number; preferredLanguage: string } | null;
        addresses: SavedAddress[];
        wishlistProductIds: number[];
        notifications: NotificationItem[];
      }>('/api/auth/me', { requireToken: true });
      setUser(me.user);
      setLoyaltyPoints(me.profile?.loyaltyPoints ?? 0);
      setSavedAddresses(me.addresses);
      setWishlistIds(me.wishlistProductIds);
      setNotifications(me.notifications);
    } catch {
      setUser(null);
      setSavedAddresses([]);
      setNotifications([]);
    }
  }, []);

  useEffect(() => {
    loadStorefront();
  }, [loadStorefront]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('track')) {
      setView('track');
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        refreshAuthMe();
      }
    });
    return () => unsub();
  }, [refreshAuthMe]);

  // Real-time storefront SSE: instantly syncs shop open/busy/closed status, menu prices, & app updates across all tabs!
  useLiveEvents({
    channel: 'storefront',
    enabled: true,
    onEvent: (msg) => {
      if (
        msg.event === 'storefront:updated' ||
        msg.event === 'shop:status' ||
        msg.event === 'menu:updated'
      ) {
        loadStorefront();
      } else if (msg.event === 'app:update-available') {
        void checkForAppUpdate({ silent: true });
      }
    },
  });

  // Cart Handlers
  const handleConfirmCartItem = (newItem: CartItem) => {
    setCart((prev) => {
      if (editingCartItem) {
        return prev.map((i) => (i.cartKey === editingCartItem.cartKey ? newItem : i));
      }
      const existing = prev.find((i) => i.cartKey === newItem.cartKey);
      if (existing) {
        return prev.map((i) =>
          i.cartKey === newItem.cartKey ? { ...i, quantity: i.quantity + newItem.quantity } : i,
        );
      }
      return [...prev, newItem];
    });
    setEditingCartItem(null);
    setCartOpen(true);
  };

  const handleUpdateQty = (cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.cartKey === cartKey ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0),
    );
  };

  const handleRemoveCartItem = (cartKey: string) => {
    setCart((prev) => prev.filter((i) => i.cartKey !== cartKey));
  };

  const handleEditCartItem = (item: CartItem) => {
    const product = storefront?.products.find((p) => p.id === item.productId);
    if (!product) return;
    setEditingCartItem(item);
    setCustomizingProduct(product);
    setCartOpen(false);
  };

  const handleToggleWishlist = async (productId: number) => {
    if (user) {
      try {
        const res = await apiRequest<{ saved: boolean }>(`/api/auth/wishlist/${productId}`, {
          method: 'POST',
          requireToken: true,
        });
        setWishlistIds((prev) =>
          res.saved ? Array.from(new Set([...prev, productId])) : prev.filter((id) => id !== productId),
        );
        return;
      } catch {
        // fallback below
      }
    }
    setWishlistIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId],
    );
  };

  const handleReorder = (order: OrderRecord) => {
    if (!storefront) return;
    const restored: CartItem[] = [];
    for (const item of order.items) {
      const prod = storefront.products.find((p) => p.id === item.productId && p.isAvailable);
      if (!prod) continue;
      const variant =
        prod.variants.find((v) => v.label === item.historicalVariantLabel && v.isAvailable) ||
        prod.variants.find((v) => v.isAvailable) ||
        prod.variants[0] ||
        null;

      // Match original customizations back to live storefront customization IDs so pricing & kitchen tickets match
      const matchedCustoms: typeof storefront.customizations = [];
      if (item.customizationsJson) {
        try {
          const parsed = JSON.parse(item.customizationsJson) as Array<{
            id?: number;
            groupName?: string;
            optionLabel?: string;
          }>;
          if (Array.isArray(parsed)) {
            for (const saved of parsed) {
              const live = storefront.customizations.find(
                (c) =>
                  c.isAvailable &&
                  (c.productId === null || c.productId === prod.id) &&
                  ((typeof saved.id === 'number' && c.id === saved.id) ||
                    (saved.groupName &&
                      saved.optionLabel &&
                      c.groupName.toLowerCase() === saved.groupName.toLowerCase() &&
                      c.optionLabel.toLowerCase() === saved.optionLabel.toLowerCase())),
              );
              if (live && !matchedCustoms.some((m) => m.id === live.id)) {
                matchedCustoms.push(live);
              }
            }
          }
        } catch {
          // ignore malformed historical JSON
        }
      }

      const matchedIds = matchedCustoms.map((c) => c.id).sort((a, b) => a - b);
      const unitPriceNpr = calculateUnitPriceNpr(
        prod.basePriceNpr,
        variant?.priceDeltaNpr ?? 0,
        matchedCustoms,
      );
      const cartKey = `${prod.id}-${variant?.id ?? 0}-${matchedIds.join(',') || 'plain'}`;

      const existing = restored.find((r) => r.cartKey === cartKey);
      if (existing) {
        existing.quantity += item.quantity;
      } else {
        restored.push({
          cartKey,
          productId: prod.id,
          productName: prod.name,
          productImage: prod.imageUrl,
          variantId: variant?.id ?? null,
          variantLabel: variant?.label ?? 'Regular',
          customizationIds: matchedIds,
          customizationsSummary:
            matchedCustoms.length > 0
              ? matchedCustoms.map((c) => c.optionLabel).join(', ')
              : '',
          unitPriceNpr,
          quantity: item.quantity,
        });
      }
    }
    if (restored.length > 0) {
      setCart(restored);
      setCartOpen(true);
    }
  };

  const handleOrderSynced = useCallback((synced: OrderRecord) => {
    setTrackedOrder(synced);
    setRecentOrders((prev) => {
      if (!prev.some((r) => r.orderNumber === synced.orderNumber)) {
        return prev;
      }
      const next = upsertRecentOrderList(prev, {
        orderNumber: synced.orderNumber,
        customerPhone: synced.customerPhone,
        grandTotalNpr: synced.grandTotalNpr,
        status: synced.status,
        placedAt: synced.createdAt || new Date().toISOString(),
      });
      saveRecentOrdersToStorage(next);
      return next;
    });
  }, []);

  const navigate = (nextView: AppView, catSlug?: string) => {
    if (catSlug !== undefined) setMenuCategorySlug(catSlug);
    setView(nextView);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cartCount = cart.reduce((s, i) => s + i.quantity, 0);
  const cartSubtotalNpr = cart.reduce((s, i) => s + i.unitPriceNpr * i.quantity, 0);
  const latestActiveRecentOrder =
    recentOrders.find(
      (r) =>
        isRecentOrderWithinHours(r.placedAt, 6) &&
        !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(r.status),
    ) || null;
  const promoText = storefront?.settings['promo_banner_text'];
  const showPromo =
    !promoDismissed &&
    storefront?.settings['promo_banner_active'] === 'true' &&
    Boolean(promoText) &&
    view !== 'admin' &&
    view !== 'delivery';

  const whatsappNum = (storefront?.settings['whatsapp_number'] || '9779801151000').replace(/\D/g, '');

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F4] text-[#231710]">
      {/* Slim Dismissible Promo Banner (<= 36px) */}
      {showPromo && (
        <div className="bg-[#2D5A3D] text-white text-xs px-4 py-2 flex items-center justify-center gap-3 no-print">
          <p className="truncate">{promoText}</p>
          <button
            type="button"
            aria-label="Dismiss announcement"
            onClick={() => setPromoDismissed(true)}
            className="text-white/80 hover:text-white shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Top Navigation Bar — Strictly 3 Zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-[#FAF8F4]/95 backdrop-blur-sm border-b border-[#E6DEC8] no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => navigate('home')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <SiyaChiyaLogo className="w-7 h-7 shrink-0" />
            <span className="font-serif text-xl font-bold tracking-tight text-[#231710] whitespace-nowrap shrink-0">
              Siya Chiya
            </span>
          </button>

          {/* Zone 2: 5 clean single-line navigation links */}
          <nav aria-label="Primary Navigation" className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5C4B3E]">
            {(
              [
                ['home', t('navHome', lang)],
                ['menu', t('navMenu', lang)],
                ['track', t('navTrack', lang)],
                ['contact', t('navContact', lang)],
                ['account', user ? user.fullName.split(' ')[0] : t('navAccount', lang)],
              ] as Array<[AppView, string]>
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => navigate(v, v === 'menu' ? 'all' : undefined)}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                  view === v
                    ? 'text-[#231710] border-[#2D5A3D]'
                    : 'border-transparent hover:text-[#231710] hover:border-[#D4C7B4]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary Action (Order Bag) + mobile menu toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={`Open Order Bag, ${cartCount} items`}
              className="px-4 py-2 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>{t('orderBag', lang)}</span>
              <span className="font-mono tabular-nums bg-white/20 px-1.5 py-0.5 rounded text-[11px]">
                {cartCount}
              </span>
            </button>

            <button
              type="button"
              aria-label="Toggle mobile menu"
              onClick={() => setMobileMenuOpen((o) => !o)}
              className="md:hidden p-2 rounded-lg text-[#3B2314] hover:bg-[#EFE8DC]"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile Navigation"
            className="md:hidden border-t border-[#E6DEC8] bg-white px-4 py-3 flex flex-col gap-1"
          >
            {(
              [
                ['home', t('navHome', lang)],
                ['menu', t('navMenu', lang)],
                ['track', t('navTrack', lang)],
                ['contact', t('navContact', lang)],
                ['account', user ? `Account (${user.fullName})` : t('navAccount', lang)],
                ['admin', 'Admin Dashboard'],
                ['delivery', 'Delivery Portal'],
              ] as Array<[AppView, string]>
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => navigate(v)}
                className={`px-3 py-2.5 rounded-lg text-left text-sm font-medium ${
                  view === v ? 'bg-[#EFE8DC] text-[#231710]' : 'text-[#5C4B3E]'
                }`}
              >
                {label}
              </button>
            ))}
            <div className="pt-2 mt-1 border-t border-[#EFE8DC] flex items-center justify-between gap-2">
              <span className="text-xs text-[#6B584B]">Language / भाषा</span>
              <div className="inline-flex p-0.5 rounded-lg bg-[#EFE8DC] text-xs">
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-2.5 py-1 rounded-md ${lang === 'en' ? 'bg-white text-[#231710] font-semibold' : 'text-[#5C4B3E]'}`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setLang('ne')}
                  className={`px-2.5 py-1 rounded-md ${lang === 'ne' ? 'bg-white text-[#231710] font-semibold' : 'text-[#5C4B3E]'}`}
                >
                  नेपाली
                </button>
              </div>
            </div>
            <PWAInstallButton variant="drawer" />
          </nav>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {loadError && !storefront ? (
          <div className="max-w-lg mx-auto px-4 py-20 text-center space-y-4">
            <h1 className="text-2xl font-semibold text-[#231710]">Unable to Load Siya Chiya</h1>
            <p className="text-sm text-[#6B584B]">{loadError}</p>
            <button
              type="button"
              onClick={loadStorefront}
              className="px-5 py-2.5 rounded-lg bg-[#2D5A3D] text-white text-sm font-semibold"
            >
              Retry Connection
            </button>
          </div>
        ) : !storefront ? (
          <div className="max-w-7xl mx-auto px-4 py-20 text-center text-sm text-[#6B584B]">
            Loading menu...
          </div>
        ) : (
          <>
            {view === 'home' && (
              <HomeView
                storefront={storefront}
                lang={lang}
                wishlistIds={wishlistIds}
                latestRecentOrder={latestActiveRecentOrder}
                onToggleWishlist={handleToggleWishlist}
                onSelectProduct={(p) => {
                  setEditingCartItem(null);
                  setCustomizingProduct(p);
                }}
                onGoMenu={(slug) => navigate('menu', slug || 'all')}
                onGoContact={() => navigate('contact')}
                onGoAccount={() => navigate('account')}
                onTrackRecentOrder={(rec) => {
                  setQuickLookupTarget(rec);
                  navigate('track');
                }}
              />
            )}

            {view === 'menu' && (
              <MenuView
                storefront={storefront}
                lang={lang}
                initialCategorySlug={menuCategorySlug}
                wishlistIds={wishlistIds}
                onToggleWishlist={handleToggleWishlist}
                onSelectProduct={(p) => {
                  setEditingCartItem(null);
                  setCustomizingProduct(p);
                }}
              />
            )}

            {view === 'checkout' && (
              <CheckoutView
                items={cart}
                products={storefront.products}
                zones={storefront.deliveryZones}
                selectedZoneId={selectedZoneId}
                onSelectZone={setSelectedZoneId}
                appliedCoupon={appliedCoupon}
                paymentGateways={storefront.paymentGateways}
                settings={storefront.settings}
                loyaltyPoints={loyaltyPoints}
                user={user}
                savedAddresses={savedAddresses}
                lang={lang}
                onBackToMenu={() => navigate('menu')}
                onOrderSuccess={(order, paymentAction) => {
                  setTrackedOrder(order);
                  setTrackedPaymentAction(paymentAction);
                  setRecentOrders((prev) => {
                    const next = upsertRecentOrderList(prev, {
                      orderNumber: order.orderNumber,
                      customerPhone: order.customerPhone,
                      grandTotalNpr: order.grandTotalNpr,
                      status: order.status,
                      placedAt: order.createdAt || new Date().toISOString(),
                    });
                    saveRecentOrdersToStorage(next);
                    return next;
                  });
                  setCart([]);
                  setAppliedCoupon(null);
                  if (user) refreshAuthMe();
                  navigate('track');
                }}
              />
            )}

            {view === 'track' && (
              <OrderTrackView
                initialOrder={trackedOrder}
                initialPaymentAction={trackedPaymentAction}
                paymentGateways={storefront.paymentGateways}
                settings={storefront.settings}
                recentOrders={recentOrders}
                quickLookupTarget={quickLookupTarget}
                user={user}
                lang={lang}
                onOrderSynced={handleOrderSynced}
                onOrderCancelled={() => {
                  if (user) refreshAuthMe();
                }}
              />
            )}

            {view === 'account' && (
              <AccountView
                user={user}
                loyaltyPoints={loyaltyPoints}
                addresses={savedAddresses}
                wishlistIds={wishlistIds}
                notifications={notifications}
                products={storefront.products}
                zones={storefront.deliveryZones}
                lang={lang}
                onAuthChanged={refreshAuthMe}
                onSelectProduct={(p) => {
                  setEditingCartItem(null);
                  setCustomizingProduct(p);
                }}
                onTrackOrder={(ord) => {
                  setTrackedOrder(ord);
                  setTrackedPaymentAction(null);
                  navigate('track');
                }}
                onReorder={handleReorder}
                onOpenAdmin={() => navigate('admin')}
                onOpenDelivery={() => navigate('delivery')}
                onRefreshStorefront={loadStorefront}
              />
            )}

            {view === 'contact' && (
              <ContactView
                settings={storefront.settings}
                zones={storefront.deliveryZones}
                lang={lang}
              />
            )}

            {view === 'admin' && (
              <AdminDashboardView
                user={user}
                onAuthChanged={refreshAuthMe}
                onStorefrontChanged={loadStorefront}
              />
            )}

            {view === 'delivery' && (
              <DeliveryDashboardView user={user} onAuthChanged={refreshAuthMe} />
            )}
          </>
        )}
      </main>

      {/* Clean Footer with Language Switcher & Staff Portals */}
      <footer
        className={`bg-[#231710] text-[#E6DEC8] border-t border-[#3B2314] no-print ${
          view !== 'admin' && view !== 'delivery' ? 'pb-20 md:pb-0' : ''
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 md:grid-cols-4 gap-8 text-sm">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <SiyaChiyaLogo className="w-7 h-7" />
              <span className="font-serif text-lg font-semibold text-white">Siya Chiya</span>
            </div>
            <p className="text-xs text-[#C2B4A5] leading-relaxed">
              Tea, coffee, and bakery snacks delivered in Birgunj, Parsa, Nepal.
            </p>
            <div className="inline-flex p-0.5 rounded-lg bg-white/10 text-xs">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2.5 py-1 rounded-md ${lang === 'en' ? 'bg-white text-[#231710] font-semibold' : 'text-[#E6DEC8]'}`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLang('ne')}
                className={`px-2.5 py-1 rounded-md ${lang === 'ne' ? 'bg-white text-[#231710] font-semibold' : 'text-[#E6DEC8]'}`}
              >
                नेपाली
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <PWAInstallButton variant="footer" />
              <button
                type="button"
                onClick={() => {
                  void checkForAppUpdate({ silent: false });
                }}
                className="mt-3 px-3 py-2 rounded-lg border border-white/20 hover:bg-white/10 text-[#E6DEC8] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t('checkForUpdates', lang)} (v{CURRENT_APP_VERSION})
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-white">{t('footerExplore', lang)}</p>
            <ul className="space-y-1.5 text-xs text-[#C2B4A5]">
              <li><button type="button" onClick={() => navigate('menu', 'all')} className="hover:text-white">{t('exploreMenu', lang)}</button></li>
              <li><button type="button" onClick={() => navigate('menu', 'combos-office')} className="hover:text-white">{t('combosAndOffice', lang)}</button></li>
              <li><button type="button" onClick={() => navigate('track')} className="hover:text-white">{t('navTrack', lang)}</button></li>
              <li><button type="button" onClick={() => navigate('contact')} className="hover:text-white">{t('contactHeading', lang)}</button></li>
            </ul>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-white">{t('footerContact', lang)}</p>
            <p className="text-xs text-[#C2B4A5]">{storefront?.settings['shop_address'] || 'Adarsh Nagar, Birgunj, Parsa'}</p>
            <p className="text-xs text-[#C2B4A5]">{storefront?.settings['opening_hours'] || 'Daily: 6:00 AM – 9:30 PM'}</p>
            {storefront?.settings['contact_phone'] && (
              <a href={`tel:${storefront.settings['contact_phone']}`} className="block text-xs font-mono text-[#F4D5A6] hover:underline">
                {storefront.settings['contact_phone']}
              </a>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-white">{t('footerPortals', lang)}</p>
            <ul className="space-y-1.5 text-xs text-[#C2B4A5]">
              <li>
                <button type="button" onClick={() => navigate('admin')} className="hover:text-white">
                  Admin Dashboard
                </button>
              </li>
              <li>
                <button type="button" onClick={() => navigate('delivery')} className="hover:text-white">
                  Delivery Partner Portal
                </button>
              </li>
              {storefront?.settings['facebook_url'] && (
                <li>
                  <a href={storefront.settings['facebook_url']} target="_blank" rel="noreferrer" className="hover:text-white">
                    Facebook
                  </a>
                </li>
              )}
              {storefront?.settings['instagram_url'] && (
                <li>
                  <a href={storefront.settings['instagram_url']} target="_blank" rel="noreferrer" className="hover:text-white">
                    Instagram
                  </a>
                </li>
              )}
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10 py-4 text-center text-xs text-[#9C8D7E]">
          © {new Date().getFullYear()} Siya Chiya · Birgunj, Parsa, Madhesh Province, Nepal · All prices in NPR (Rs.)
        </div>
      </footer>

      {/* Floating WhatsApp Support Button (storefront views only) */}
      {view !== 'admin' && view !== 'delivery' && (
        <a
          href={`https://wa.me/${whatsappNum}?text=${encodeURIComponent('Namaste Siya Chiya! I would like to order tea in Birgunj.')}`}
          target="_blank"
          rel="noreferrer"
          aria-label="Order or chat on WhatsApp"
          className={`fixed right-5 z-30 w-12 h-12 rounded-full bg-[#25D366] hover:bg-[#1EBE5D] text-white shadow-lg flex items-center justify-center transition-transform hover:scale-105 no-print ${
            cartCount > 0 ? 'bottom-36 md:bottom-5' : 'bottom-20 md:bottom-5'
          }`}
        >
          <MessageCircle className="w-6 h-6" />
        </a>
      )}

      {/* Mobile Sticky View Bag Bar & Native Bottom Navigation */}
      <MobileFloatingBagBar
        activeView={view}
        itemCount={cartCount}
        subtotalNpr={cartSubtotalNpr}
        lang={lang}
        onOpenBag={() => setCartOpen(true)}
      />
      <MobileBottomNav
        activeView={view}
        lang={lang}
        hasActiveRecentOrder={Boolean(latestActiveRecentOrder)}
        onNavigate={(nextView) => navigate(nextView, nextView === 'menu' ? 'all' : undefined)}
      />

      {/* Customization Modal */}
      {customizingProduct && storefront && (
        <ProductCustomizeModal
          product={customizingProduct}
          customizations={storefront.customizations}
          lang={lang}
          initialItem={editingCartItem}
          onClose={() => {
            setCustomizingProduct(null);
            setEditingCartItem(null);
          }}
          onConfirm={handleConfirmCartItem}
        />
      )}

      {/* Slide-Over Cart Drawer */}
      {storefront && (
        <CartDrawer
          open={cartOpen}
          items={cart}
          zones={storefront.deliveryZones}
          selectedZoneId={selectedZoneId}
          onSelectZone={setSelectedZoneId}
          appliedCoupon={appliedCoupon}
          onApplyCoupon={setAppliedCoupon}
          customerPhone={user?.phone || ''}
          lang={lang}
          onClose={() => setCartOpen(false)}
          onUpdateQty={handleUpdateQty}
          onRemoveItem={handleRemoveCartItem}
          onEditItem={handleEditCartItem}
          onProceedCheckout={() => {
            setCartOpen(false);
            navigate('checkout');
          }}
          onContinueShopping={() => {
            setCartOpen(false);
            navigate('menu');
          }}
        />
      )}

      <OfflineIndicator />
      <PWAUpdateBanner lang={lang} />
    </div>
  );
}
