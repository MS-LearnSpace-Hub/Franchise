import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Keeps keyboard focus inside `ref` while `active`, closes on Escape and
 * returns focus to the previously focused element afterwards.
 */
export function useDialogBehaviour(
  ref: React.RefObject<HTMLElement | null>,
  active: boolean,
  onClose?: () => void
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!active) return;
    const node = ref.current;
    const previous = document.activeElement;

    if (node && !node.contains(document.activeElement)) {
      const first = node.querySelector<HTMLElement>('[data-autofocus]') ?? node;
      first.focus({ preventScroll: true });
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab' || !node) return;
      const items = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement
      );
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === node)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (previous instanceof HTMLElement && document.contains(previous)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [active, ref]);
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  footer?: React.ReactNode;
  /** Set false for flows that must not be dismissed by clicking the backdrop. */
  closeOnBackdrop?: boolean;
  hideClose?: boolean;
  bodyClassName?: string;
  children: React.ReactNode;
}

const sizeClass: Record<NonNullable<ModalProps['size']>, string> = {
  sm: '',
  md: 'modal-panel-md',
  lg: 'modal-panel-lg',
  xl: 'modal-panel-xl',
};

/**
 * Accessible dialog. Centered on tablet/desktop, bottom sheet on phones.
 * The body scrolls; header and footer stay in view.
 */
export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  description,
  size = 'sm',
  footer,
  closeOnBackdrop = true,
  hideClose = false,
  bodyClassName = '',
  children,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useDialogBehaviour(panelRef, open, onClose);

  if (!open) return null;

  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`modal-panel ${sizeClass[size]} animate-sheet-up outline-none sm:animate-slide-up`}
      >
        {(title || !hideClose) && (
          <div className="modal-header">
            <div className="min-w-0">
              {title && (
                <h2 id={titleId} className="modal-title">
                  {title}
                </h2>
              )}
              {description && (
                <p id={descriptionId} className="mt-0.5 text-sm text-neutral-500">
                  {description}
                </p>
              )}
            </div>
            {!hideClose && (
              <button type="button" className="btn-icon -mr-1.5 -mt-1" aria-label="Close dialog" onClick={onClose}>
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        <div className={`modal-body ${bodyClassName}`}>{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
};

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  side?: 'left' | 'right';
  widthClassName?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

/** Side panel for secondary navigation, filters and detail views. */
export const Drawer: React.FC<DrawerProps> = ({
  open,
  onClose,
  title,
  side = 'right',
  widthClassName = 'w-[22rem]',
  children,
  footer,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialogBehaviour(panelRef, open, onClose);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 z-modal flex bg-neutral-950/50 animate-fade-in ${side === 'right' ? 'justify-end' : 'justify-start'}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className={`flex h-full max-w-[92vw] flex-col bg-white shadow-2xl outline-none ${widthClassName} ${side === 'left' ? 'animate-drawer-in' : 'animate-fade-in'}`}
      >
        <div className="modal-header pt-[calc(var(--safe-top)+0.875rem)]">
          <h2 id={titleId} className="modal-title">
            {title}
          </h2>
          <button type="button" className="btn-icon -mr-1.5 -mt-1" aria-label="Close panel" onClick={onClose}>
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {footer && <div className="modal-footer pb-[calc(var(--safe-bottom)+0.75rem)]">{footer}</div>}
      </div>
    </div>
  );
};

export default Modal;
