import React, { useState, useRef, useEffect, useCallback, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import './Dropdown.css';

interface SearchableDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  style?: React.CSSProperties;
  className?: string;
  disabled?: boolean;
  /** Allow a typed value that isn't in `options` (e.g. a new supplier name). Default true. */
  allowFreeText?: boolean;
  emptyLabel?: string;
  /**
   * When provided, a "+ Add '<query>'" row appears whenever the typed text
   * doesn't exactly match an existing option. Selecting it calls onAddNew
   * with the typed text (trimmed) — the caller is responsible for creating
   * the record and should normally also call onChange with the same value.
   */
  onAddNew?: (value: string) => void;
  addNewLabel?: (query: string) => string;
  /**
   * Optional rich display for each option row: a small badge (top-right,
   * e.g. a vendor/customer group, or a stock item's SKU code) and a
   * one-line subtext underneath the name (e.g. "VAT: ... · City, Country"
   * or "Unit: PCS · Rate: SAR 20.00 · Stock: 1,450 PCS"). When omitted,
   * a row renders as plain text, same as before.
   */
  getMeta?: (option: string) => { badge?: string; sublabel?: string } | undefined;
}

/**
 * Same visual skin as Dropdown, but with a type-to-filter text input instead
 * of a plain button trigger. Used wherever the option list is long enough
 * that scanning it isn't practical (suppliers, stock items).
 */
export default function SearchableDropdown({
  value, onChange, options, placeholder = 'Search…', style, className = '',
  disabled, allowFreeText = true, emptyLabel = 'No matches',
  onAddNew, addNewLabel = q => `+ Add "${q}"`, getMeta,
}: SearchableDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setQuery(value); }, [value]);

  const close = useCallback(() => setOpen(false), []);

  // Position the menu relative to the viewport (via a portal) instead of the
  // trigger's own stacking context — a dropdown inside a scrollable table cell
  // would otherwise get clipped to just a sliver by the table's scroll container.
  const reposition = useCallback(() => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setMenuPos({ top: r.bottom + 4, left: r.left, width: r.width });
  }, []);

  useLayoutEffect(() => {
    if (open) reposition();
  }, [open, reposition]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || menuRef.current?.contains(t)) return;
      close();
      setQuery(value);
    };
    document.addEventListener('mousedown', handler);
    // Any scroll (including the line-items table's own horizontal scroll) can move
    // the trigger, so either reposition or just close rather than show a stale menu.
    const onScroll = () => close();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('mousedown', handler);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, close, value, reposition]);

  const trimmedQuery = query.trim();
  const filtered = options.filter(o => o.toLowerCase().includes(trimmedQuery.toLowerCase()));
  const exactMatch = options.some(o => o.toLowerCase() === trimmedQuery.toLowerCase());
  const showAddNew = !!onAddNew && trimmedQuery.length > 0 && !exactMatch;

  function select(v: string) {
    onChange(v);
    setQuery(v);
    close();
  }

  function addNew() {
    if (!onAddNew || !trimmedQuery) return;
    onAddNew(trimmedQuery);
    setQuery(trimmedQuery);
    close();
  }

  function handleKey(e: React.KeyboardEvent) {
    if (disabled) return;
    if (e.key === 'Escape') { setQuery(value); close(); }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered.length > 0) select(filtered[0]);
      else if (showAddNew) addNew();
      else if (allowFreeText && trimmedQuery) select(trimmedQuery);
    }
  }

  function handleBlurCommit() {
    // if the user typed free text and tabbed away without picking a row, commit it
    if (allowFreeText && trimmedQuery && query !== value) {
      onChange(trimmedQuery);
    } else if (!trimmedQuery) {
      onChange('');
    }
  }

  return (
    <div
      ref={ref}
      className={`erp-dropdown searchable ${open ? 'open' : ''} ${disabled ? 'disabled' : ''} ${className}`}
      style={style}
    >
      <div className="erp-dropdown-trigger" style={{ cursor: 'text' }}>
        <input
          ref={inputRef}
          className="erp-dropdown-search-input"
          value={open ? query : value}
          placeholder={placeholder}
          disabled={disabled}
          onFocus={() => { setOpen(true); setQuery(value); }}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={handleKey}
          onBlur={handleBlurCommit}
        />
        <svg className="erp-dropdown-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" onMouseDown={e => { e.preventDefault(); if (disabled) return; setOpen(o => !o); inputRef.current?.focus(); }}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </div>

      {open && menuPos && createPortal(
        <div
          ref={menuRef}
          className="erp-dropdown-menu erp-dropdown-menu-portal"
          role="listbox"
          style={{
            position: 'fixed', top: menuPos.top, left: menuPos.left, width: menuPos.width, minWidth: menuPos.width,
            opacity: 1, transform: 'none', pointerEvents: 'auto', zIndex: 2000,
          }}
        >
          {filtered.map(opt => {
            const meta = getMeta?.(opt);
            if (!meta || (!meta.badge && !meta.sublabel)) {
              return (
                <button
                  key={opt}
                  type="button"
                  role="option"
                  aria-selected={opt === value}
                  className={`erp-dropdown-item ${opt === value ? 'selected' : ''}`}
                  onMouseDown={e => { e.preventDefault(); select(opt); }}
                >
                  <span>{opt}</span>
                </button>
              );
            }
            return (
              <button
                key={opt}
                type="button"
                role="option"
                aria-selected={opt === value}
                className={`erp-dropdown-item erp-dropdown-item-rich ${opt === value ? 'selected' : ''}`}
                onMouseDown={e => { e.preventDefault(); select(opt); }}
              >
                <div className="erp-dropdown-item-row">
                  <span className="erp-dropdown-item-name">{opt}</span>
                  {meta.badge && <span className="erp-dropdown-item-badge">{meta.badge}</span>}
                </div>
                {meta.sublabel && <div className="erp-dropdown-item-sub">{meta.sublabel}</div>}
              </button>
            );
          })}
          {filtered.length === 0 && !showAddNew && (
            <div className="erp-dropdown-empty">{emptyLabel}</div>
          )}
          {showAddNew && (
            <button
              type="button"
              className="erp-dropdown-item erp-dropdown-add-new"
              onMouseDown={e => { e.preventDefault(); addNew(); }}
            >
              <span>{addNewLabel(trimmedQuery)}</span>
            </button>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}
