import React from 'react';
import { ChevronRight } from 'lucide-react';

export interface LauncherItem {
  id: string;
  name: string;
  icon: React.ReactNode;
  /** Tailwind background / text classes for the icon chip. */
  iconBg?: string;
  iconColor?: string;
  description?: string;
  comingSoon?: boolean;
  onClick?: () => void;
}

/** Grid of module tiles used by every section landing page. */
export const ModuleGrid: React.FC<{ items: LauncherItem[]; emptyMessage?: string }> = ({
  items,
  emptyMessage = 'No modules are available for your account.',
}) => {
  if (items.length === 0) {
    return (
      <div className="card">
        <div className="empty-state">
          <p className="empty-state-title">Nothing here yet</p>
          <p className="empty-state-text">{emptyMessage}</p>
        </div>
      </div>
    );
  }

  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            onClick={item.onClick}
            disabled={item.comingSoon}
            className="module-tile group h-full"
          >
            <span
              className={`module-tile-icon [&>svg]:h-5 [&>svg]:w-5 ${item.iconBg ?? 'bg-primary-50'} ${item.iconColor ?? 'text-primary-700'}`}
              aria-hidden="true"
            >
              {item.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="module-tile-title">{item.name}</span>
              {item.comingSoon ? (
                <span className="module-tile-meta">Coming soon</span>
              ) : item.description ? (
                <span className="module-tile-meta line-clamp-2">{item.description}</span>
              ) : null}
            </span>
            {!item.comingSoon && (
              <ChevronRight
                className="h-4 w-4 shrink-0 text-neutral-300 transition-transform group-hover:translate-x-0.5 group-hover:text-primary-600"
                aria-hidden="true"
              />
            )}
          </button>
        </li>
      ))}
    </ul>
  );
};

/** Page frame for a section landing page: title block plus content. */
export const LauncherPage: React.FC<{
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, subtitle, icon, actions, children }) => (
  <div className="page">
    <div className="page-header">
      <div className="flex min-w-0 items-center gap-3">
        {icon && (
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 [&>svg]:h-5 [&>svg]:w-5"
            aria-hidden="true"
          >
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
    {children}
  </div>
);
