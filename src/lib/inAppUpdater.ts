import { isNewerVersion, isSafeUpdateDownloadUrl, normalizeVersionString } from '../utils/appUpdate';

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'installing'
  | 'ready'
  | 'up-to-date'
  | 'error';

export interface AppVersionManifest {
  version: string;
  packageVersion: string;
  buildId: string;
  releaseNotes: string;
  androidApkUrl: string;
  forceUpdate: boolean;
  inAppInstallSupported: boolean;
  checkedAt: string;
}

export interface AppUpdateState {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion: string;
  releaseNotes: string;
  androidApkUrl: string;
  forceUpdate: boolean;
  progressPercent: number;
  message: string | null;
  dismissed: boolean;
  hasServiceWorkerUpdate: boolean;
  hasNativeApkUpdate: boolean;
}

export const CURRENT_APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' ? normalizeVersionString(__APP_VERSION__) : '1.0.0';

type Listener = (state: AppUpdateState) => void;

let state: AppUpdateState = {
  status: 'idle',
  currentVersion: CURRENT_APP_VERSION,
  latestVersion: CURRENT_APP_VERSION,
  releaseNotes: '',
  androidApkUrl: '',
  forceUpdate: false,
  progressPercent: 0,
  message: null,
  dismissed: false,
  hasServiceWorkerUpdate: false,
  hasNativeApkUpdate: false,
};

const listeners = new Set<Listener>();
let initialized = false;
let swRegistration: ServiceWorkerRegistration | null = null;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let upToDateHideTimer: ReturnType<typeof setTimeout> | null = null;

function notify(): void {
  const snapshot = { ...state };
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function setState(patch: Partial<AppUpdateState>): void {
  state = { ...state, ...patch };
  notify();
}

export function getAppUpdateState(): AppUpdateState {
  return { ...state };
}

export function subscribeAppUpdate(listener: Listener): () => void {
  listeners.add(listener);
  listener({ ...state });
  return () => {
    listeners.delete(listener);
  };
}

export function dismissUpdateBanner(): void {
  if (state.forceUpdate) return;
  setState({ dismissed: true });
}

function hasNativeAndroidBridge(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.AndroidUpdater?.downloadAndInstallApk ||
      window.Capacitor?.Plugins?.AppUpdater?.downloadAndInstall,
  );
}

function getEffectiveInstalledVersion(): string {
  if (typeof window !== 'undefined' && window.AndroidUpdater?.getInstalledVersion) {
    try {
      const nativeVer = window.AndroidUpdater.getInstalledVersion();
      if (nativeVer) return normalizeVersionString(nativeVer);
    } catch {
      // fallback to web build version
    }
  }
  return CURRENT_APP_VERSION;
}

function attachRegistrationListeners(reg: ServiceWorkerRegistration): void {
  swRegistration = reg;

  if (reg.waiting) {
    setState({
      status: 'ready',
      hasServiceWorkerUpdate: true,
      progressPercent: 100,
      dismissed: false,
    });
  }

  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    if (!worker) return;

    setState({
      status: 'downloading',
      progressPercent: 35,
      dismissed: false,
      message: null,
    });

    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') {
        if (navigator.serviceWorker.controller) {
          setState({
            status: 'ready',
            hasServiceWorkerUpdate: true,
            progressPercent: 100,
            dismissed: false,
          });
        } else {
          // First-time precache complete
          setState({ status: 'idle', progressPercent: 0 });
        }
      } else if (worker.state === 'activating') {
        setState({ status: 'installing', progressPercent: 95 });
      }
    });
  });
}

export function initInAppUpdater(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const installedVersion = getEffectiveInstalledVersion();
  setState({ currentVersion: installedVersion, latestVersion: installedVersion });

  // Listen for native Android APK download/install progress events if running inside Android wrapper
  window.addEventListener('siya-android-update-progress', (ev: Event) => {
    const detail = (ev as CustomEvent<{ percent?: number; status?: UpdateStatus; message?: string }>).detail;
    if (!detail) return;
    setState({
      status: detail.status || 'downloading',
      progressPercent: Math.max(0, Math.min(100, Math.round(Number(detail.percent || 0)))),
      message: detail.message || null,
      dismissed: false,
    });
  });

  // Register Workbox Service Worker for direct in-app PWA asset downloading & updating
  import('virtual:pwa-register')
    .then(({ registerSW }) => {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          setState({
            status: 'ready',
            hasServiceWorkerUpdate: true,
            progressPercent: 100,
            dismissed: false,
          });
        },
        onRegisteredSW(_swUrl, registration) {
          if (registration) {
            attachRegistrationListeners(registration);
          }
        },
      });
      updateSWFn = updateSW;
    })
    .catch(() => {
      // Service Worker unavailable in restricted environments
    });

  // Reload seamlessly inside the app when a new Service Worker takes control
  if ('serviceWorker' in navigator) {
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });
  }

  // Automatic background checks: on boot, on app resume, on network reconnect, and every 10 minutes
  setTimeout(() => {
    void checkForAppUpdate({ silent: true });
  }, 3500);

  const periodic = setInterval(() => {
    void checkForAppUpdate({ silent: true });
  }, 10 * 60 * 1000);

  const onResume = () => {
    if (document.visibilityState === 'visible') {
      void checkForAppUpdate({ silent: true });
    }
  };
  const onOnline = () => {
    void checkForAppUpdate({ silent: true });
  };

  document.addEventListener('visibilitychange', onResume);
  window.addEventListener('online', onOnline);
  window.addEventListener(
    'beforeunload',
    () => {
      clearInterval(periodic);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('online', onOnline);
    },
    { once: true },
  );
}

