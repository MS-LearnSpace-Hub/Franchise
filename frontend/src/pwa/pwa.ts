import { useSyncExternalStore } from 'react';
import { notify } from '../ui/feedback';

/* ==========================================================================
   Progressive Web App runtime
   --------------------------------------------------------------------------
   - Service-worker registration with an explicit, user-confirmed update flow
   - Install state (browser prompt, iOS guidance, already-installed detection)
   - Online / offline status
   The service worker itself is generated at build time (see vite.config.ts)
   and never caches API, upload or other authenticated responses.
   ========================================================================== */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface InstallState {
  /** The browser offered an install prompt that we can trigger. */
  canPrompt: boolean;
  /** Running as an installed app (standalone window / home-screen app). */
  isStandalone: boolean;
  /** iOS / iPadOS Safari: installable only through Share > Add to Home Screen. */
  isIOS: boolean;
  /** The user dismissed the install banner recently. */
  dismissed: boolean;
}

const DISMISS_KEY = 'ls.pwa.installDismissedAt';
const DISMISS_DAYS = 30;

const detectStandalone = (): boolean => {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: window-controls-overlay)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
};

const detectIOS = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const iDevice = /iPad|iPhone|iPod/.test(ua);
  // iPadOS reports itself as a Mac but exposes touch points.
  const iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  return iDevice || iPadOS;
};

const readDismissed = (): boolean => {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
};

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installState: InstallState = {
  canPrompt: false,
  isStandalone: detectStandalone(),
  isIOS: detectIOS(),
  dismissed: readDismissed(),
};
const installListeners = new Set<() => void>();

const setInstallState = (patch: Partial<InstallState>) => {
  installState = { ...installState, ...patch };
  installListeners.forEach((l) => l());
};

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Keep the event so the install button can trigger it on a user gesture.
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    setInstallState({ canPrompt: true });
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    setInstallState({ canPrompt: false, isStandalone: true });
  });

  window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', (event) => {
    setInstallState({ isStandalone: event.matches || detectStandalone() });
  });
}

/** Shows the browser's own install dialog. Resolves true if accepted. */
export const promptInstall = async (): Promise<boolean> => {
  if (!deferredPrompt) return false;
  const event = deferredPrompt;
  deferredPrompt = null;
  setInstallState({ canPrompt: false });
  await event.prompt();
  const choice = await event.userChoice;
  if (choice.outcome !== 'accepted') dismissInstall();
  return choice.outcome === 'accepted';
};

/** Remembers that the user declined, so the banner is not shown again soon. */
export const dismissInstall = () => {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
  setInstallState({ dismissed: true });
};

export interface PwaInstall extends InstallState {
  /** An install action can be offered (prompt available, or iOS guidance). */
  installAvailable: boolean;
  /** Whether the passive banner should be shown. */
  showBanner: boolean;
}

export const usePwaInstall = (): PwaInstall => {
  const snapshot = useSyncExternalStore(
    (listener) => {
      installListeners.add(listener);
      return () => {
        installListeners.delete(listener);
      };
    },
    () => installState,
    () => installState
  );
  const installAvailable = !snapshot.isStandalone && (snapshot.canPrompt || snapshot.isIOS);
  return { ...snapshot, installAvailable, showBanner: installAvailable && !snapshot.dismissed };
};

/* -------------------------------------------------------------------------- */
/* Online status                                                              */
/* -------------------------------------------------------------------------- */

const subscribeOnline = (listener: () => void) => {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
};

export const useOnlineStatus = (): boolean =>
  useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true
  );

/* -------------------------------------------------------------------------- */
/* Service worker                                                             */
/* -------------------------------------------------------------------------- */

let updatePrompted = false;

const offerUpdate = (worker: ServiceWorker) => {
  if (updatePrompted) return;
  updatePrompted = true;
  notify('A new version of MS LearnSpace is ready.', 'info', {
    duration: 0,
    action: {
      label: 'Update now',
      onClick: () => worker.postMessage({ type: 'SKIP_WAITING' }),
    },
  });
};

export const registerServiceWorker = () => {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    let reloading = false;
    const hadController = !!navigator.serviceWorker.controller;

    // The new worker took control (after the user chose "Update now"):
    // reload once so every tab runs the same asset version.
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading || !hadController) return;
      reloading = true;
      window.location.reload();
    });

    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => {
        if (registration.waiting && navigator.serviceWorker.controller) offerUpdate(registration.waiting);

        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(worker);
          });
        });

        const check = () => {
          if (navigator.onLine) registration.update().catch(() => undefined);
        };
        window.setInterval(check, 60 * 60 * 1000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') check();
        });
      })
      .catch((error) => {
        console.warn('Service worker registration failed', error);
      });
  });
};
