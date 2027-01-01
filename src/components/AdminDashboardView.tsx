import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  BarChart3,
  BellRing,
  Box,
  CalendarClock,
  Coffee,
  LayoutDashboard,
  LogOut,
  MapPin,
  MessageCircle,
  PlusCircle,
  Printer,
  RefreshCw,
  Settings,
  ShoppingBag,
  Tag,
  Users,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wallet,
} from 'lucide-react';
import type { AuthUser, DeliveryZone, OrderRecord, Product, ProductCategory } from '../types';
import { formatNpr, type OrderStatus, type PaymentStatus, type ShopStatus } from '../utils/pricing';
import { getUnacknowledgedPendingIds } from '../utils/shopOps';
import { apiRequest, setMemorySessionToken } from '../lib/api';
import { logOutFirebase, signInWithGoogle } from '../lib/firebase';
import {
  playOrderRingAlarm,
  showBrowserNotification,
  useLiveEvents,
} from '../hooks/useLiveEvents';
import { ThermalReceiptModal } from './ThermalReceiptModal';
import {
  AdminCouponsPanel,
  AdminDeliveryPanel,
  AdminProductsPanel,
  type AdminCoupon,
  type AdminRider,
} from './admin/AdminCatalogPanels';
import {
  AdminInventoryPanel,
  AdminReportsPanel,
  AdminSettingsPanel,
  type InventoryItem,
} from './admin/AdminInventoryReportsPanels';
import {
  AdminCodSettlementPanel,
  AdminKitchenQueuePanel,
  AdminSubscriptionsPanel,
  buildWhatsAppOrderLink,
} from './admin/AdminOperationsPanels';
import { AdminPayrollPanel } from './admin/AdminPayrollPanel';
import { AdminQuickOrderPanel } from './admin/AdminQuickOrderPanel';

type AdminTab =
  | 'overview'
  | 'quickOrder'
  | 'kitchen'
  | 'orders'
  | 'subscriptions'
  | 'cod'
  | 'payroll'
  | 'products'
  | 'delivery'
  | 'coupons'
  | 'inventory'
  | 'customers'
  | 'reports'
  | 'settings';

interface AdminOrder extends OrderRecord {
  assignment?: {
    deliveryPersonnelId: number;
    riderName: string;
    riderPhone: string;
    status: string;
  } | null;
}

interface AdminCustomer {
  id: number;
  fullName: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  loyaltyPoints: number;
  orderCount: number;
  totalSpentNpr: number;
  createdAt: string;
}

interface AdminDashboardViewProps {
  user: AuthUser | null;
  onAuthChanged: () => Promise<void>;
  onStorefrontChanged: () => Promise<void>;
}