export async function checkForAppUpdate(options: { silent?: boolean } = {}): Promise<void> {
  const silent = Boolean(options.silent);
  if (upToDateHideTimer) {
    clearTimeout(upToDateHideTimer);
    upToDateHideTimer = null;
  }

  if (!silent) {
    setState({
      status: 'checking',
      progressPercent: 15,
      message: null,
      dismissed: false,
    });
  }

  try {
    // 1. Trigger Service Worker update check so new web/PWA files download silently in-app
    if (swRegistration) {
      await swRegistration.update().catch(() => {});
    }

    // 2. Fetch live version manifest from Siya Chiya server (never cached)
    const res = await fetch(`/api/app-version?_t=${Date.now()}`, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error('Could not check app version right now.');
    }

    const manifest = (await res.json()) as AppVersionManifest;
    const currentVersion = getEffectiveInstalledVersion();
    const remoteVersion = normalizeVersionString(manifest.version || currentVersion);
    const newerAvailable = isNewerVersion(remoteVersion, currentVersion);
    const safeApkUrl =
      manifest.androidApkUrl && isSafeUpdateDownloadUrl(manifest.androidApkUrl)
        ? manifest.androidApkUrl
        : '';

    const hasSwWaiting = Boolean(swRegistration?.waiting) || state.hasServiceWorkerUpdate;
    const isAndroidNative = hasNativeAndroidBridge();
    const hasNativeApkUpdate = Boolean(newerAvailable && safeApkUrl && isAndroidNative);

    if (hasSwWaiting || newerAvailable) {
      setState({
        status: 'ready',
        currentVersion,
        latestVersion: remoteVersion,
        releaseNotes: manifest.releaseNotes || '',
        androidApkUrl: safeApkUrl,
        forceUpdate: Boolean(manifest.forceUpdate),
        hasServiceWorkerUpdate: hasSwWaiting || newerAvailable,
        hasNativeApkUpdate,
        progressPercent: 100,
        dismissed: false,
        message: null,
      });
      return;
    }

    if (!silent) {
      setState({
        status: 'up-to-date',
        currentVersion,
        latestVersion: remoteVersion,
        releaseNotes: manifest.releaseNotes || '',
        androidApkUrl: safeApkUrl,
        progressPercent: 100,
        dismissed: false,
        message: null,
      });
      upToDateHideTimer = setTimeout(() => {
        if (state.status === 'up-to-date') {
          setState({ status: 'idle', progressPercent: 0 });
        }
      }, 4500);
    }
  } catch (err) {
    if (!silent) {
      setState({
        status: 'error',
        progressPercent: 0,
        dismissed: false,
        message: err instanceof Error ? err.message : 'Unable to check for updates.',
      });
    }
  }
}

/**
 * Downloads and installs the update directly inside the app — NEVER opens an external browser.
 * - Native Android APK bridge / Capacitor: downloads APK inside app & invokes Android PackageInstaller.
 * - Installed PWA / Web: downloads fresh assets via Service Worker, clears stale caches, and applies in-app.
 */
export async function installAvailableUpdate(): Promise<void> {
  const { androidApkUrl, latestVersion, hasNativeApkUpdate } = state;

  // Path 1: Native Android APK wrapper bridge (downloads & installs APK directly inside the app)
  if (hasNativeApkUpdate && androidApkUrl) {
    setState({
      status: 'downloading',
      progressPercent: 10,
      message: `Downloading Siya Chiya v${latestVersion} inside app...`,
    });
    try {
      if (window.AndroidUpdater?.downloadAndInstallApk) {
        await window.AndroidUpdater.downloadAndInstallApk(androidApkUrl, latestVersion);
        setState({ status: 'installing', progressPercent: 100 });
        return;
      }
      if (window.Capacitor?.Plugins?.AppUpdater?.downloadAndInstall) {
        await window.Capacitor.Plugins.AppUpdater.downloadAndInstall({
          url: androidApkUrl,
          version: latestVersion,
        });
        setState({ status: 'installing', progressPercent: 100 });
        return;
      }
    } catch (err) {
      setState({
        status: 'error',
        progressPercent: 0,
        message: err instanceof Error ? err.message : 'In-app APK install failed. Please try again.',
      });
      return;
    }
  }

  // Path 2: Installed PWA / Web App — silent in-app cache refresh + Service Worker activation (zero browser redirect)
  setState({
    status: 'downloading',
    progressPercent: 40,
    message: null,
  });

  try {
    if (swRegistration) {
      await swRegistration.update().catch(() => {});
    }

    setState({ status: 'installing', progressPercent: 85 });

    // Clear outdated app caches so the newly installed bundle loads 100% fresh inside the app
    if (typeof window !== 'undefined' && 'caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(
        keys
          .filter((k) => !k.includes('google-fonts') && !k.includes('gstatic-fonts'))
          .map((k) => window.caches.delete(k)),
      );
    }

    setState({ status: 'installing', progressPercent: 100 });

    if (updateSWFn) {
      await updateSWFn(true);
      // Fallback reload if SW was already active and didn't trigger controllerchange
      setTimeout(() => {
        window.location.reload();
      }, 600);
      return;
    }

    window.location.reload();
  } catch {
    window.location.reload();
  }
}
