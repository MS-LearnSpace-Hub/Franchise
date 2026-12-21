import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

/* ==========================================================================
   Toasts and confirmation dialogs
   --------------------------------------------------------------------------
   Imperative, framework-free API so any module can call it from an event
   handler without wiring props or context:

     notify('Saved successfully');                 // tone inferred from text
     notify('Could not load data', 'error');
     if (!(await confirmDialog('Delete this record?'))) return;

   <FeedbackHost /> is mounted once at the application root.
   ========================================================================== */

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  createdAt: number;
  duration: number;
  action?: { label: string; onClick: () => void };
}

interface ConfirmOptions {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
}

interface ConfirmRequest extends ConfirmOptions {
  id: number;
  message: string;
  resolve: (value: boolean) => void;
}

interface FeedbackState {
  toasts: ToastItem[];
  confirm: ConfirmRequest | null;
}

const FLASH_KEY = 'ls.flash';
const FLASH_MAX_AGE = 8000;

let state: FeedbackState = { toasts: [], confirm: null };
let nextId = 1;
const listeners = new Set<() => void>();
const confirmQueue: ConfirmRequest[] = [];

const emit = () => listeners.forEach((l) => l());
const setState = (patch: Partial<FeedbackState>) => {
  state = { ...state, ...patch };
  emit();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getSnapshot = () => state;

/** Guess the tone of a plain message (used when replacing window.alert). */
export const inferTone = (message: string): ToastTone => {
  const text = message.toLowerCase();
  if (/(fail|error|invalid|unable|could not|couldn't|cannot|can't|denied|wrong|not found|unauthori|forbidden|expired|exceed|already exist|insufficient)/.test(text)) {
    return 'error';
  }
  if (/(success|saved|updated|created|deleted|removed|added|assigned|uploaded|imported|sent|approved|completed|generated|copied|promoted|restored)/.test(text)) {
    return 'success';
  }
  if (/(please|required|select|must|should|enter |choose|missing|no .* (found|selected|available)|warning|at least|cannot be empty)/.test(text)) {
    return 'warning';
  }
  return 'info';
};

/* Toasts survive a full page reload for a few seconds, because several
   screens show a message and immediately call window.location.reload(). */
const persistFlash = () => {
  try {
    const now = Date.now();
    const pending = state.toasts
      .filter((t) => !t.action && now - t.createdAt < FLASH_MAX_AGE)
      .map(({ message, tone, createdAt }) => ({ message, tone, createdAt }));
    if (pending.length) sessionStorage.setItem(FLASH_KEY, JSON.stringify(pending));
    else sessionStorage.removeItem(FLASH_KEY);
  } catch {
    /* storage unavailable: toasts simply do not survive a reload */
  }
};

const restoreFlash = () => {
  try {
    const raw = sessionStorage.getItem(FLASH_KEY);
    if (!raw) return;
    sessionStorage.removeItem(FLASH_KEY);
    const now = Date.now();
    const items = (JSON.parse(raw) as Array<{ message: string; tone: ToastTone; createdAt: number }>)
      .filter((t) => now - t.createdAt < FLASH_MAX_AGE)
      .map((t) => ({ id: nextId++, message: t.message, tone: t.tone, createdAt: now, duration: 4000 }));
    if (items.length) setState({ toasts: [...state.toasts, ...items] });
  } catch {
    /* ignore malformed flash payloads */
  }
};

export const dismissToast = (id: number) => {
  setState({ toasts: state.toasts.filter((t) => t.id !== id) });
  persistFlash();
};

export function notify(
  message: unknown,
  tone?: ToastTone,
  options?: { duration?: number; action?: { label: string; onClick: () => void } }
): number {
  const text = typeof message === 'string' ? message : String(message ?? '');
  const resolvedTone = tone ?? inferTone(text);
  const duration = options?.duration ?? (resolvedTone === 'error' ? 7000 : 4500);
  const item: ToastItem = {
    id: nextId++,
    message: text,
    tone: resolvedTone,
    createdAt: Date.now(),
    duration,
    action: options?.action,
  };
  // Keep the stack short; identical consecutive messages are collapsed.
  const deduped = state.toasts.filter((t) => t.message !== text).slice(-3);
  setState({ toasts: [...deduped, item] });
  persistFlash();
  return item.id;
}

notify.success = (message: unknown) => notify(message, 'success');
notify.error = (message: unknown) => notify(message, 'error');
notify.warning = (message: unknown) => notify(message, 'warning');
notify.info = (message: unknown) => notify(message, 'info');

const showNextConfirm = () => {
  if (state.confirm) return;
  const next = confirmQueue.shift();
  if (next) setState({ confirm: next });
};

/** Promise-based replacement for window.confirm. Resolves true on confirm. */
export function confirmDialog(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const inferredDanger = /(delete|remove|inactive|deactivate|revoke|discard|cancel receipt|reject|reset|permanent)/i.test(message);
    confirmQueue.push({
      id: nextId++,
      message,
      resolve,
      tone: options.tone ?? (inferredDanger ? 'danger' : 'default'),
      ...options,
    });
    showNextConfirm();
  });
}

