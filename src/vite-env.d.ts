/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

export interface AndroidNativeUpdaterBridge {
  downloadAndInstallApk: (apkUrl: string, version: string) => void | Promise<void>;
  getInstalledVersion?: () => string;
}

export interface CapacitorUpdaterPlugin {
  downloadAndInstall?: (options: { url: string; version: string }) => Promise<void>;
}

declare global {
  const __APP_VERSION__: string;
  const __APP_BUILD_ID__: string;

  interface Window {
    AndroidUpdater?: AndroidNativeUpdaterBridge;
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
      Plugins?: {
        AppUpdater?: CapacitorUpdaterPlugin;
      };
    };
  }
}

export {};
