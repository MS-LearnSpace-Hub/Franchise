import React, { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, WifiOff, X } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { dismissInstall, promptInstall, useOnlineStatus, usePwaInstall } from './pwa';

/* -------------------------------------------------------------------------- */
/* iOS install guidance                                                       */
/* -------------------------------------------------------------------------- */

export const IosInstallDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => (
  <Modal
    open={open}
    onClose={onClose}
    title="Install MS LearnSpace"
    description="Add the app to your Home Screen to open it full screen, like a native app."
    footer={
      <button type="button" className="btn btn-primary" onClick={onClose}>
        Got it
      </button>
    }
  >
    <ol className="space-y-4 text-sm text-neutral-700">
      <li className="flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-semibold text-primary-700">1</span>
        <span>
          Open this page in <strong>Safari</strong>, then tap the{' '}
          <span className="inline-flex items-center gap-1 whitespace-nowrap font-medium">
            Share <Share className="h-4 w-4" aria-hidden="true" />
          </span>{' '}
          button in the toolbar.
        </span>
      </li>
      <li className="flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-semibold text-primary-700">2</span>
        <span>
          Scroll down and choose{' '}
          <span className="inline-flex items-center gap-1 whitespace-nowrap font-medium">
            Add to Home Screen <PlusSquare className="h-4 w-4" aria-hidden="true" />
          </span>
          .
        </span>
      </li>
      <li className="flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-semibold text-primary-700">3</span>
        <span>
          Tap <strong>Add</strong>. MS LearnSpace will appear on your Home Screen.
        </span>
      </li>
    </ol>
  </Modal>
);

/**
 * Install helper shared by the banner and the profile menu.
 * `install()` triggers the browser prompt, or opens the iOS guidance.
 */
export const useInstallAction = () => {
  const pwa = usePwaInstall();
  const [iosHelpOpen, setIosHelpOpen] = useState(false);

  const install = async () => {
    if (pwa.canPrompt) {
      await promptInstall();
    } else if (pwa.isIOS) {
      setIosHelpOpen(true);
    }
  };

  const dialog = <IosInstallDialog open={iosHelpOpen} onClose={() => setIosHelpOpen(false)} />;
  return { ...pwa, install, dialog };
};

/* -------------------------------------------------------------------------- */
/* Install banner                                                             */
/* -------------------------------------------------------------------------- */

/**
 * One-time, dismissible install suggestion. Hidden when the app is already
 * installed, when installation is not possible in this browser, or for 30
 * days after the user dismisses it.
 */
export const InstallBanner: React.FC = () => {
  const { showBanner, install, dialog, isIOS } = useInstallAction();
  const [ready, setReady] = useState(false);

  // Let the user settle in before suggesting installation.
  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 4000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <>
      {showBanner && ready && (
        <div
          role="region"
          aria-label="Install application"
          className="app-chrome no-print pointer-events-none fixed inset-x-0 bottom-[calc(var(--bottom-nav-h)+var(--safe-bottom)+0.5rem)] z-header flex justify-center px-3 md:bottom-4 md:justify-end md:px-4"
        >
          <div className="pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-xl border border-neutral-200 bg-white p-3 shadow-lg animate-slide-up">
            <img src="/icons/icon-192.png" alt="" className="h-10 w-10 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-neutral-900">Install MS LearnSpace</p>
              <p className="text-xs text-neutral-500">
                {isIOS ? 'Add it to your Home Screen for quick access.' : 'Open it from your home screen or desktop.'}
              </p>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={install}>
              {isIOS ? 'How' : 'Install'}
            </button>
            <button type="button" className="btn-icon h-8 w-8" aria-label="Dismiss install suggestion" onClick={dismissInstall}>
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      {dialog}
    </>
  );
};

/* -------------------------------------------------------------------------- */
/* Offline banner                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Makes the offline state unmistakable. Nothing is queued or faked while
 * offline: requests fail normally and the user is told nothing was saved.
 */
export const OfflineBanner: React.FC = () => {
  const online = useOnlineStatus();
  const [justRestored, setJustRestored] = useState(false);
  const [wasOffline, setWasOffline] = useState(false);

  useEffect(() => {
    if (!online) {
      setWasOffline(true);
      setJustRestored(false);
      return;
    }
    if (wasOffline) {
      setJustRestored(true);
      const timer = window.setTimeout(() => {
        setJustRestored(false);
        setWasOffline(false);
      }, 3500);
      return () => window.clearTimeout(timer);
    }
  }, [online, wasOffline]);

  if (online && !justRestored) return null;

  return (
    <div
      role="status"
      aria-live="assertive"
      className={`app-chrome no-print flex items-center justify-center gap-2 px-4 py-2 text-center text-[13px] font-medium ${
        online ? 'bg-accent-600 text-white' : 'bg-neutral-900 text-white'
      }`}
    >
      {online ? (
        'Back online.'
      ) : (
        <>
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>You are offline. Data cannot be loaded or saved until the connection returns.</span>
        </>
      )}
    </div>
  );
};

export const InstallMenuIcon = Download;
