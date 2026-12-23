import React, { useMemo } from 'react';
import { Menu } from 'lucide-react';
import { Page } from '../App';
import { useAuth } from '../contexts/AuthContext';
import { findTrail, getVisibleSections, useNavFeatures } from '../navigation';

interface MobileNavProps {
  currentPage: Page;
  navigateTo: (page: Page) => void;
  onOpenMenu: () => void;
  menuOpen: boolean;
}

/**
 * Bottom tab bar for phones: the sections the user can open most directly,
 * plus "Menu" for everything else (opens the navigation drawer).
 */
const MobileNav: React.FC<MobileNavProps> = ({ currentPage, navigateTo, onOpenMenu, menuOpen }) => {
  const { hasPermission } = useAuth();
  const navFeatures = useNavFeatures();
  const tabs = useMemo(
    () => getVisibleSections(hasPermission).filter((section) => section.placement === 'main').slice(0, 4),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasPermission, navFeatures]
  );
  const activeSectionId = findTrail(currentPage).section?.id;

  return (
    <nav
      aria-label="Primary"
      className="app-chrome no-print z-header shrink-0 border-t border-neutral-200 bg-white md:hidden"
      style={{ paddingBottom: 'var(--safe-bottom)' }}
    >
      <ul className="flex h-[var(--bottom-nav-h)] items-stretch">
        {tabs.map((section) => {
          const Icon = section.icon;
          const active = !menuOpen && section.id === activeSectionId;
          return (
            <li key={section.id} className="min-w-0 flex-1">
              <a
                href={`#${section.page}`}
                aria-current={active ? 'page' : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  navigateTo(section.page);
                }}
                className={`relative flex h-full flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium ${active ? 'text-primary-700' : 'text-neutral-500'}`}
              >
                {active && <span className="absolute inset-x-5 top-0 h-0.5 rounded-b bg-primary-600" aria-hidden="true" />}
                <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.9} aria-hidden="true" />
                <span className="max-w-full truncate">{section.shortTitle ?? section.title}</span>
              </a>
            </li>
          );
        })}
        <li className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMenu}
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            className={`flex h-full w-full flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium ${menuOpen ? 'text-primary-700' : 'text-neutral-500'}`}
          >
            <Menu className="h-5 w-5" strokeWidth={1.9} aria-hidden="true" />
            <span>Menu</span>
          </button>
        </li>
      </ul>
    </nav>
  );
};

export default MobileNav;
