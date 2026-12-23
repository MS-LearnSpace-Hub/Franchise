import React, { useMemo, useRef } from 'react';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Page } from '../App';
import { useAuth } from '../contexts/AuthContext';
import Learnspacelogo1 from '../images/Learnspacelogo1.png';
import { findTrail, getVisibleSections, useNavFeatures, VisibleSection } from '../navigation';
import { useDialogBehaviour } from '../ui';

interface SidebarProps {
  /** Mobile / tablet drawer state. */
  isOpen: boolean;
  onClose: () => void;
  /** Desktop icon-rail state. */
  collapsed: boolean;
  onToggleCollapsed: () => void;
  navigateTo: (page: Page) => void;
  currentPage: Page;
}

interface SidebarBodyProps {
  sections: VisibleSection[];
  currentPage: Page;
  activeSectionId?: string;
  collapsed: boolean;
  onNavigate: (page: Page) => void;
}

const SidebarBody: React.FC<SidebarBodyProps> = ({ sections, currentPage, activeSectionId, collapsed, onNavigate }) => {
  // The sidebar lists top-level modules only. Each module's own screens are
  // reached from its landing page (tabs / module tiles), quick search and
  // breadcrumbs, so they are deliberately not repeated here.
  const renderSection = (section: VisibleSection) => {
    const Icon = section.icon;
    const isActive = section.id === activeSectionId || section.page === currentPage;

    return (
      <li key={section.id}>
        <a
          href={`#${section.page}`}
          title={collapsed ? section.title : undefined}
          aria-current={section.page === currentPage ? 'page' : isActive ? 'true' : undefined}
          onClick={(event) => {
            event.preventDefault();
            onNavigate(section.page);
          }}
          className={`group flex min-h-[2.5rem] min-w-0 items-center gap-3 rounded-lg text-sm font-medium ${collapsed ? 'justify-center px-0' : 'px-3'} ${
            isActive ? 'nav-active bg-primary-50 text-primary-800' : 'text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900'
          }`}
        >
          <Icon
            className={`h-[1.125rem] w-[1.125rem] shrink-0 ${isActive ? 'nav-active-icon text-primary-600' : 'text-neutral-500 group-hover:text-neutral-700'}`}
            strokeWidth={1.9}
            aria-hidden="true"
          />
          {collapsed ? <span className="sr-only">{section.title}</span> : <span className="truncate">{section.title}</span>}
        </a>
      </li>
    );
  };

  const main = sections.filter((s) => s.placement === 'main');
  const footer = sections.filter((s) => s.placement === 'footer');

  return (
    <nav aria-label="Main navigation" className={`flex-1 overflow-y-auto overscroll-contain py-3 ${collapsed ? 'px-2' : 'px-3'}`}>
      <ul className="space-y-0.5">{main.map(renderSection)}</ul>
      {footer.length > 0 && (
        <>
          <div className="my-3 h-px bg-neutral-200" />
          {!collapsed && <p className="eyebrow px-3 pb-1.5">Account &amp; system</p>}
          <ul className="space-y-0.5">{footer.map(renderSection)}</ul>
        </>
      )}
    </nav>
  );
};

const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose, collapsed, onToggleCollapsed, navigateTo, currentPage }) => {
  const { hasPermission } = useAuth();
  const navFeatures = useNavFeatures();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sections = useMemo(() => getVisibleSections(hasPermission), [hasPermission, navFeatures]);
  const activeSectionId = useMemo(() => findTrail(currentPage).section?.id, [currentPage]);
  const drawerRef = useRef<HTMLDivElement>(null);
  useDialogBehaviour(drawerRef, isOpen, onClose);

  const brand = (compact: boolean) => (
    <a
      href="#dashboard"
      onClick={(event) => {
        event.preventDefault();
        navigateTo('dashboard');
        onClose();
      }}
      className="flex min-w-0 items-center gap-2.5 rounded-lg"
      aria-label="MS LearnSpace home"
    >
      <img src={Learnspacelogo1} alt="" className="h-9 w-9 shrink-0 object-contain" />
      {!compact && (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[15px] font-semibold tracking-tight text-neutral-900">MS LearnSpace</span>
          <span className="block truncate text-[11px] font-medium text-neutral-500">School ERP</span>
        </span>
      )}
    </a>
  );

  return (
    <>
      {/* Desktop: persistent, collapsible to an icon rail */}
      <aside
        className={`app-chrome hidden shrink-0 flex-col border-r border-neutral-200 bg-white transition-[width] duration-200 lg:flex ${collapsed ? 'w-[var(--sidebar-w-collapsed)]' : 'w-[var(--sidebar-w)]'}`}
      >
        <div className={`flex h-[var(--header-h)] shrink-0 items-center border-b border-neutral-200 ${collapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
          {brand(collapsed)}
        </div>
        <SidebarBody
          sections={sections}
          currentPage={currentPage}
          activeSectionId={activeSectionId}
          collapsed={collapsed}
          onNavigate={navigateTo}
        />
        <div className={`shrink-0 border-t border-neutral-200 p-2 ${collapsed ? 'flex justify-center' : ''}`}>
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-pressed={collapsed}
            title={collapsed ? 'Expand sidebar' : undefined}
            className={`flex min-h-[2.25rem] items-center gap-3 rounded-lg text-[13px] font-medium text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800 ${collapsed ? 'w-10 justify-center' : 'w-full px-3'}`}
          >
            {collapsed ? <PanelLeftOpen className="h-[1.125rem] w-[1.125rem]" aria-hidden="true" /> : <PanelLeftClose className="h-[1.125rem] w-[1.125rem]" aria-hidden="true" />}
            {!collapsed && <span>Collapse</span>}
          </button>
        </div>
      </aside>

      {/* Phone / tablet: drawer */}
      {isOpen && (
        <div
          className="app-chrome fixed inset-0 z-drawer bg-neutral-950/50 animate-fade-in lg:hidden"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            tabIndex={-1}
            className="flex h-full w-[18.5rem] max-w-[86vw] flex-col bg-white shadow-2xl outline-none animate-drawer-in"
            style={{ paddingTop: 'var(--safe-top)', paddingBottom: 'var(--safe-bottom)', paddingLeft: 'var(--safe-left)' }}
          >
            <div className="flex h-[var(--header-h)] shrink-0 items-center justify-between border-b border-neutral-200 pl-4 pr-2">
              {brand(false)}
              <button type="button" className="btn-icon" aria-label="Close menu" onClick={onClose}>
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <SidebarBody
              sections={sections}
              currentPage={currentPage}
              activeSectionId={activeSectionId}
              collapsed={false}
              onNavigate={(page) => {
                navigateTo(page);
                onClose();
              }}
            />
          </div>
        </div>
      )}
    </>
  );
};

export default Sidebar;