export function AdminDashboardView({
  user,
  onAuthChanged,
  onStorefrontChanged,
}: AdminDashboardViewProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [adminStatus, setAdminStatus] = useState<{ hasEnvPasscode: boolean; hasClaimedAdmin: boolean } | null>(null);
  const [claimName, setClaimName] = useState('Siya Chiya Owner');
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // Admin datasets
  const [overview, setOverview] = useState<{
    stats: Record<string, number>;
    bestSellingProducts: Array<{ name: string; quantity: number; revenueNpr: number }>;
    lowStockItems: InventoryItem[];
    notifications: Array<{ id: number; title: string; message: string; createdAt: string }>;
  } | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');
  const [printState, setPrintState] = useState<{ order: OrderRecord; mode: 'kot' | 'bill' } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [acknowledgedPendingIds, setAcknowledgedPendingIds] = useState<Set<number>>(() => new Set());
  const [shopStatus, setShopStatus] = useState<ShopStatus>('OPEN');
  const [shopSettings, setShopSettings] = useState<Record<string, string>>({});
  const [liveTick, setLiveTick] = useState(0);

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [riders, setRiders] = useState<AdminRider[]>([]);
  const [coupons, setCoupons] = useState<AdminCoupon[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [customers, setCustomers] = useState<AdminCustomer[]>([]);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = user?.role === 'ADMIN';

  useEffect(() => {
    if (isAdmin) return;
    apiRequest<{ hasEnvPasscode: boolean; hasClaimedAdmin: boolean }>('/api/auth/admin-status')
      .then(setAdminStatus)
      .catch(() => {});
  }, [isAdmin]);

  const loadAll = useCallback(async () => {
    if (!isAdmin) return;
    setError(null);
    try {
      const [ov, ord, prod, deliv, coup, inv, cust, setRes] = await Promise.all([
        apiRequest<typeof overview>('/api/admin/overview', { requireToken: true }),
        apiRequest<{ orders: AdminOrder[] }>('/api/admin/orders', { requireToken: true }),
        apiRequest<{ products: Product[]; categories: ProductCategory[] }>('/api/admin/products', {
          requireToken: true,
        }),
        apiRequest<{ zones: DeliveryZone[]; riders: AdminRider[] }>('/api/admin/delivery', {
          requireToken: true,
        }),
        apiRequest<{ coupons: AdminCoupon[] }>('/api/admin/coupons', { requireToken: true }),
        apiRequest<{ items: InventoryItem[] }>('/api/admin/inventory', { requireToken: true }),
        apiRequest<{ customers: AdminCustomer[] }>('/api/admin/customers', { requireToken: true }),
        apiRequest<{ settings: Record<string, string> }>('/api/admin/settings', { requireToken: true }),
      ]);
      setOverview(ov);
      setOrders(ord.orders);
      setProducts(prod.products);
      setCategories(prod.categories);
      setZones(deliv.zones);
      setRiders(deliv.riders);
      setCoupons(coup.coupons);
      setInventoryItems(inv.items);
      setCustomers(cust.customers);
      setShopSettings(setRes.settings);
      const rawStatus = (setRes.settings['shop_status'] || 'OPEN').toUpperCase();
      setShopStatus(rawStatus === 'CLOSED' ? 'CLOSED' : rawStatus === 'BUSY' ? 'BUSY' : 'OPEN');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin operations data.');
    }
  }, [isAdmin]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const unacknowledgedPendingIds = getUnacknowledgedPendingIds(orders, acknowledgedPendingIds);
  const ringingOrders = orders.filter((o) => unacknowledgedPendingIds.includes(o.id));

  // Repeat loud shop-bell ring every 5 seconds while unaccepted online orders are waiting
  useEffect(() => {
    if (!isAdmin || !soundEnabled || unacknowledgedPendingIds.length === 0) return;
    playOrderRingAlarm();
    const timer = setInterval(() => {
      playOrderRingAlarm();
    }, 5000);
    return () => clearInterval(timer);
  }, [isAdmin, soundEnabled, unacknowledgedPendingIds.length]);

  const handleSilenceAlarm = () => {
    setAcknowledgedPendingIds((prev) => {
      const next = new Set(prev);
      for (const id of unacknowledgedPendingIds) next.add(id);
      return next;
    });
  };

  // Real-time Admin SSE stream: loud ring alarm + browser notification + auto-refresh
  useLiveEvents({
    channel: 'admin',
    enabled: isAdmin,
    onEvent: (msg) => {
      if (msg.event === 'order:created') {
        if (soundEnabled) playOrderRingAlarm();
        const ordNo = typeof msg.data.orderNumber === 'string' ? msg.data.orderNumber : 'New Order';
        const cust = typeof msg.data.customerName === 'string' ? msg.data.customerName : 'Birgunj Customer';
        showBrowserNotification(`New Siya Chiya Order · ${ordNo}`, `Placed by ${cust}`);
        loadAll();
        setLiveTick((t) => t + 1);
      } else if (
        ['order:updated', 'subscription:updated', 'cod:settled', 'payroll:updated', 'shop:status', 'menu:updated'].includes(
          msg.event,
        )
      ) {
        loadAll();
        setLiveTick((t) => t + 1);
      }
    },
  });

  const handleQuickShopStatus = async (nextStatus: ShopStatus) => {
    setShopStatus(nextStatus);
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        requireToken: true,
        body: JSON.stringify({ shop_status: nextStatus }),
      });
      await onStorefrontChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update shop status.');
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/auth/admin-claim', {
        method: 'POST',
        body: JSON.stringify({ fullName: claimName, password: passcode }),
      });
      setMemorySessionToken(res.token);
      setPasscode('');
      await onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/auth/admin-login', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      setMemorySessionToken(res.token);
      setPasscode('');
      await onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Incorrect admin password.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleOwnerGoogle = async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signInWithGoogle();
      setMemorySessionToken(null);
      await onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  if (!isAdmin) {
    const needsFirstRunSetup =
      adminStatus !== null && !adminStatus.hasEnvPasscode && !adminStatus.hasClaimedAdmin;

    return (
      <div className="max-w-md mx-auto px-4 py-14">
        <div className="bg-white rounded-xl border border-[#E6DEC8] p-6 sm:p-8 space-y-5">
          <div>
            <p className="text-xs text-[#6B584B]">Siya Chiya Birgunj · Restricted Access</p>
            <h1 className="text-2xl font-semibold text-[#231710] mt-1">
              {needsFirstRunSetup ? 'First-Run Admin Setup' : 'Admin Dashboard Sign In'}
            </h1>
            <p className="text-xs text-[#6B584B] mt-1">
              {needsFirstRunSetup
                ? 'Choose a strong owner password (min 8 characters) to claim the Siya Chiya Admin Console, or sign in with the shop owner Google account.'
                : 'Sign in with the owner Google account or your admin password.'}
            </p>
          </div>

          <button
            type="button"
            disabled={authBusy}
            onClick={handleOwnerGoogle}
            className="w-full py-2.5 px-4 rounded-lg border border-[#D8CCB8] bg-[#FAF8F4] hover:bg-[#EFE8DC] text-sm font-semibold text-[#231710]"
          >
            Sign In with Owner Google Account
          </button>

          <div className="flex items-center gap-3 text-xs text-[#8B7564]">
            <div className="flex-1 h-px bg-[#E6DEC8]" />
            <span>or admin password</span>
            <div className="flex-1 h-px bg-[#E6DEC8]" />
          </div>

          <form onSubmit={needsFirstRunSetup ? handleClaimAdmin : handleAdminLogin} className="space-y-4">
            {needsFirstRunSetup && (
              <div>
                <label htmlFor="admin-name" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Owner Name
                </label>
                <input
                  id="admin-name"
                  type="text"
                  required
                  value={claimName}
                  onChange={(e) => setClaimName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
            )}
            <div>
              <label htmlFor="admin-pass" className="block text-xs font-medium text-[#4A3B31] mb-1">
                {needsFirstRunSetup ? 'Create Admin Password (min 8 chars)' : 'Admin Password'}
              </label>
              <input
                id="admin-pass"
                type="password"
                required
                minLength={needsFirstRunSetup ? 8 : 1}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
            </div>
            {authError && (
              <p role="alert" className="text-xs text-[#9E3A2F] bg-[#FDF2F0] p-3 rounded-lg border border-[#E6BDB7]">
                {authError}
              </p>
            )}
            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-2.5 rounded-lg bg-[#3B2314] hover:bg-[#231710] text-white text-sm font-semibold"
            >
              {authBusy
                ? 'Verifying...'
                : needsFirstRunSetup
                  ? 'Claim Admin Console'
                  : 'Enter Admin Console'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const handleOrderStatus = async (orderId: number, status: OrderStatus) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        requireToken: true,
        body: JSON.stringify({ status }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const handleAssignRider = async (orderId: number, deliveryPersonnelId: number) => {
    if (!deliveryPersonnelId) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/orders/${orderId}/assign`, {
        method: 'POST',
        requireToken: true,
        body: JSON.stringify({ deliveryPersonnelId }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to assign delivery rider.');
    }
  };

  const handlePaymentStatus = async (orderId: number, paymentStatus: PaymentStatus) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/orders/${orderId}/payment-status`, {
        method: 'PATCH',
        requireToken: true,
        body: JSON.stringify({ paymentStatus }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update payment status.');
    }
  };

  const handleToggleCustomer = async (c: AdminCustomer) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/customers/${c.id}`, {
        method: 'PATCH',
        requireToken: true,
        body: JSON.stringify({ isActive: !c.isActive }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update customer account status.');
    }
  };

  const handleAdminSignOut = async () => {
    setMemorySessionToken(null);
    await logOutFirebase().catch(() => {});
    await onAuthChanged();
  };

  const filteredOrders = orders.filter((o) => {
    if (orderStatusFilter !== 'ALL' && o.status !== orderStatusFilter) return false;
    if (orderSearch.trim()) {
      const q = orderSearch.trim().toLowerCase();
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const activeKitchenCount = orders.filter((o) =>
    ['ORDER_PLACED', 'ORDER_CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP'].includes(o.status),
  ).length;

  const NAV_ITEMS: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'quickOrder', label: 'New Phone / Shop Order', icon: PlusCircle },
    { id: 'kitchen', label: `Kitchen Queue (${activeKitchenCount})`, icon: UtensilsCrossed },
    { id: 'orders', label: `Orders (${orders.length})`, icon: ShoppingBag },
    { id: 'cod', label: 'COD & Daily Cash', icon: Banknote },
    { id: 'payroll', label: 'Salary & Commission', icon: Wallet },
    { id: 'products', label: 'Products & Menu', icon: Coffee },
    { id: 'delivery', label: 'Birgunj Delivery', icon: MapPin },
    { id: 'subscriptions', label: 'Subscriptions', icon: CalendarClock },
    { id: 'coupons', label: 'Coupons', icon: Tag },
    { id: 'inventory', label: 'Inventory', icon: Box },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* 80mm Thermal KOT & Bill Print Modal */}
      {printState && (
        <ThermalReceiptModal
          order={printState.order}
          initialMode={printState.mode}
          shopAddress={shopSettings['shop_address']}
          shopPhone={shopSettings['contact_phone']}
          onClose={() => setPrintState(null)}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Sidebar Navigation */}
        <aside className="lg:col-span-3 bg-white rounded-xl border border-[#E6DEC8] p-4 space-y-1 no-print">
          <div className="px-3 py-2 border-b border-[#EFE8DC] mb-2">
            <p className="text-xs text-[#6B584B]">Siya Chiya Admin</p>
            <p className="font-serif text-base font-semibold text-[#231710]">{user.fullName}</p>
          </div>
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`w-full px-3 py-2.5 rounded-lg text-left text-xs font-medium flex items-center gap-2.5 transition-colors ${
                tab === id
                  ? 'bg-[#3B2314] text-white'
                  : 'text-[#4A3B31] hover:bg-[#FAF8F4]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
          <div className="pt-2 mt-2 border-t border-[#EFE8DC]">
            <button
              type="button"
              onClick={handleAdminSignOut}
              className="w-full px-3 py-2.5 rounded-lg text-left text-xs font-medium text-[#9E3A2F] hover:bg-[#FDF2F0] flex items-center gap-2.5 transition-colors"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Main Workspace */}
        <section className="lg:col-span-9 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 no-print">
            <div>
              <p className="text-xs text-[#6B584B]">Admin / {NAV_ITEMS.find((n) => n.id === tab)?.label}</p>
              <h1 className="text-2xl font-semibold text-[#231710] mt-0.5">
                {NAV_ITEMS.find((n) => n.id === tab)?.label}
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTab('quickOrder')}
                className="px-3 py-1.5 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                + Shop Order
              </button>

              {/* Global New-Order Bell Alarm Switch & Test Button */}
              <div className="inline-flex rounded-lg border border-[#D8CCB8] bg-white overflow-hidden text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setSoundEnabled((prev) => {
                      const next = !prev;
                      if (next) playOrderRingAlarm();
                      return next;
                    });
                  }}
                  className={`px-2.5 py-1.5 inline-flex items-center gap-1.5 ${
                    soundEnabled ? 'bg-[#EAF4EE] text-[#2D5A3D]' : 'text-[#6B584B]'
                  }`}
                >
                  {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  Bell {soundEnabled ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => playOrderRingAlarm()}
                  title="Test Order Ring Bell"
                  className="px-2 py-1.5 border-l border-[#E6DEC8] text-[#4A3B31] hover:bg-[#FAF8F4]"
                >
                  Test
                </button>
              </div>

              {/* Quick Shop Open / Busy / Closed Switch */}
              <div className="inline-flex p-0.5 rounded-lg bg-[#EFE8DC] border border-[#DFD4C2] text-xs font-semibold">
                {(
                  [
                    ['OPEN', 'Open', 'bg-[#2D5A3D] text-white'],
                    ['BUSY', 'Busy +15m', 'bg-[#B25400] text-white'],
                    ['CLOSED', 'Closed', 'bg-[#9E3A2F] text-white'],
                  ] as Array<[ShopStatus, string, string]>
                ).map(([s, label, activeCls]) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => handleQuickShopStatus(s)}
                    className={`px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                      shopStatus === s ? activeCls : 'text-[#5C4B3E] hover:text-[#231710]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={loadAll}
                className="px-3 py-1.5 rounded-lg border border-[#D8CCB8] bg-white text-xs font-semibold text-[#231710] inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>
          </div>

          {/* Incoming Online Order Ringing Alert Banner */}
          {ringingOrders.length > 0 && (
            <div
              role="alert"
              className="rounded-xl bg-[#FDF2E6] border-2 border-[#D9822B] p-4 flex flex-wrap items-center justify-between gap-3 no-print"
            >
              <div className="flex items-start gap-3">
                <BellRing className="w-5 h-5 text-[#B25400] mt-0.5 shrink-0 animate-bounce" />
                <div className="text-xs">
                  <p className="font-semibold text-[#7A3800] text-sm">
                    {ringingOrders.length} New Online Order{ringingOrders.length > 1 ? 's' : ''} Waiting!
                  </p>
                  <p className="text-[#6D471D] mt-0.5">
                    {ringingOrders[0].orderNumber} · {ringingOrders[0].customerName} ·{' '}
                    <span className="font-mono font-semibold">{formatNpr(ringingOrders[0].grandTotalNpr)}</span>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleOrderStatus(ringingOrders[0].id, 'ORDER_CONFIRMED')}
                  className="px-3.5 py-2 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold"
                >
                  Accept {ringingOrders[0].orderNumber}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('orders')}
                  className="px-3 py-2 rounded-lg bg-white border border-[#D8CCB8] text-[#231710] text-xs font-semibold"
                >
                  View Orders
                </button>
                <button
                  type="button"
                  onClick={handleSilenceAlarm}
                  className="px-3 py-2 rounded-lg border border-[#D9822B] text-[#7A3800] text-xs font-semibold hover:bg-white/60"
                >
                  Silence Bell
                </button>
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="p-3.5 rounded-lg bg-[#FDF2F0] border border-[#E6BDB7] text-xs text-[#9E3A2F]">
              {error}
            </div>
          )}

          {/* OVERVIEW */}
          {tab === 'overview' && overview && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  ['Today Revenue', formatNpr(overview.stats.todayRevenue || 0)],
                  ['Monthly Revenue', formatNpr(overview.stats.monthlyRevenue || 0)],
                  ['Total Orders', String(overview.stats.totalOrders || 0)],
                  ['Today Orders', String(overview.stats.todayOrders || 0)],
                  ['Pending Orders', String(overview.stats.pendingOrders || 0)],
                  ['Completed Orders', String(overview.stats.completedOrders || 0)],
                  ['Cancelled Orders', String(overview.stats.cancelledOrders || 0)],
                  ['Registered Customers', String(overview.stats.totalCustomers || 0)],
                ].map(([label, val]) => (
                  <div key={label} className="bg-white rounded-xl border border-[#E6DEC8] p-4">
                    <p className="text-xs text-[#6B584B]">{label}</p>
                    <p className="font-mono tabular-nums text-xl font-semibold text-[#231710] mt-1">{val}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-white rounded-xl border border-[#E6DEC8] p-5">
                  <h2 className="font-sans text-sm font-semibold text-[#231710] mb-3">
                    Best-Selling Products
                  </h2>
                  {overview.bestSellingProducts.length === 0 ? (
                    <p className="text-xs text-[#6B584B]">Best-sellers will appear automatically as customer orders come in.</p>
                  ) : (
                    <table className="w-full text-xs">
                      <tbody className="divide-y divide-[#F4EFE6]">
                        {overview.bestSellingProducts.map((p) => (
                          <tr key={p.name}>
                            <td className="py-2 font-medium text-[#231710]">{p.name}</td>
                            <td className="py-2 text-right font-mono tabular-nums">{p.quantity} sold</td>
                            <td className="py-2 text-right font-mono tabular-nums font-semibold">
                              {formatNpr(p.revenueNpr)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                <div className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-4">
                  <div>
                    <h2 className="font-sans text-sm font-semibold text-[#231710] mb-2">
                      Low-Stock Alerts
                    </h2>
                    {overview.lowStockItems.length === 0 ? (
                      <p className="text-xs text-[#2D5A3D]">All tea leaves, dairy, spices, and cups are above alert thresholds.</p>
                    ) : (
                      <ul className="space-y-1.5 text-xs text-[#9E3A2F]">
                        {overview.lowStockItems.map((i) => (
                          <li key={i.id} className="flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            {i.name}: {i.currentStock} {i.unit} remaining
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="pt-3 border-t border-[#EFE8DC]">
                    <h3 className="font-sans text-sm font-semibold text-[#231710] mb-2">Recent Alerts</h3>
                    {overview.notifications.length === 0 ? (
                      <p className="text-xs text-[#6B584B]">No alerts yet.</p>
                    ) : (
                      <ul className="space-y-2 text-xs">
                        {overview.notifications.slice(0, 5).map((n) => (
                          <li key={n.id}>
                            <p className="font-medium text-[#231710]">{n.title}</p>
                            <p className="text-[#6B584B]">{n.message}</p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ORDERS */}
          {tab === 'orders' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="search"
                  value={orderSearch}
                  onChange={(e) => setOrderSearch(e.target.value)}
                  placeholder="Search by Order ID, customer name, or mobile..."
                  className="flex-1 min-w-[220px] px-3.5 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-white"
                />
                <select
                  value={orderStatusFilter}
                  onChange={(e) => setOrderStatusFilter(e.target.value)}
                  className="px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-white"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="ORDER_PLACED">Order Placed</option>
                  <option value="ORDER_CONFIRMED">Confirmed</option>
                  <option value="PREPARING">Preparing</option>
                  <option value="READY_FOR_PICKUP">Ready for Pickup</option>
                  <option value="OUT_FOR_DELIVERY">Out for Delivery</option>
                  <option value="DELIVERED">Delivered</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </div>

              {filteredOrders.length === 0 ? (
                <div className="bg-white rounded-xl border border-[#E6DEC8] p-10 text-center text-sm text-[#6B584B]">
                  No matching orders found.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredOrders.map((o) => (
                    <div key={o.id} className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-mono text-sm font-semibold text-[#231710]">{o.orderNumber}</p>
                          <p className="text-xs text-[#6B584B]">
                            {o.customerName} · {o.customerPhone} · {o.zoneName} ({o.areaTole})
                          </p>
                          <p className="text-xs text-[#8B7564] mt-0.5">
                            {new Date(o.createdAt).toLocaleString()} · {o.paymentMethod.replace(/_/g, ' ')} ({o.paymentStatus.replace(/_/g, ' ')})
                          </p>
                          {o.payment?.gatewayTransactionId && (
                            <p className="text-xs font-mono font-semibold text-[#2D5A3D] mt-0.5">
                              Customer Payment Ref: {o.payment.gatewayTransactionId}
                            </p>
                          )}
                        </div>
                        <div className="text-right">
                          <p className="font-mono tabular-nums text-base font-semibold text-[#231710]">
                            {formatNpr(o.grandTotalNpr)}
                          </p>
                          <p className="text-xs font-semibold text-[#2D5A3D]">{o.status.replace(/_/g, ' ')}</p>
                        </div>
                      </div>

                      <p className="text-xs text-[#4A3B31] bg-[#FAF8F4] p-2.5 rounded-lg border border-[#EFE8DC]">
                        {o.items
                          .map(
                            (i) =>
                              `${i.quantity}× ${i.historicalProductName} (${i.historicalVariantLabel}${i.customizationsSummary ? `, ${i.customizationsSummary}` : ''})`,
                          )
                          .join(' · ')}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {o.status === 'ORDER_PLACED' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOrderStatus(o.id, 'ORDER_CONFIRMED')}
                              className="px-3 py-1.5 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold"
                            >
                              Confirm Order
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOrderStatus(o.id, 'REJECTED')}
                              className="px-3 py-1.5 rounded-lg border border-[#E6BDB7] text-[#9E3A2F] text-xs font-semibold"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {o.status === 'ORDER_CONFIRMED' && (
                          <button
                            type="button"
                            onClick={() => handleOrderStatus(o.id, 'PREPARING')}
                            className="px-3 py-1.5 rounded-lg bg-[#3B2314] text-white text-xs font-semibold"
                          >
                            Start Preparing
                          </button>
                        )}
                        {o.status === 'PREPARING' && (
                          <button
                            type="button"
                            onClick={() => handleOrderStatus(o.id, 'READY_FOR_PICKUP')}
                            className="px-3 py-1.5 rounded-lg bg-[#3B2314] text-white text-xs font-semibold"
                          >
                            Mark Ready for Pickup
                          </button>
                        )}
                        {o.status === 'READY_FOR_PICKUP' && (
                          <button
                            type="button"
                            onClick={() => handleOrderStatus(o.id, 'OUT_FOR_DELIVERY')}
                            className="px-3 py-1.5 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold"
                          >
                            Mark Out for Delivery
                          </button>
                        )}
                        {o.status === 'OUT_FOR_DELIVERY' && (
                          <button
                            type="button"
                            onClick={() => handleOrderStatus(o.id, 'DELIVERED')}
                            className="px-3 py-1.5 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold"
                          >
                            Mark Delivered
                          </button>
                        )}

                        {!['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status) && (
                          <>
                            <select
                              aria-label={`Assign delivery rider to ${o.orderNumber}`}
                              value={o.assignment?.deliveryPersonnelId || ''}
                              onChange={(e) => handleAssignRider(o.id, Number(e.target.value))}
                              className="px-2.5 py-1.5 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                            >
                              <option value="">
                                {o.assignment ? `Rider: ${o.assignment.riderName}` : 'Assign Delivery Rider'}
                              </option>
                              {riders.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.fullName} ({r.phone})
                                </option>
                              ))}
                            </select>

                            <select
                              aria-label={`Update payment status for ${o.orderNumber}`}
                              value={o.paymentStatus}
                              onChange={(e) => handlePaymentStatus(o.id, e.target.value as PaymentStatus)}
                              className="px-2.5 py-1.5 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                            >
                              <option value="CASH_ON_DELIVERY">COD</option>
                              <option value="PENDING">Pending</option>
                              <option value="PAID">Paid (Verified)</option>
                              <option value="FAILED">Failed</option>
                              <option value="REFUNDED">Refunded</option>
                            </select>
                          </>
                        )}

                        <div className="ml-auto flex items-center gap-1.5">
                          <a
                            href={buildWhatsAppOrderLink(o)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1FB857] text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            WhatsApp
                          </a>
                          <button
                            type="button"
                            onClick={() => setPrintState({ order: o, mode: 'kot' })}
                            className="px-2.5 py-1.5 rounded-lg border border-[#D8CCB8] text-xs font-medium text-[#231710] inline-flex items-center gap-1"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            KOT
                          </button>
                          <button
                            type="button"
                            onClick={() => setPrintState({ order: o, mode: 'bill' })}
                            className="px-2.5 py-1.5 rounded-lg border border-[#D8CCB8] text-xs font-medium text-[#231710] inline-flex items-center gap-1"
                          >
                            80mm Bill
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'quickOrder' && (
            <AdminQuickOrderPanel
              products={products}
              categories={categories}
              zones={zones}
              riders={riders}
              onOrderCreated={async (created, openPrint) => {
                await loadAll();
                setLiveTick((t) => t + 1);
                if (openPrint) {
                  setPrintState({ order: created, mode: 'bill' });
                }
              }}
            />
          )}

          {tab === 'kitchen' && (
            <AdminKitchenQueuePanel
              orders={orders}
              soundEnabled={soundEnabled}
              onToggleSound={() => setSoundEnabled((s) => !s)}
              onAdvanceStatus={handleOrderStatus}
              onOpenPrint={(order, mode) => setPrintState({ order, mode })}
            />
          )}

          {tab === 'subscriptions' && (
            <AdminSubscriptionsPanel refreshSignal={liveTick} onOrderGenerated={loadAll} />
          )}

          {tab === 'cod' && <AdminCodSettlementPanel refreshSignal={liveTick} />}

          {tab === 'payroll' && (
            <AdminPayrollPanel
              refreshSignal={liveTick}
              onJumpToDeliverySetup={() => setTab('delivery')}
            />
          )}

          {tab === 'products' && (
            <AdminProductsPanel
              products={products}
              categories={categories}
              onReload={async () => {
                await loadAll();
                await onStorefrontChanged();
              }}
            />
          )}

          {tab === 'delivery' && (
            <AdminDeliveryPanel
              zones={zones}
              riders={riders}
              onReload={async () => {
                await loadAll();
                await onStorefrontChanged();
              }}
            />
          )}

          {tab === 'coupons' && (
            <AdminCouponsPanel
              coupons={coupons}
              onReload={async () => {
                await loadAll();
                await onStorefrontChanged();
              }}
            />
          )}

          {tab === 'inventory' && (
            <AdminInventoryPanel items={inventoryItems} onReload={loadAll} />
          )}

          {tab === 'customers' && (
            <div className="bg-white rounded-xl border border-[#E6DEC8] overflow-hidden">
              {customers.length === 0 ? (
                <div className="p-10 text-center text-sm text-[#6B584B]">No registered customers yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#EFE8DC] text-left text-xs text-[#6B584B]">
                        <th className="py-3 px-5">Customer</th>
                        <th className="py-3 px-4">Contact</th>
                        <th className="py-3 px-4 text-right">Orders</th>
                        <th className="py-3 px-4 text-right">Spent</th>
                        <th className="py-3 px-5 text-right">Account</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F4EFE6]">
                      {customers.map((c) => (
                        <tr key={c.id}>
                          <td className="py-3 px-5 font-medium text-[#231710]">{c.fullName}</td>
                          <td className="py-3 px-4 text-xs text-[#6B584B]">
                            {[c.phone, c.email].filter(Boolean).join(' · ') || '—'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">{c.orderCount}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            {formatNpr(c.totalSpentNpr)}
                          </td>
                          <td className="py-3 px-5 text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleCustomer(c)}
                              className={`text-xs font-semibold ${c.isActive ? 'text-[#2D5A3D]' : 'text-[#9E3A2F]'}`}
                            >
                              {c.isActive ? 'Active' : 'Suspended'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'reports' && <AdminReportsPanel />}

          {tab === 'settings' && (
            <AdminSettingsPanel onSaved={onStorefrontChanged} />
          )}
        </section>
      </div>
    </div>
  );
}
