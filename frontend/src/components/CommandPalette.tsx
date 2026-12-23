import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search } from 'lucide-react';
import { Page } from '../App';
import { useAuth } from '../contexts/AuthContext';
import { getSearchEntries } from '../navigation';
import { useDialogBehaviour } from '../ui';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navigateTo: (page: Page) => void;
}

/**
 * Quick search across every module the signed-in user may open.
 * Opened with Ctrl/Cmd + K or the search button in the header.
 */
const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onClose, navigateTo }) => {
  const { hasPermission } = useAuth();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  useDialogBehaviour(panelRef, open, onClose);

  const entries = useMemo(() => getSearchEntries(hasPermission), [hasPermission]);

  const results = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return entries;
    return entries
      .filter((entry) => terms.every((term) => entry.keywords.includes(term)))
      .sort((a, b) => {
        const first = terms[0];
        const aStarts = a.title.toLowerCase().startsWith(first) ? 0 : 1;
        const bStarts = b.title.toLowerCase().startsWith(first) ? 0 : 1;
        return aStarts - bStarts;
      });
  }, [entries, query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!open) return null;

  const go = (page: Page) => {
    onClose();
    navigateTo(page);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => (results.length ? (index + 1) % results.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => (results.length ? (index - 1 + results.length) % results.length : 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const entry = results[activeIndex];
      if (entry) go(entry.page);
    }
  };

  return (
    <div
      className="app-chrome fixed inset-0 z-modal flex items-start justify-center bg-neutral-950/50 p-0 animate-fade-in sm:p-4 sm:pt-[12vh]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search modules"
        tabIndex={-1}
        className="flex h-full w-full flex-col overflow-hidden bg-white shadow-2xl outline-none sm:h-auto sm:max-h-[70vh] sm:max-w-xl sm:rounded-xl"
        style={{ paddingTop: 'var(--safe-top)' }}
      >
        <div className="flex items-center gap-3 border-b border-neutral-200 px-4">
          <Search className="h-5 w-5 shrink-0 text-neutral-400" aria-hidden="true" />
          <input
            data-autofocus
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-results"
            aria-activedescendant={results[activeIndex] ? `command-option-${activeIndex}` : undefined}
            aria-label="Search modules"
            placeholder="Search modules and pages…"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            className="h-14 min-w-0 flex-1 !border-0 bg-transparent text-[15px] !shadow-none !ring-0 placeholder:text-neutral-400 [&::-webkit-search-cancel-button]:hidden"
          />
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
        <ul id="command-palette-results" ref={listRef} role="listbox" aria-label="Results" className="flex-1 overflow-y-auto p-2">
          {results.length === 0 && (
            <li className="px-3 py-10 text-center text-sm text-neutral-500">
              No modules match “{query}”.
            </li>
          )}
          {results.map((entry, index) => {
            const Icon = entry.icon;
            const active = index === activeIndex;
            return (
              <li key={entry.id} role="presentation">
                <button
                  type="button"
                  id={`command-option-${index}`}
                  role="option"
                  aria-selected={active}
                  data-index={index}
                  tabIndex={-1}
                  onMouseMove={() => setActiveIndex(index)}
                  onClick={() => go(entry.page)}
                  className={`flex min-h-[2.75rem] w-full items-center gap-3 rounded-lg px-3 py-2 text-left ${active ? 'bg-primary-50' : ''}`}
                >
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${active ? 'bg-white text-primary-700' : 'bg-neutral-100 text-neutral-500'}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm font-medium ${active ? 'text-primary-900' : 'text-neutral-900'}`}>{entry.title}</span>
                    <span className="block truncate text-xs text-neutral-500">{entry.path}</span>
                  </span>
                  {active && <CornerDownLeft className="hidden h-4 w-4 shrink-0 text-primary-500 sm:block" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="hidden items-center gap-4 border-t border-neutral-200 bg-neutral-50 px-4 py-2 text-xs text-neutral-500 sm:flex">
          <span><kbd className="rounded border border-neutral-200 bg-white px-1">↑</kbd> <kbd className="rounded border border-neutral-200 bg-white px-1">↓</kbd> to move</span>
          <span><kbd className="rounded border border-neutral-200 bg-white px-1">Enter</kbd> to open</span>
          <span><kbd className="rounded border border-neutral-200 bg-white px-1">Esc</kbd> to close</span>
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;