const settleConfirm = (value: boolean) => {
  const current = state.confirm;
  if (!current) return;
  setState({ confirm: null });
  current.resolve(value);
  showNextConfirm();
};

/* -------------------------------------------------------------------------- */

const toneStyles: Record<ToastTone, { icon: React.ReactNode; bar: string }> = {
  success: { icon: <CheckCircle2 className="h-5 w-5 text-accent-600" aria-hidden="true" />, bar: 'bg-accent-500' },
  error: { icon: <XCircle className="h-5 w-5 text-danger-600" aria-hidden="true" />, bar: 'bg-danger-500' },
  warning: { icon: <AlertTriangle className="h-5 w-5 text-warning-600" aria-hidden="true" />, bar: 'bg-warning-500' },
  info: { icon: <Info className="h-5 w-5 text-primary-600" aria-hidden="true" />, bar: 'bg-primary-500' },
};

const Toast: React.FC<{ toast: ToastItem }> = ({ toast }) => {
  useEffect(() => {
    if (toast.duration <= 0) return;
    const timer = window.setTimeout(() => dismissToast(toast.id), toast.duration);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.duration]);

  const tone = toneStyles[toast.tone];

  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      className="pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-lg border border-neutral-200 bg-white py-3 pl-4 pr-2 shadow-lg animate-slide-up"
    >
      <span className={`absolute inset-y-0 left-0 w-1 ${tone.bar}`} aria-hidden="true" />
      <span className="mt-0.5 shrink-0">{tone.icon}</span>
      <div className="min-w-0 flex-1">
        <p className="whitespace-pre-line break-words text-sm text-neutral-800">{toast.message}</p>
        {toast.action && (
          <button
            type="button"
            className="mt-1.5 text-sm font-semibold text-primary-700 hover:underline"
            onClick={() => {
              toast.action?.onClick();
              dismissToast(toast.id);
            }}
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        aria-label="Dismiss notification"
        className="btn-icon -mt-1 h-8 w-8 text-neutral-400"
        onClick={() => dismissToast(toast.id)}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
};

const ConfirmView: React.FC<{ request: ConfirmRequest }> = ({ request }) => {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<Element | null>(null);

  useEffect(() => {
    previousFocus.current = document.activeElement;
    confirmRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        settleConfirm(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (previousFocus.current instanceof HTMLElement) previousFocus.current.focus();
    };
  }, [request.id]);

  const danger = request.tone === 'danger';

  return (
    <div
      className="modal-overlay !z-toast"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) settleConfirm(false);
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        className="modal-panel sm:max-w-md animate-slide-up"
      >
        <div className="flex gap-3.5 px-5 pb-4 pt-5">
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${danger ? 'bg-danger-50 text-danger-600' : 'bg-primary-50 text-primary-600'}`}
            aria-hidden="true"
          >
            {danger ? <AlertTriangle className="h-5 w-5" /> : <Info className="h-5 w-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="confirm-title" className="modal-title">
              {request.title ?? (danger ? 'Please confirm' : 'Confirm action')}
            </h2>
            <p id="confirm-message" className="mt-1 whitespace-pre-line break-words text-sm text-neutral-600">
              {request.message}
            </p>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={() => settleConfirm(false)}>
            {request.cancelLabel ?? 'Cancel'}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => settleConfirm(true)}
          >
            {request.confirmLabel ?? 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
};

export const FeedbackHost: React.FC = () => {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    restoreFlash();
  }, []);

  return (
    <>
      <div
        aria-live="polite"
        className="no-print pointer-events-none fixed inset-x-0 top-0 z-toast flex flex-col items-center gap-2 px-3 pt-[calc(var(--safe-top)+0.75rem)] sm:inset-x-auto sm:right-4 sm:top-4 sm:w-[24rem] sm:items-end sm:px-0 sm:pt-0"
      >
        {snapshot.toasts.map((toast) => (
          <Toast key={toast.id} toast={toast} />
        ))}
      </div>
      {snapshot.confirm && <ConfirmView request={snapshot.confirm} />}
    </>
  );
};
