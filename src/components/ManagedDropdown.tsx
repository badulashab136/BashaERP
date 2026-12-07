import { useEffect, useMemo, useRef, useState } from 'react';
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
}

/** A richer, searchable picker used anywhere a plain <select> isn't enough —
 * shows a label + sublabel per row, and (when the caller supplies the
 * handlers) a "+ Add New" action plus per-row edit/delete icons, so the
 * underlying master record can be managed without leaving the screen.
 *
 * This reuses the exact same erp-dropdown-* classes/markup pattern as
 * Dropdown.tsx and SearchableDropdown.tsx (see Dropdown.css — the one
 * canonical stylesheet for every dropdown in the app), so the trigger,
 * chevron, menu, item rows, selected-state and check mark all look
 * identical everywhere. managedDropdown.css only adds the two pieces that
 * style doesn't otherwise cover: an in-menu search box, and the per-row
 * Edit/Delete icon buttons.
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
}: ManagedDropdownProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  function openPanel() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      setPos({ top: rect.bottom + 4, left: rect.left, width: Math.max(rect.width, 260) });
    }
    setOpen(true);
  }

  function closePanel() {
    setOpen(false);
    setQ('');
  }

  useEffect(() => {
    if (!open) return;
    function onDocMouseDown(e: MouseEvent) {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t)) return;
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

  const selected = options.find((o) => o.id === value);
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return options;
    return options.filter((o) => o.label.toLowerCase().includes(term) || (o.sublabel || '').toLowerCase().includes(term));
  }, [options, q]);

  return (
    <div className={`erp-dropdown mdd-wrap${open ? ' open' : ''}${disabled ? ' disabled' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className="erp-dropdown-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? closePanel() : openPanel())}
      >
        <span className={selected ? '' : 'erp-dropdown-placeholder'}>{selected ? selected.label : placeholder}</span>
        <svg className="erp-dropdown-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && !disabled && pos &&
        createPortal(
          <div
            className="erp-dropdown-menu erp-dropdown-menu-portal mdd-panel"
            ref={panelRef}
            role="listbox"
            style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, minWidth: pos.width, opacity: 1, transform: 'none', pointerEvents: 'auto', zIndex: 2000 }}
          >
            <input
              autoFocus
              className="mdd-search"
              placeholder="Search…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {onAddNew && (
              <button
                type="button"
                className="erp-dropdown-item erp-dropdown-add-new"
                onClick={() => {
                  closePanel();
                  onAddNew();
                }}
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
                  onClick={() => { onChange(o.id); closePanel(); }}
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
                        <span className="mdd-row-actions" onClick={(e) => e.stopPropagation()}>
                          {onEdit && (
                            <button type="button" className="erp-dropdown-icon-btn" title="Edit" onClick={() => { closePanel(); onEdit(o.id); }}>
                              <i className="fa-solid fa-pen" />
                            </button>
                          )}
                          {onDelete && (
                            <button type="button" className="erp-dropdown-icon-btn danger" title="Delete" onClick={() => { onDelete(o.id); }}>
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
