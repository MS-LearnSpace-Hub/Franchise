import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Inbox,
  Info,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

/* -------------------------------------------------------------------------- */
/* Button                                                                     */
/* -------------------------------------------------------------------------- */

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'success' | 'danger' | 'danger-outline' | 'link';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: React.ReactNode;
  block?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', loading = false, icon, block, className, children, disabled, type, ...rest }, ref) => (
    <button
      ref={ref}
      type={type ?? 'button'}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx('btn', `btn-${variant}`, size === 'sm' && 'btn-sm', size === 'lg' && 'btn-lg', block && 'btn-block', className)}
      {...rest}
    >
      {loading ? <span className="spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  )
);
Button.displayName = 'Button';

/* -------------------------------------------------------------------------- */
/* Page header                                                                */
/* -------------------------------------------------------------------------- */

export interface PageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  onBack?: () => void;
  backLabel?: string;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ title, subtitle, icon, actions, onBack, backLabel = 'Back', className }) => (
  <div className={cx('page-header', className)}>
    <div className="flex min-w-0 items-center gap-3">
      {onBack && (
        <button type="button" className="btn-icon border border-neutral-200 bg-white" onClick={onBack} aria-label={backLabel}>
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
      {icon && (
        <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 sm:flex" aria-hidden="true">
          {icon}
        </span>
      )}
      <div className="min-w-0">
        <h1 className="page-title truncate">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

/* -------------------------------------------------------------------------- */
/* Card                                                                       */
/* -------------------------------------------------------------------------- */

export interface CardProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  padded?: boolean;
}

export const Card: React.FC<CardProps> = ({ title, description, actions, footer, padded = true, className, children, ...rest }) => (
  <section className={cx('card', className)} {...rest}>
    {(title || actions) && (
      <header className="card-header">
        <div className="min-w-0">
          {title && <h2 className="section-title">{title}</h2>}
          {description && <p className="mt-0.5 text-sm text-neutral-500">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
    )}
    <div className={padded ? 'card-body' : undefined}>{children}</div>
    {footer && <footer className="card-footer">{footer}</footer>}
  </section>
);

/* -------------------------------------------------------------------------- */
/* Badge                                                                      */
/* -------------------------------------------------------------------------- */

export type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

export const Badge: React.FC<{ tone?: BadgeTone; dot?: boolean; className?: string; children: React.ReactNode }> = ({
  tone = 'neutral',
  dot,
  className,
  children,
}) => <span className={cx('badge', `badge-${tone}`, dot && 'badge-dot', className)}>{children}</span>;

const statusTones: Array<[RegExp, BadgeTone]> = [
  [/^(active|approved|paid|present|success|completed|verified|enabled|yes|open|cleared|deposited|live)$/i, 'success'],
  [/^(pending|partial|partially paid|draft|in progress|processing|scheduled|late|half day|on hold|submitted)$/i, 'warning'],
  [/^(inactive|rejected|unpaid|absent|failed|deleted|cancelled|canceled|disabled|no|closed|overdue|due|expired)$/i, 'danger'],
];

/** Maps a backend status string onto a consistent badge tone. */
export const StatusBadge: React.FC<{ status?: string | null; className?: string }> = ({ status, className }) => {
  const label = (status ?? '').toString().trim();
  if (!label) return <span className="text-neutral-400">—</span>;
  const tone = statusTones.find(([pattern]) => pattern.test(label))?.[1] ?? 'neutral';
  return (
    <Badge tone={tone} dot className={className}>
      {label}
    </Badge>
  );
};

/* -------------------------------------------------------------------------- */
/* Alert                                                                      */
/* -------------------------------------------------------------------------- */

const alertIcons = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: AlertCircle,
};

export const Alert: React.FC<{
  tone?: 'info' | 'success' | 'warning' | 'danger';
  title?: React.ReactNode;
  onDismiss?: () => void;
  className?: string;
  children?: React.ReactNode;
}> = ({ tone = 'info', title, onDismiss, className, children }) => {
  const Icon = alertIcons[tone];
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cx('alert', `alert-${tone}`, className)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5' : undefined}>{children}</div>}
      </div>
      {onDismiss && (
        <button type="button" aria-label="Dismiss" className="-m-1 rounded p-1 opacity-70 hover:opacity-100" onClick={onDismiss}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Loading, empty and error states                                            */
/* -------------------------------------------------------------------------- */

export const Spinner: React.FC<{ className?: string; label?: string }> = ({ className, label = 'Loading' }) => (
  <span role="status" aria-label={label} className={cx('spinner', className)} />
);

export const LoadingState: React.FC<{ label?: string; className?: string }> = ({ label = 'Loading…', className }) => (
  <div role="status" className={cx('flex items-center justify-center gap-3 px-6 py-12 text-sm text-neutral-500', className)}>
    <span className="spinner h-5 w-5 text-primary-600" aria-hidden="true" />
    {label}
  </div>
);

export const Skeleton: React.FC<{ className?: string }> = ({ className }) => (
  <span aria-hidden="true" className={cx('skeleton block', className)} />
);

export const TableSkeleton: React.FC<{ rows?: number; columns?: number }> = ({ rows = 6, columns = 5 }) => (
  <div role="status" aria-label="Loading data" className="table-wrap">
    <div className="border-b border-neutral-200 bg-neutral-50 px-3 py-3">
      <Skeleton className="h-3 w-40" />
    </div>
    {Array.from({ length: rows }).map((_, row) => (
      <div key={row} className="flex items-center gap-4 border-b border-neutral-100 px-3 py-3 last:border-b-0">
        {Array.from({ length: columns }).map((__, col) => (
          <Skeleton key={col} className={cx('h-3', col === 0 ? 'w-24' : 'flex-1', col > 2 && 'hidden sm:block')} />
        ))}
      </div>
    ))}
  </div>
);

export const PageSkeleton: React.FC = () => (
  <div role="status" aria-label="Loading page" className="page">
    <Skeleton className="mb-2 h-7 w-56" />
    <Skeleton className="mb-6 h-4 w-80 max-w-full" />
    <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
      <Skeleton className="h-24 rounded-xl" />
      <Skeleton className="hidden h-24 rounded-xl sm:block" />
      <Skeleton className="hidden h-24 rounded-xl sm:block" />
    </div>
    <TableSkeleton />
  </div>
);

export const EmptyState: React.FC<{
  title?: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}> = ({ title = 'Nothing to show yet', description, icon, action, className }) => (
  <div className={cx('empty-state', className)}>
    <span className="empty-state-icon" aria-hidden="true">
      {icon ?? <Inbox className="h-6 w-6" />}
    </span>
    <p className="empty-state-title">{title}</p>
    {description && <p className="empty-state-text">{description}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
);

export const ErrorState: React.FC<{
  title?: React.ReactNode;
  description?: React.ReactNode;
  onRetry?: () => void;
  className?: string;
}> = ({ title = 'Something went wrong', description, onRetry, className }) => (
  <div role="alert" className={cx('empty-state', className)}>
    <span className="empty-state-icon bg-danger-50 text-danger-500" aria-hidden="true">
      <AlertCircle className="h-6 w-6" />
    </span>
    <p className="empty-state-title">{title}</p>
    {description && <p className="empty-state-text">{description}</p>}
    {onRetry && (
      <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={onRetry}>
        Try again
      </button>
    )}
  </div>
);

/* -------------------------------------------------------------------------- */
/* Search input                                                               */
/* -------------------------------------------------------------------------- */

export interface SearchInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'type'> {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  label?: string;
  wrapperClassName?: string;
}

export const SearchInput: React.FC<SearchInputProps> = ({
  value,
  onChange,
  onClear,
  label = 'Search',
  placeholder = 'Search…',
  wrapperClassName,
  className,
  ...rest
}) => (
  <div className={cx('relative w-full sm:max-w-xs', wrapperClassName)}>
    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
    <input
      type="search"
      inputMode="search"
      aria-label={label}
      placeholder={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cx('input pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden', className)}
      {...rest}
    />
    {value && (
      <button
        type="button"
        aria-label="Clear search"
        className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
        onClick={() => (onClear ? onClear() : onChange(''))}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    )}
  </div>
);

/* -------------------------------------------------------------------------- */
/* Filter panel                                                               */
/* -------------------------------------------------------------------------- */

/**
 * Wraps a block of filter controls. Always visible on tablet/desktop; on
 * phones it collapses behind a "Filters" toggle so the data stays in view.
 */
export const FilterPanel: React.FC<{
  children: React.ReactNode;
  activeCount?: number;
  defaultOpen?: boolean;
  className?: string;
  title?: string;
}> = ({ children, activeCount = 0, defaultOpen = false, className, title = 'Filters' }) => {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  return (
    <div className={cx('card', className)}>
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-sm font-medium text-neutral-800 sm:hidden"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-neutral-500" aria-hidden="true" />
          {title}
          {activeCount > 0 && <span className="badge badge-primary">{activeCount}</span>}
        </span>
        <ChevronRight className={cx('h-4 w-4 text-neutral-400 transition-transform', open && 'rotate-90')} aria-hidden="true" />
      </button>
      <div id={panelId} className={cx('px-4 pb-4 sm:block sm:p-4', open ? 'block' : 'hidden')}>
        {children}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Tabs                                                                       */
/* -------------------------------------------------------------------------- */

export interface TabItem<T extends string = string> {
  id: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  count?: number;
  disabled?: boolean;
}

export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  className,
  ariaLabel,
}: {
  items: Array<TabItem<T>>;
  value: T;
  onChange: (id: T) => void;
  className?: string;
  ariaLabel?: string;
}) {
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const enabled = items.filter((item) => !item.disabled);
    const index = enabled.findIndex((item) => item.id === value);
    if (index === -1) return;
    const next = enabled[(index + (event.key === 'ArrowRight' ? 1 : enabled.length - 1)) % enabled.length];
    onChange(next.id);
    const target = event.currentTarget.querySelector<HTMLElement>(`[data-tab="${next.id}"]`);
    target?.focus();
  };

  return (
    <div role="tablist" aria-label={ariaLabel} className={cx('tabs', className)} onKeyDown={onKeyDown}>
      {items.map((item) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            data-tab={item.id}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            className="tab"
            onClick={() => onChange(item.id)}
          >
            {item.icon}
            {item.label}
            {typeof item.count === 'number' && <span className="badge badge-neutral">{item.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Pagination                                                                 */
/* -------------------------------------------------------------------------- */

const pageWindow = (page: number, totalPages: number): Array<number | 'gap'> => {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set<number>([1, totalPages, page, page - 1, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((p) => pages.add(p));
  if (page >= totalPages - 2) [totalPages - 1, totalPages - 2, totalPages - 3].forEach((p) => pages.add(p));
  const sorted = Array.from(pages).filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const out: Array<number | 'gap'> = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push('gap');
    out.push(p);
  });
  return out;
};

export interface PaginationProps {
  /** 1-based current page. */
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  totalItems?: number;
  pageSize?: number;
  pageSizeOptions?: number[];
  onPageSizeChange?: (size: number) => void;
  className?: string;
}

export const Pagination: React.FC<PaginationProps> = ({
  page,
  totalPages,
  onPageChange,
  totalItems,
  pageSize,
  pageSizeOptions,
  onPageSizeChange,
  className,
}) => {
  const safeTotal = Math.max(1, totalPages);
  const from = totalItems && pageSize ? Math.min((page - 1) * pageSize + 1, totalItems) : null;
  const to = totalItems && pageSize ? Math.min(page * pageSize, totalItems) : null;

  return (
    <nav aria-label="Pagination" className={cx('flex flex-col items-center gap-3 sm:flex-row sm:justify-between', className)}>
      <div className="flex items-center gap-3 text-sm text-neutral-600">
        {from !== null && to !== null && totalItems ? (
          <span>
            Showing <span className="font-medium text-neutral-900">{from}–{to}</span> of{' '}
            <span className="font-medium text-neutral-900">{totalItems}</span>
          </span>
        ) : (
          <span>
            Page <span className="font-medium text-neutral-900">{page}</span> of{' '}
            <span className="font-medium text-neutral-900">{safeTotal}</span>
          </span>
        )}
        {pageSizeOptions && onPageSizeChange && (
          <label className="flex items-center gap-2">
            <span className="sr-only sm:not-sr-only">Rows</span>
            <select
              className="select input-sm w-auto"
              value={pageSize}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              aria-label="Rows per page"
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="btn btn-secondary btn-sm px-2"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Previous</span>
        </button>
        <div className="hidden items-center gap-1 sm:flex">
          {pageWindow(page, safeTotal).map((item, index) =>
            item === 'gap' ? (
              <span key={`gap-${index}`} className="px-1 text-neutral-400" aria-hidden="true">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                aria-current={item === page ? 'page' : undefined}
                aria-label={`Page ${item}`}
                className={cx('btn btn-sm min-w-[2rem] px-2', item === page ? 'btn-primary' : 'btn-ghost')}
                onClick={() => onPageChange(item)}
              >
                {item}
              </button>
            )
          )}
        </div>
        <span className="px-2 text-sm text-neutral-600 sm:hidden">
          {page} / {safeTotal}
        </span>
        <button
          type="button"
          className="btn btn-secondary btn-sm px-2"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= safeTotal}
          aria-label="Next page"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
};

/* -------------------------------------------------------------------------- */
/* Breadcrumbs                                                                */
/* -------------------------------------------------------------------------- */

export interface Crumb {
  label: string;
  onClick?: () => void;
}

export const Breadcrumbs: React.FC<{ items: Crumb[]; className?: string }> = ({ items, className }) => (
  <nav aria-label="Breadcrumb" className={cx('min-w-0', className)}>
    <ol className="flex min-w-0 items-center gap-1 text-sm">
      {items.map((item, index) => {
        const last = index === items.length - 1;
        return (
          <li key={`${item.label}-${index}`} className={cx('flex items-center gap-1', last ? 'min-w-0' : 'hidden shrink-0 xl:flex')}>
            {index > 0 && <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-neutral-400 xl:block" aria-hidden="true" />}
            {last || !item.onClick ? (
              <span
                aria-current={last ? 'page' : undefined}
                className={cx('truncate', last ? 'font-semibold text-neutral-900' : 'text-neutral-500')}
              >
                {item.label}
              </span>
            ) : (
              <button type="button" className="truncate rounded text-neutral-500 hover:text-neutral-900" onClick={item.onClick}>
                {item.label}
              </button>
            )}
          </li>
        );
      })}
    </ol>
  </nav>
);

/* -------------------------------------------------------------------------- */
/* Dropdown menu                                                              */
/* -------------------------------------------------------------------------- */

export interface DropdownProps {
  /** Receives the props to spread on the trigger button. */
  trigger: (props: {
    onClick: () => void;
    'aria-expanded': boolean;
    'aria-haspopup': 'menu' | 'listbox' | 'dialog';
    'aria-controls': string;
  }) => React.ReactNode;
  children: (close: () => void) => React.ReactNode;
  align?: 'left' | 'right';
  role?: 'menu' | 'listbox' | 'dialog';
  menuClassName?: string;
  className?: string;
}

/** Click-outside / Escape aware popover used for menus and context pickers. */
export const Dropdown: React.FC<DropdownProps> = ({ trigger, children, align = 'right', role = 'menu', menuClassName, className }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        rootRef.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus();
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const items = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"], [role="option"]') ?? []);
        if (!items.length) return;
        event.preventDefault();
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next = event.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
        items[next].focus();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cx('relative', className)}>
      {trigger({
        onClick: () => setOpen((v) => !v),
        'aria-expanded': open,
        'aria-haspopup': role,
        'aria-controls': menuId,
      })}
      {open && (
        <div
          id={menuId}
          role={role}
          className={cx(
            'menu absolute top-full mt-1.5 max-h-[min(22rem,70dvh)] overflow-y-auto animate-fade-in',
            align === 'right' ? 'right-0' : 'left-0',
            menuClassName
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Form field                                                                 */
/* -------------------------------------------------------------------------- */

export const Field: React.FC<{
  label: React.ReactNode;
  htmlFor?: string;
  required?: boolean;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}> = ({ label, htmlFor, required, hint, error, className, children }) => (
  <div className={className}>
    <label htmlFor={htmlFor} className={cx('label', required && 'label-required')}>
      {label}
    </label>
    {children}
    {error ? <p className="field-error">{error}</p> : hint ? <p className="field-hint">{hint}</p> : null}
  </div>
);

export { cx };
