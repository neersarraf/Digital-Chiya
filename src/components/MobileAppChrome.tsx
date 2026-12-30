import { ArrowRight, Coffee, Home, ShoppingBag, Truck, User } from 'lucide-react';
import type { AppView, Language } from '../types';
import { formatNpr } from '../utils/pricing';
import { t } from '../utils/i18n';

interface MobileBottomNavProps {
  activeView: AppView;
  lang: Language;
  hasActiveRecentOrder: boolean;
  onNavigate: (view: AppView) => void;
}

export function MobileBottomNav({
  activeView,
  lang,
  hasActiveRecentOrder,
  onNavigate,
}: MobileBottomNavProps) {
  if (activeView === 'admin' || activeView === 'delivery') {
    return null;
  }

  const tabs: Array<{ id: AppView; label: string; icon: typeof Home; dot?: boolean }> = [
    { id: 'home', label: t('navHome', lang), icon: Home },
    { id: 'menu', label: t('navMenu', lang), icon: Coffee },
    { id: 'track', label: t('navTrackShort', lang), icon: Truck, dot: hasActiveRecentOrder },
    { id: 'account', label: t('navAccount', lang), icon: User },
  ];

  return (
    <nav
      aria-label="Mobile Bottom Navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-sm border-t border-[#E6DEC8] pb-[env(safe-area-inset-bottom)] no-print"
    >
      <div className="grid grid-cols-4 h-16">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onNavigate(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                active ? 'text-[#2D5A3D]' : 'text-[#6B584B] hover:text-[#231710]'
              }`}
            >
              <span className="relative">
                <Icon className="w-5 h-5" />
                {tab.dot && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[#C25E00]"
                  />
                )}
              </span>
              <span className="leading-none truncate max-w-full px-1">{tab.label}</span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-4 h-0.5 bg-[#2D5A3D] rounded-b"
                />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

interface MobileFloatingBagBarProps {
  activeView: AppView;
  itemCount: number;
  subtotalNpr: number;
  lang: Language;
  onOpenBag: () => void;
}

export function MobileFloatingBagBar({
  activeView,
  itemCount,
  subtotalNpr,
  lang,
  onOpenBag,
}: MobileFloatingBagBarProps) {
  if (
    itemCount <= 0 ||
    activeView === 'checkout' ||
    activeView === 'admin' ||
    activeView === 'delivery'
  ) {
    return null;
  }

  return (
    <div className="md:hidden fixed bottom-[4.5rem] inset-x-3 z-30 no-print">
      <button
        type="button"
        onClick={onOpenBag}
        className="w-full rounded-xl bg-[#2D5A3D] hover:bg-[#234730] text-white px-4 py-3 shadow-lg flex items-center justify-between gap-3 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <ShoppingBag className="w-4 h-4 shrink-0" />
          <span className="text-xs font-semibold truncate">
            {itemCount} {itemCount === 1 ? t('itemSingular', lang) : t('itemPlural', lang)} ·{' '}
            <span className="font-mono tabular-nums">{formatNpr(subtotalNpr)}</span>
          </span>
        </div>
        <span className="text-xs font-semibold inline-flex items-center gap-1 shrink-0">
          {t('viewBag', lang)}
          <ArrowRight className="w-3.5 h-3.5" />
        </span>
      </button>
    </div>
  );
}
