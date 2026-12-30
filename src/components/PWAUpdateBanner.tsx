import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Loader2, RefreshCw, X } from 'lucide-react';
import type { Language } from '../types';
import { t } from '../utils/i18n';
import {
  dismissUpdateBanner,
  getAppUpdateState,
  initInAppUpdater,
  installAvailableUpdate,
  subscribeAppUpdate,
  type AppUpdateState,
} from '../lib/inAppUpdater';

interface PWAUpdateBannerProps {
  lang: Language;
}

export function PWAUpdateBanner({ lang }: PWAUpdateBannerProps) {
  const [updateState, setUpdateState] = useState<AppUpdateState>(() => getAppUpdateState());

  useEffect(() => {
    initInAppUpdater();
    return subscribeAppUpdate(setUpdateState);
  }, []);

  if (updateState.status === 'idle' || updateState.dismissed) {
    return null;
  }

  const isBusy =
    updateState.status === 'checking' ||
    updateState.status === 'downloading' ||
    updateState.status === 'installing';

  const heading =
    updateState.status === 'checking'
      ? t('updateChecking', lang)
      : updateState.status === 'downloading'
        ? t('updateDownloading', lang)
        : updateState.status === 'installing'
          ? t('updateInstalling', lang)
          : updateState.status === 'up-to-date'
            ? t('updateUpToDate', lang)
            : updateState.status === 'error'
              ? t('updateFailed', lang)
              : `${t('updateReadyTitle', lang)} (v${updateState.latestVersion})`;

  const subtext =
    updateState.message ||
    (updateState.status === 'ready'
      ? updateState.releaseNotes || t('updateReadyDesc', lang)
      : updateState.status === 'up-to-date'
        ? `v${updateState.currentVersion}`
        : t('updateInAppNoBrowser', lang));

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-5 left-5 z-50 w-[calc(100vw-2.5rem)] max-w-sm rounded-xl bg-[#231710] text-[#FAF8F4] border border-[#5C4B3E] shadow-xl px-4 py-3 space-y-2.5 no-print"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 shrink-0 text-[#F4D5A6]">
          {isBusy ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : updateState.status === 'up-to-date' ? (
            <CheckCircle2 className="w-4 h-4 text-[#6FCF97]" />
          ) : (
            <Download className="w-4 h-4" />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold leading-snug">{heading}</p>
          <p className="text-[11px] text-[#C2B4A5] leading-snug mt-0.5 line-clamp-2">{subtext}</p>
        </div>

        {!updateState.forceUpdate && (
          <button
            type="button"
            aria-label="Dismiss update banner"
            onClick={dismissUpdateBanner}
            className="text-[#C2B4A5] hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {(updateState.status === 'downloading' || updateState.status === 'installing') && (
        <div className="space-y-1">
          <progress
            value={Math.max(10, updateState.progressPercent)}
            max={100}
            aria-label="In-app update progress"
            className="h-1.5 w-full overflow-hidden rounded-full accent-[#2D5A3D] bg-white/15"
          />
          <p className="text-[10px] font-mono text-[#C2B4A5] text-right">
            {updateState.progressPercent}%
          </p>
        </div>
      )}

      {updateState.status === 'ready' && (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              void installAvailableUpdate();
            }}
            className="px-3.5 py-1.5 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t('refreshNow', lang)}
          </button>
        </div>
      )}
    </div>
  );
}
