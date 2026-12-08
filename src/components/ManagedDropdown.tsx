import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './Dropdown.css';
import './managedDropdown.css';

export interface ManagedDropdownOption {
  id: string;
  label: string;
  sublabel?: string;
}

interface ManagedDropdownProps {
  value: string;
  options: ManagedDropdownOption[];
  placeholder: string;
  onChange: (id: string) => void;
  onAddNew?: () => void;
  addLabel?: string;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  disabled?: boolean;
  underlineClass?: string; // kept for backwards compatibility; unused now that every dropdown shares erp-dropdown's own underline trigger
  /** Extra class on the portal-rendered menu only (the trigger/chevron are
   * normal in-flow DOM and already pick up ancestor scoping like .pur-page;
   * the menu itself portals to document.body, so a caller that wants to
   * theme just its own menu — e.g. Purchasing's teal accent — passes a
   * class here instead of relying on nesting). */
  menuClassName?: string;
}

/** A richer, searchable picker used anywhere a plain <select> isn't enough —
 * shows a label + sublabel per row, and (when the caller supplies the
 * handlers) a "+ Add New" action plus per-row edit/delete icons, so the
 * underlying master record can be managed without leaving the screen.
 *
 * The trigger itself is a real text input — same combobox pattern as
 * SearchableDropdown.tsx: typing directly into it filters the list, there is
 * no separate search box inside the menu. Focusing the field opens the
 * panel and selects the current text so the first keystroke replaces it;
 * clearing it shows every option again. This reuses the exact same
 * erp-dropdown-* classes/markup as Dropdown.tsx and SearchableDropdown.tsx
 * (see Dropdown.css — the one canonical stylesheet for every dropdown in
 * the app), so the trigger, chevron, menu, item rows, selected-state and
 * check mark all look identical everywhere. managedDropdown.css only adds
 * what that stylesheet doesn't otherwise cover: the panel's own
 * search-above-list layout and the per-row Edit/Delete icon buttons.
 *
 * The panel is rendered through a portal into document.body, positioned by
 * the trigger's own bounding rect, instead of living inside the normal DOM
 * flow next to the trigger. Several callers place this inside a scrollable
 * table wrapper (overflow-x: auto also clips the Y axis per the CSS spec),
 * and an in-flow absolutely-positioned panel would get cut off there — the
 * exact "dropdown menus getting clipped" class of bug this app has hit
 * before. A portal escapes every ancestor's overflow/clipping entirely. */
export function ManagedDropdown({
  value,
  options,
  placeholder,
  onChange,
  onAddNew,
  addLabel = '+ Add New',
  onEdit,
  onDelete,
  disabled,
  menuClassName,
}: ManagedDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.id === value);
  const selectedLabel = selected ? selected.label : '';

  const reposition = useCallback(() => {
    const r = wrapRef.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 260) });
  }, []);

  function openPanel() {
    reposition();
    setQuery(selectedLabel);
    setOpen(true);
  }

  function closePanel() {
    setOpen(false);
  }

  useLayoutEffect(() => {
    if (open) reposition();
  }, [open, reposition]);

  useEffect(() => {
    if (!open) return;
    function onDocMouseDown(e: MouseEvent) {
      const t = e.target as Node;
      if (wrapRef.current?.contains(t)) return;
      if (panelRef.current?.contains(t)) return;
      closePanel();
    }
    function onScrollOrResize() {
      closePanel();
    }
    document.addEventListener('mousedown', onDocMouseDown);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const trimmed = query.trim();
  const filtered = useMemo(() => {
    if (!trimmed) return options;
    const term = trimmed.toLowerCase();
    return options.filter((o) => o.label.toLowerCase().includes(term) || (o.sublabel || '').toLowerCase().includes(term));
  }, [options, trimmed]);

  function select(o: ManagedDropdownOption) {
    onChange(o.id);
    closePanel();
  }

  function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (disabled) return;
    if (e.key === 'Escape') { closePanel(); inputRef.current?.blur(); }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered.length > 0) select(filtered[0]);
    }
  }

  return (
    <div ref={wrapRef} className={`erp-dropdown mdd-wrap${open ? ' open' : ''}${disabled ? ' disabled' : ''}`}>
      <div className="erp-dropdown-trigger" style={{ cursor: disabled ? 'not-allowed' : 'text' }}>
        <input
          ref={inputRef}
          className="erp-dropdown-search-input"
          value={open ? query : selectedLabel}
          placeholder={placeholder}
          disabled={disabled}
          onFocus={(e) => { openPanel(); const el = e.target; requestAnimationFrame(() => el.select()); }}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKey}
          onBlur={closePanel}
          aria-haspopup="listbox"
          aria-expanded={open}
        />
        <svg
          className="erp-dropdown-chevron"
          viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
          onMouseDown={(e) => { e.preventDefault(); if (disabled) return; if (open) { closePanel(); inputRef.current?.blur(); } else { inputRef.current?.focus(); } }}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </div>

      {open && !disabled && pos &&
        createPortal(
          <div
            className={`erp-dropdown-menu erp-dropdown-menu-portal mdd-panel${menuClassName ? ` ${menuClassName}` : ''}`}
            ref={panelRef}
            role="listbox"
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, minWidth: pos.width, opacity: 1, transform: 'none', pointerEvents: 'auto', zIndex: 2000 }}
          >
            {onAddNew && (
              <button
                type="button"
                className="erp-dropdown-item erp-dropdown-add-new"
                onMouseDown={(e) => { e.preventDefault(); closePanel(); onAddNew(); }}
              >
                <span><i className="fa-solid fa-plus" /> {addLabel}</span>
              </button>
            )}
            <div className="mdd-list">
            {filtered.map((o) => {
              const isSelected = o.id === value;
              return (
                <div
                  key={o.id}
                  role="option"
                  aria-selected={isSelected}
                  className={`erp-dropdown-item erp-dropdown-item-rich${isSelected ? ' selected' : ''}`}
                  onMouseDown={(e) => { e.preventDefault(); select(o); }}
                >
                  <div className="erp-dropdown-item-row">
                    <span className="erp-dropdown-item-name">{o.label}</span>
                    <div className="erp-dropdown-item-actions">
                      {isSelected && (
                        <svg className="erp-dropdown-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                      {(onEdit || onDelete) && (
                        <span className="mdd-row-actions">
                          {onEdit && (
                            <button type="button" className="erp-dropdown-icon-btn" title="Edit" onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); closePanel(); onEdit(o.id); }}>
                              <i className="fa-solid fa-pen" />
                            </button>
                          )}
                          {onDelete && (
                            <button type="button" className="erp-dropdown-icon-btn danger" title="Delete" onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); onDelete(o.id); }}>
                              <i className="fa-solid fa-trash" />
                            </button>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                  {o.sublabel && <div className="erp-dropdown-item-sub">{o.sublabel}</div>}
                </div>
              );
            })}
            {!filtered.length && <div className="erp-dropdown-empty">No matches.</div>}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
