import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  underlineClass?: string; // e.g. 'bm-u-in' / 'pur-u-in' so the closed trigger matches the page's other fields
}

/** A richer, searchable picker used anywhere a plain <select> isn't enough —
 * shows a label + sublabel per row, and (when the caller supplies the
 * handlers) a "+ Add New" action plus per-row edit/delete icons, so the
 * underlying master record can be managed without leaving the screen.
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
  underlineClass,
}: ManagedDropdownProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  function openPanel() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      setPos({ top: rect.bottom + 6, left: rect.left, width: Math.max(rect.width, 260) });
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
    <div className={`mdd-wrap${disabled ? ' mdd-disabled' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className={`mdd-trigger${open ? ' mdd-trigger-open' : ''}`}
        data-field-style={underlineClass}
        disabled={disabled}
        onClick={() => (open ? closePanel() : openPanel())}
      >
        <span className={selected ? '' : 'mdd-placeholder'}>{selected ? selected.label : placeholder}</span>
        <svg className="mdd-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && !disabled && pos &&
        createPortal(
          <div className="mdd-panel" ref={panelRef} style={{ top: pos.top, left: pos.left, width: pos.width }}>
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
                className="mdd-add-row"
                onClick={() => {
                  closePanel();
                  onAddNew();
                }}
              >
                <i className="fa-solid fa-plus" /> {addLabel}
              </button>
            )}
            <div className="mdd-list">
              {filtered.map((o) => (
                <div key={o.id} className={`mdd-row${o.id === value ? ' mdd-row-selected' : ''}`} onClick={() => { onChange(o.id); closePanel(); }}>
                  <div className="mdd-row-text">
                    <span className="mdd-row-label">{o.label}</span>
                    {o.sublabel && <span className="mdd-row-sublabel">{o.sublabel}</span>}
                  </div>
                  {o.id === value && (
                    <svg className="mdd-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                  {(onEdit || onDelete) && (
                    <div className="mdd-row-actions" onClick={(e) => e.stopPropagation()}>
                      {onEdit && (
                        <button type="button" className="mdd-icon-btn" title="Edit" onClick={() => { closePanel(); onEdit(o.id); }}>
                          <i className="fa-solid fa-pen" />
                        </button>
                      )}
                      {onDelete && (
                        <button type="button" className="mdd-icon-btn mdd-icon-danger" title="Delete" onClick={() => { onDelete(o.id); }}>
                          <i className="fa-solid fa-trash" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {!filtered.length && <div className="mdd-empty">No matches.</div>}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
