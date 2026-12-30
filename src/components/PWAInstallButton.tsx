import { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ variant = 'footer' }: { variant?: 'footer' | 'drawer' }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Automatically suppress when running inside installed standalone app
  if (isInstalled) return null;

  const buttonClass =
    variant === 'drawer'
      ? 'w-full mt-2 px-3 py-2.5 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors'
      : 'mt-3 px-3.5 py-2 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors';

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button type="button" onClick={handleClick} className={buttonClass}>
        {isInstallable ? <Download className="w-3.5 h-3.5" /> : <Smartphone className="w-3.5 h-3.5" />}
        {isInstallable ? 'Install Siya Chiya App' : isIOS ? 'Install on iPhone / iPad' : 'Get Mobile App'}
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install Siya Chiya App"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-sm rounded-xl bg-white border border-[#E6DEC8] p-6 space-y-4 text-[#231710]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-[#6B584B]">Siya Chiya Mobile App</p>
                <h3 className="font-serif text-lg font-semibold mt-0.5">
                  {isIOS ? 'Install on iPhone / iPad' : 'Add to Home Screen'}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close install guide"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-[#6B584B] hover:bg-[#F2EDE4]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-sm text-[#4A3B31] space-y-2 list-decimal pl-5">
                <li>
                  Tap the <strong>Share</strong> button in your Safari toolbar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong>Add</strong> to launch Siya Chiya like a native app.
                </li>
              </ol>
            ) : (
              <ol className="text-sm text-[#4A3B31] space-y-2 list-decimal pl-5">
                <li>
                  Open Siya Chiya in Chrome or Edge on your phone or computer.
                </li>
                <li>
                  Open the browser menu (<strong>⋮</strong>) and tap <strong>Install App</strong> or{' '}
                  <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Siya Chiya installs directly to your home screen with full-screen app mode.
                </li>
              </ol>
            )}

            {!isIOS && (
              <a
                href="/api/download-app"
                className="w-full py-2.5 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Download Android APK Directly
              </a>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2.5 rounded-lg bg-[#3B2314] hover:bg-[#231710] text-white text-xs font-semibold"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 md:bottom-4 left-4 right-4 md:right-auto z-50 flex items-center gap-2 rounded-lg bg-[#3B2314] border border-[#C89B6E]/40 px-3.5 py-2 text-xs font-medium text-[#FAF8F4] shadow-lg no-print"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#C89B6E]" />
      Offline Mode — Cached menu is shown. Reconnect to place orders.
    </div>
  );
}
