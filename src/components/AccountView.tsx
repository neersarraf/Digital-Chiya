import { useEffect, useState } from 'react';
import {
  Bell,
  CalendarClock,
  Heart,
  LogOut,
  MapPin,
  Package,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import type {
  AuthUser,
  DeliveryZone,
  Language,
  NotificationItem,
  OrderRecord,
  Product,
  SavedAddress,
  TeaSubscriptionRecord,
} from '../types';
import { formatNpr } from '../utils/pricing';
import { t } from '../utils/i18n';
import { apiRequest, setMemorySessionToken } from '../lib/api';
import { signInWithGoogle, logOutFirebase } from '../lib/firebase';

interface AccountViewProps {
  user: AuthUser | null;
  loyaltyPoints: number;
  addresses: SavedAddress[];
  wishlistIds: number[];
  notifications: NotificationItem[];
  products: Product[];
  zones: DeliveryZone[];
  lang: Language;
  onAuthChanged: () => Promise<void>;
  onSelectProduct: (product: Product) => void;
  onTrackOrder: (order: OrderRecord) => void;
  onReorder: (order: OrderRecord) => void;
  onOpenAdmin: () => void;
  onOpenDelivery: () => void;
  onRefreshStorefront: () => Promise<void>;
}

export function AccountView({
  user,
  loyaltyPoints,
  addresses,
  wishlistIds,
  notifications,
  products,
  zones,
  lang,
  onAuthChanged,
  onSelectProduct,
  onTrackOrder,
  onReorder,
  onOpenAdmin,
  onOpenDelivery,
  onRefreshStorefront,
}: AccountViewProps) {
  const [authTab, setAuthTab] = useState<'login' | 'register' | 'forgot'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Signed-in tabs
  const [section, setSection] = useState<'orders' | 'subscriptions' | 'addresses' | 'wishlist' | 'profile' | 'review'>('orders');
  const [myOrders, setMyOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  // Tea Subscriptions state
  const [subscriptions, setSubscriptions] = useState<TeaSubscriptionRecord[]>([]);
  const [subProdId, setSubProdId] = useState<number>(products[0]?.id || 0);
  const [subQty, setSubQty] = useState(2);
  const [subCadence, setSubCadence] = useState<'DAILY' | 'WEEKDAYS' | 'WEEKENDS'>('WEEKDAYS');
  const [subSlot, setSubSlot] = useState('09:30 AM – 10:00 AM');
  const [subZoneId, setSubZoneId] = useState<number>(zones[0]?.id || 1);
  const [subPhone, setSubPhone] = useState(user?.phone || '');
  const [subTole, setSubTole] = useState('');
  const [subAddress, setSubAddress] = useState('');
  const [subMsg, setSubMsg] = useState<string | null>(null);

  // Address form
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrZoneId, setAddrZoneId] = useState<number>(zones[0]?.id || 0);
  const [addrTole, setAddrTole] = useState('');
  const [addrFull, setAddrFull] = useState('');
  const [addrLandmark, setAddrLandmark] = useState('');
  const [addrMsg, setAddrMsg] = useState<string | null>(null);

  // Profile & Change Password form
  const [profName, setProfName] = useState(user?.fullName || '');
  const [profPhone, setProfPhone] = useState(user?.phone || '');
  const [profMsg, setProfMsg] = useState<string | null>(null);
  const [curPw, setCurPw] = useState('');
  const [nextPw, setNextPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ text: string; isError: boolean } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  // Review form
  const [reviewProdId, setReviewProdId] = useState<number>(products[0]?.id || 0);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewMsg, setReviewMsg] = useState<string | null>(null);

  useEffect(() => {
    setProfName(user?.fullName || '');
    setProfPhone(user?.phone || '');
    setSubPhone(user?.phone || '');
  }, [user]);

  useEffect(() => {
    if (products.length > 0) {
      const firstAvail = products.find((p) => p.isAvailable) || products[0];
      setSubProdId((prev) => (prev && products.some((p) => p.id === prev) ? prev : firstAvail.id));
      setReviewProdId((prev) => (prev && products.some((p) => p.id === prev) ? prev : products[0].id));
    }
  }, [products]);

  useEffect(() => {
    if (zones.length > 0) {
      setSubZoneId((prev) => (prev && zones.some((z) => z.id === prev) ? prev : zones[0].id));
      setAddrZoneId((prev) => (prev && zones.some((z) => z.id === prev) ? prev : zones[0].id));
    }
  }, [zones]);

  useEffect(() => {
    if (!user) return;
    setOrdersLoading(true);
    apiRequest<{ orders: OrderRecord[] }>('/api/orders/my', { requireToken: true })
      .then((res) => setMyOrders(res.orders))
      .catch(() => {})
      .finally(() => setOrdersLoading(false));
    apiRequest<{ subscriptions: TeaSubscriptionRecord[] }>('/api/subscriptions/my', { requireToken: true })
      .then((res) => setSubscriptions(res.subscriptions))
      .catch(() => {});
  }, [user]);

  const handleCreateSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubMsg(null);
    const chosenProd = products.find((p) => p.id === (subProdId || products[0]?.id));
    try {
      await apiRequest('/api/subscriptions', {
        method: 'POST',
        requireToken: true,
        body: JSON.stringify({
          productId: chosenProd?.id || products[0]?.id,
          variantId: chosenProd?.variants[0]?.id ?? null,
          quantity: subQty,
          cadence: subCadence,
          deliverySlot: subSlot,
          deliveryZoneId: subZoneId,
          customerPhone: subPhone,
          areaTole: subTole,
          deliveryAddress: subAddress,
        }),
      });
      setSubMsg('Tea subscription activated! Siya Chiya will brew and deliver fresh on your chosen schedule.');
      setSubTole('');
      setSubAddress('');
      const refreshed = await apiRequest<{ subscriptions: TeaSubscriptionRecord[] }>('/api/subscriptions/my', {
        requireToken: true,
      });
      setSubscriptions(refreshed.subscriptions);
    } catch (err) {
      setSubMsg(err instanceof Error ? err.message : 'Unable to save subscription.');
    }
  };

  const handleUpdateSubscriptionStatus = async (id: number, status: 'ACTIVE' | 'PAUSED' | 'CANCELLED') => {
    setSubMsg(null);
    try {
      await apiRequest(`/api/subscriptions/${id}`, {
        method: 'PATCH',
        requireToken: true,
        body: JSON.stringify({ status }),
      });
      const refreshed = await apiRequest<{ subscriptions: TeaSubscriptionRecord[] }>('/api/subscriptions/my', {
        requireToken: true,
      });
      setSubscriptions(refreshed.subscriptions);
      setSubMsg(`Subscription ${status.toLowerCase()}.`);
    } catch (err) {
      setSubMsg(err instanceof Error ? err.message : 'Unable to update subscription.');
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      setMemorySessionToken(null);
      await onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in cancelled or failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setMemorySessionToken(res.token);
      await onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: regName,
          phone: regPhone,
          email: regEmail,
          password,
        }),
      });
      setMemorySessionToken(res.token);
      await onAuthChanged();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setResetNotice(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier }),
      });
      setResetNotice(res.message);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not request reset.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ identifier, code: resetCode, newPassword }),
      });
      setResetNotice(res.message);
      setAuthTab('login');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setMemorySessionToken(null);
    await logOutFirebase().catch(() => {});
    await onAuthChanged();
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddrMsg(null);
    try {
      await apiRequest('/api/auth/addresses', {
        method: 'POST',
        requireToken: true,
        body: JSON.stringify({
          label: addrLabel,
          zoneId: addrZoneId || zones[0]?.id,
          areaTole: addrTole,
          fullAddress: addrFull,
          landmark: addrLandmark,
          isDefault: addresses.length === 0,
        }),
      });
      setAddrTole('');
      setAddrFull('');
      setAddrLandmark('');
      setAddrMsg('Address saved.');
      await onAuthChanged();
    } catch (err) {
      setAddrMsg(err instanceof Error ? err.message : 'Failed to save address.');
    }
  };

  const handleDeleteAddress = async (id: number) => {
    setAddrMsg(null);
    try {
      await apiRequest(`/api/auth/addresses/${id}`, { method: 'DELETE', requireToken: true });
      setAddrMsg('Address removed.');
      await onAuthChanged();
    } catch (err) {
      setAddrMsg(err instanceof Error ? err.message : 'Failed to delete address.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfMsg(null);
    try {
      await apiRequest('/api/auth/profile', {
        method: 'PATCH',
        requireToken: true,
        body: JSON.stringify({ fullName: profName, phone: profPhone }),
      });
      setProfMsg('Profile updated.');
      await onAuthChanged();
    } catch (err) {
      setProfMsg(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (nextPw.length < 6) {
      setPwMsg({ text: 'New password must be at least 6 characters.', isError: true });
      return;
    }
    if (nextPw !== confirmPw) {
      setPwMsg({ text: 'New password and confirmation do not match.', isError: true });
      return;
    }
    setPwBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        requireToken: true,
        body: JSON.stringify({ currentPassword: curPw, newPassword: nextPw }),
      });
      setCurPw('');
      setNextPw('');
      setConfirmPw('');
      setPwMsg({ text: res.message || 'Password updated successfully.', isError: false });
    } catch (err) {
      setPwMsg({
        text: err instanceof Error ? err.message : 'Unable to change password.',
        isError: true,
      });
    } finally {
      setPwBusy(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setReviewMsg(null);
    try {
      await apiRequest('/api/reviews', {
        method: 'POST',
        requireToken: true,
        body: JSON.stringify({
          productId: reviewProdId || products[0]?.id,
          rating: reviewRating,
          comment: reviewComment,
        }),
      });
      setReviewComment('');
      setReviewMsg('Thank you! Your verified review has been published.');
      await onRefreshStorefront();
    } catch (err) {
      setReviewMsg(err instanceof Error ? err.message : 'Unable to submit review.');
    }
  };

  if (!user) {
    return (
      <div className="max-w-md mx-auto px-4 py-12">
        <div className="bg-white rounded-xl border border-[#E6DEC8] p-6 sm:p-8 space-y-6">
          <div>
            <p className="text-xs text-[#6B584B]">Siya Chiya Birgunj</p>
            <h1 className="text-2xl font-semibold text-[#231710] mt-1">Customer Account</h1>
            <p className="text-xs text-[#6B584B] mt-1">
              Save Birgunj delivery addresses, track orders, earn loyalty points, and reorder in one click.
            </p>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleGoogleSignIn}
            className="w-full py-2.5 px-4 rounded-lg border border-[#D8CCB8] bg-[#FAF8F4] hover:bg-[#EFE8DC] text-sm font-semibold text-[#231710] transition-colors"
          >
            Continue with Google
          </button>

          <div className="flex items-center gap-3 text-xs text-[#8B7564]">
            <div className="flex-1 h-px bg-[#E6DEC8]" />
            <span>or use mobile / email</span>
            <div className="flex-1 h-px bg-[#E6DEC8]" />
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 bg-[#EFE8DC] rounded-lg text-xs font-medium">
            {(['login', 'register', 'forgot'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setAuthTab(tab);
                  setAuthError(null);
                }}
                className={`py-1.5 rounded-md capitalize ${
                  authTab === tab ? 'bg-white text-[#231710] shadow-xs' : 'text-[#6B584B]'
                }`}
              >
                {tab === 'forgot' ? 'Reset' : tab}
              </button>
            ))}
          </div>

          {authTab === 'login' && (
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <div>
                <label htmlFor="login-id" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Mobile Number or Email
                </label>
                <input
                  id="login-id"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="98XXXXXXXX or you@example.com"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <div>
                <label htmlFor="login-pw" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Password
                </label>
                <input
                  id="login-pw"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-sm font-semibold"
              >
                {busy ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          )}

          {authTab === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div>
                <label htmlFor="reg-name" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Full Name *
                </label>
                <input
                  id="reg-name"
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <div>
                <label htmlFor="reg-phone" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Nepal Mobile Number
                </label>
                <input
                  id="reg-phone"
                  type="tel"
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="98XXXXXXXX"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <div>
                <label htmlFor="reg-email" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Email Address
                </label>
                <input
                  id="reg-email"
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <div>
                <label htmlFor="reg-pw" className="block text-xs font-medium text-[#4A3B31] mb-1">
                  Password (min 6 characters) *
                </label>
                <input
                  id="reg-pw"
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2.5 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-sm font-semibold"
              >
                {busy ? 'Creating Account...' : 'Create Customer Account'}
              </button>
            </form>
          )}

          {authTab === 'forgot' && (
            <div className="space-y-4">
              <form onSubmit={handleRequestReset} className="space-y-3">
                <div>
                  <label htmlFor="forgot-id" className="block text-xs font-medium text-[#4A3B31] mb-1">
                    Registered Mobile or Email
                  </label>
                  <input
                    id="forgot-id"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2 rounded-lg bg-[#3B2314] text-white text-xs font-semibold"
                >
                  Request Reset Code
                </button>
              </form>
              {resetNotice && (
                <p className="text-xs text-[#2D5A3D] bg-[#F4FAF6] p-3 rounded-lg border border-[#CBE0D1]">
                  {resetNotice}
                </p>
              )}
              <form onSubmit={handleConfirmReset} className="space-y-3 pt-3 border-t border-[#EFE8DC]">
                <input
                  type="text"
                  required
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)}
                  placeholder="6-digit reset code"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 6 chars)"
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold"
                >
                  Update Password
                </button>
              </form>
            </div>
          )}

          {authError && (
            <p role="alert" className="text-xs text-[#9E3A2F] bg-[#FDF2F0] p-3 rounded-lg border border-[#E6BDB7]">
              {authError}
            </p>
          )}
        </div>
      </div>
    );
  }

  const wishlistProducts = products.filter((p) => wishlistIds.includes(p.id));

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Account Header */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#6B584B]">
            {user.role} Account · Loyalty Points:{' '}
            <strong className="font-mono tabular-nums text-[#2D5A3D]">{loyaltyPoints} pts</strong>
          </p>
          <h1 className="text-2xl font-semibold text-[#231710] mt-0.5">{user.fullName}</h1>
          <p className="text-xs text-[#6B584B] mt-0.5">
            {[user.phone, user.email].filter(Boolean).join(' · ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {user.role === 'ADMIN' && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="px-4 py-2 rounded-lg bg-[#3B2314] text-white text-xs font-semibold"
            >
              Open Admin Dashboard
            </button>
          )}
          {(user.role === 'DELIVERY' || user.role === 'ADMIN') && (
            <button
              type="button"
              onClick={onOpenDelivery}
              className="px-4 py-2 rounded-lg border border-[#3B2314] text-[#3B2314] text-xs font-semibold"
            >
              Delivery Dashboard
            </button>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            className="px-4 py-2 rounded-lg border border-[#D8CCB8] text-[#6B584B] hover:text-[#231710] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EFE8DC] rounded-lg">
        {(
          [
            ['orders', 'Order History', Package],
            ['subscriptions', `${t('subscriptionsTab', lang)} (${subscriptions.filter((s) => s.status === 'ACTIVE').length})`, CalendarClock],
            ['addresses', `Saved Addresses (${addresses.length})`, MapPin],
            ['wishlist', `Favourites (${wishlistProducts.length})`, Heart],
            ['review', 'Write a Review', Star],
            ['profile', 'Profile & Alerts', UserIcon],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSection(key)}
            className={`px-3.5 py-2 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
              section === key ? 'bg-white text-[#231710] shadow-xs' : 'text-[#6B584B] hover:text-[#231710]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Orders Tab */}
      {section === 'orders' && (
        <div className="space-y-4">
          {ordersLoading ? (
            <p className="text-sm text-[#6B584B]">Loading your order history...</p>
          ) : myOrders.length === 0 ? (
            <div className="bg-white rounded-xl border border-[#E6DEC8] p-10 text-center">
              <p className="font-serif text-lg text-[#231710]">No orders placed under this account yet</p>
              <p className="text-sm text-[#6B584B] mt-1">Your past Siya Chiya orders will appear here for one-click reordering.</p>
            </div>
          ) : (
            myOrders.map((ord) => (
              <div key={ord.id} className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono text-sm font-semibold text-[#231710]">{ord.orderNumber}</p>
                    <p className="text-xs text-[#6B584B]">
                      {new Date(ord.createdAt).toLocaleString()} · {ord.zoneName} · {ord.status.replace(/_/g, ' ')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono tabular-nums text-base font-semibold text-[#231710]">
                      {formatNpr(ord.grandTotalNpr)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onTrackOrder(ord)}
                      className="px-3 py-1.5 rounded-lg border border-[#D8CCB8] text-xs font-medium text-[#231710] hover:bg-[#FAF8F4]"
                    >
                      Track
                    </button>
                    <button
                      type="button"
                      onClick={() => onReorder(ord)}
                      className="px-3 py-1.5 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reorder
                    </button>
                  </div>
                </div>
                <p className="text-xs text-[#5C4B3E]">
                  {ord.items.map((i) => `${i.quantity}× ${i.historicalProductName} (${i.historicalVariantLabel})`).join(' · ')}
                </p>
              </div>
            ))
          )}
        </div>
      )}

      {/* Subscriptions Tab */}
      {section === 'subscriptions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-3">
            {subscriptions.length === 0 ? (
              <div className="bg-white rounded-xl border border-[#E6DEC8] p-8 text-center text-sm text-[#6B584B]">
                No daily tea subscriptions yet. Set up automatic morning or office afternoon tea deliveries across Birgunj.
              </div>
            ) : (
              subscriptions.map((sub) => (
                <div key={sub.id} className="bg-white rounded-xl border border-[#E6DEC8] p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[#231710]">
                        {sub.quantity}× {sub.productName}
                      </p>
                      <p className="text-xs text-[#2D5A3D] font-medium">
                        {sub.cadence} · {sub.deliverySlot}
                      </p>
                      <p className="text-xs text-[#6B584B] mt-0.5">
                        {sub.deliveryAddress}, {sub.areaTole} ({sub.zoneName})
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                        sub.status === 'ACTIVE'
                          ? 'bg-[#EAF4EE] text-[#2D5A3D]'
                          : sub.status === 'PAUSED'
                            ? 'bg-[#FBF6EC] text-[#8B5A2B]'
                            : 'bg-[#FDF2F0] text-[#9E3A2F]'
                      }`}
                    >
                      {sub.status}
                    </span>
                  </div>
                  {sub.status !== 'CANCELLED' && (
                    <div className="flex items-center gap-2 pt-1">
                      {sub.status === 'ACTIVE' ? (
                        <button
                          type="button"
                          onClick={() => handleUpdateSubscriptionStatus(sub.id, 'PAUSED')}
                          className="px-3 py-1.5 rounded-lg border border-[#D8CCB8] text-xs font-medium text-[#5C4B3E] inline-flex items-center gap-1"
                        >
                          <Pause className="w-3.5 h-3.5" />
                          Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleUpdateSubscriptionStatus(sub.id, 'ACTIVE')}
                          className="px-3 py-1.5 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Resume
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleUpdateSubscriptionStatus(sub.id, 'CANCELLED')}
                        className="px-3 py-1.5 rounded-lg border border-[#E6BDB7] text-xs font-medium text-[#9E3A2F]"
                      >
                        Cancel Plan
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleCreateSubscription} className="lg:col-span-6 bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-3.5">
            <h2 className="font-sans text-sm font-semibold text-[#231710] flex items-center gap-1.5">
              <CalendarClock className="w-4 h-4 text-[#2D5A3D]" />
              Start a Daily / Office Tea Plan
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={subProdId || products[0]?.id || ''}
                onChange={(e) => setSubProdId(Number(e.target.value))}
                className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              >
                {products.filter((p) => p.isAvailable).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatNpr(p.basePriceNpr)})
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={30}
                value={subQty}
                onChange={(e) => setSubQty(Math.max(1, Number(e.target.value) || 1))}
                placeholder="Cups"
                aria-label="Daily cup quantity"
                className="px-3 py-2 text-sm font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={subCadence}
                onChange={(e) => setSubCadence(e.target.value as 'DAILY' | 'WEEKDAYS' | 'WEEKENDS')}
                className="px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              >
                <option value="DAILY">Every Day (Sun–Sat)</option>
                <option value="WEEKDAYS">Office Weekdays (Sun–Fri)</option>
                <option value="WEEKENDS">Weekends Only</option>
              </select>
              <select
                value={subSlot}
                onChange={(e) => setSubSlot(e.target.value)}
                className="px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              >
                <option value="07:30 AM – 08:00 AM">07:30 AM – 08:00 AM</option>
                <option value="09:30 AM – 10:00 AM">09:30 AM – 10:00 AM</option>
                <option value="11:30 AM – 12:00 PM">11:30 AM – 12:00 PM</option>
                <option value="02:30 PM – 03:00 PM">02:30 PM – 03:00 PM</option>
                <option value="04:30 PM – 05:00 PM">04:30 PM – 05:00 PM</option>
                <option value="06:30 PM – 07:00 PM">06:30 PM – 07:00 PM</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={subZoneId}
                onChange={(e) => setSubZoneId(Number(e.target.value))}
                className="px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
              <input
                type="tel"
                required
                value={subPhone}
                onChange={(e) => setSubPhone(e.target.value)}
                placeholder="98XXXXXXXX"
                className="px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
            </div>
            <input
              type="text"
              required
              value={subTole}
              onChange={(e) => setSubTole(e.target.value)}
              placeholder="Area / Tole (e.g. Adarsh Nagar)"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
            <input
              type="text"
              required
              value={subAddress}
              onChange={(e) => setSubAddress(e.target.value)}
              placeholder="Full Home or Office Delivery Address"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold"
            >
              Activate Tea Subscription
            </button>
            {subMsg && <p className="text-xs text-[#2D5A3D]">{subMsg}</p>}
          </form>
        </div>
      )}

      {/* Saved Addresses Tab */}
      {section === 'addresses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-3">
            {addresses.length === 0 ? (
              <div className="bg-white rounded-xl border border-[#E6DEC8] p-8 text-center text-sm text-[#6B584B]">
                No saved addresses yet. Add your home or office in Birgunj for faster checkout.
              </div>
            ) : (
              addresses.map((a) => (
                <div key={a.id} className="bg-white rounded-xl border border-[#E6DEC8] p-4 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#231710]">
                      {a.label} · {a.zoneName}
                    </p>
                    <p className="text-xs text-[#5C4B3E] mt-1">
                      {a.fullAddress}, {a.areaTole}
                    </p>
                    {a.landmark && <p className="text-xs text-[#8B7564]">Landmark: {a.landmark}</p>}
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete ${a.label} address`}
                    onClick={() => handleDeleteAddress(a.id)}
                    className="p-2 text-[#9E3A2F] hover:bg-[#FDF2F0] rounded-lg"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAddAddress} className="lg:col-span-6 bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-3.5">
            <h2 className="font-sans text-sm font-semibold text-[#231710] flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[#2D5A3D]" />
              Add Birgunj Delivery Address
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={addrLabel}
                onChange={(e) => setAddrLabel(e.target.value)}
                placeholder="Label (Home / Office)"
                className="px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
              <select
                value={addrZoneId}
                onChange={(e) => setAddrZoneId(Number(e.target.value))}
                className="px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              >
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              required
              value={addrTole}
              onChange={(e) => setAddrTole(e.target.value)}
              placeholder="Area / Tole (e.g. Adarsh Nagar)"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
            <input
              type="text"
              required
              value={addrFull}
              onChange={(e) => setAddrFull(e.target.value)}
              placeholder="Street, House No., Office Name"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
            <input
              type="text"
              value={addrLandmark}
              onChange={(e) => setAddrLandmark(e.target.value)}
              placeholder="Landmark (Optional)"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold"
            >
              Save Address
            </button>
            {addrMsg && <p className="text-xs text-[#2D5A3D]">{addrMsg}</p>}
          </form>
        </div>
      )}

      {/* Wishlist Tab */}
      {section === 'wishlist' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {wishlistProducts.length === 0 ? (
            <div className="col-span-full bg-white rounded-xl border border-[#E6DEC8] p-10 text-center text-sm text-[#6B584B]">
              Tap the heart icon on any tea or snack to keep it here for quick ordering.
            </div>
          ) : (
            wishlistProducts.map((p) => (
              <div key={p.id} className="bg-white rounded-xl border border-[#E6DEC8] p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-[#6B584B]">{p.categoryName}</p>
                  <p className="font-serif text-base font-semibold text-[#231710]">{p.name}</p>
                  <p className="font-mono text-sm text-[#2D5A3D] mt-1">{formatNpr(p.basePriceNpr)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectProduct(p)}
                  className="px-3.5 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold shrink-0"
                >
                  Order
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* Verified Review Tab */}
      {section === 'review' && (
        <form onSubmit={handleSubmitReview} className="max-w-xl bg-white rounded-xl border border-[#E6DEC8] p-6 space-y-4">
          <h2 className="font-sans text-base font-semibold text-[#231710]">Rate Your Favourite Tea</h2>
          <div>
            <label htmlFor="rev-prod" className="block text-xs font-medium text-[#4A3B31] mb-1">
              Product
            </label>
            <select
              id="rev-prod"
              value={reviewProdId || products[0]?.id || ''}
              onChange={(e) => setReviewProdId(Number(e.target.value))}
              className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span className="block text-xs font-medium text-[#4A3B31] mb-1">Rating</span>
            <div className="flex gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setReviewRating(n)}
                  aria-label={`${n} stars`}
                  className="p-1.5 rounded-md border border-[#E2D8C7] bg-[#FAF8F4]"
                >
                  <Star className={`w-5 h-5 ${n <= reviewRating ? 'fill-[#C88A2E] text-[#C88A2E]' : 'text-[#C9BAA5]'}`} />
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="rev-comment" className="block text-xs font-medium text-[#4A3B31] mb-1">
              Your Experience
            </label>
            <textarea
              id="rev-comment"
              rows={3}
              required
              minLength={4}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="How was the aroma, warmth, and Birgunj delivery speed?"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold"
          >
            Publish Review
          </button>
          {reviewMsg && <p className="text-xs text-[#2D5A3D]">{reviewMsg}</p>}
        </form>
      )}

      {/* Profile & Notifications Tab */}
      {section === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-5">
            <form onSubmit={handleSaveProfile} className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-4">
              <h2 className="font-sans text-sm font-semibold text-[#231710]">Update Profile</h2>
              <div>
                <label htmlFor="prof-name" className="block text-xs text-[#6B584B] mb-1">Full Name</label>
                <input
                  id="prof-name"
                  type="text"
                  value={profName}
                  onChange={(e) => setProfName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <div>
                <label htmlFor="prof-phone" className="block text-xs text-[#6B584B] mb-1">Mobile Number</label>
                <input
                  id="prof-phone"
                  type="tel"
                  value={profPhone}
                  onChange={(e) => setProfPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold">
                Save Changes
              </button>
              {profMsg && <p className="text-xs text-[#2D5A3D]">{profMsg}</p>}
            </form>

            <form onSubmit={handleChangePassword} className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-3.5">
              <h2 className="font-sans text-sm font-semibold text-[#231710]">Change Password</h2>
              <div>
                <label htmlFor="pw-cur" className="block text-xs text-[#6B584B] mb-1">Current Password</label>
                <input
                  id="pw-cur"
                  type="password"
                  value={curPw}
                  onChange={(e) => setCurPw(e.target.value)}
                  placeholder="Required if you already have a password"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <div>
                <label htmlFor="pw-new" className="block text-xs text-[#6B584B] mb-1">New Password (min 6 chars)</label>
                <input
                  id="pw-new"
                  type="password"
                  required
                  minLength={6}
                  value={nextPw}
                  onChange={(e) => setNextPw(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <div>
                <label htmlFor="pw-confirm" className="block text-xs text-[#6B584B] mb-1">Confirm New Password</label>
                <input
                  id="pw-confirm"
                  type="password"
                  required
                  minLength={6}
                  value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <button
                type="submit"
                disabled={pwBusy}
                className="px-4 py-2 rounded-lg bg-[#3B2314] hover:bg-[#231710] text-white text-xs font-semibold disabled:opacity-50"
              >
                {pwBusy ? 'Updating...' : 'Update Password'}
              </button>
              {pwMsg && (
                <p className={`text-xs ${pwMsg.isError ? 'text-[#9E3A2F]' : 'text-[#2D5A3D]'}`}>
                  {pwMsg.text}
                </p>
              )}
            </form>
          </div>

          <div className="lg:col-span-7 bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-3">
            <h2 className="font-sans text-sm font-semibold text-[#231710] flex items-center gap-1.5">
              <Bell className="w-4 h-4 text-[#2D5A3D]" />
              Recent Notifications
            </h2>
            {notifications.length === 0 ? (
              <p className="text-xs text-[#6B584B]">No notifications yet.</p>
            ) : (
              <ul className="divide-y divide-[#F0E9DC]">
                {notifications.map((n) => (
                  <li key={n.id} className="py-2.5">
                    <p className="text-sm font-medium text-[#231710]">{n.title}</p>
                    <p className="text-xs text-[#6B584B] mt-0.5">{n.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
