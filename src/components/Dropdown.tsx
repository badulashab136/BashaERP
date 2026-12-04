import React, { useState, useRef, useEffect, useCallback } from 'react';
import './Dropdown.css';

interface DropdownOption {
  value: string;
  label?: string;
}

interface DropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: (string | DropdownOption)[];
  placeholder?: string;
  style?: React.CSSProperties;
  className?: string;
  disabled?: boolean;
}

export default function Dropdown({ value, onChange, options, placeholder = 'Select...', style, className = '', disabled }: DropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const getLabel = (opt: string | DropdownOption) => typeof opt === 'string' ? opt : (opt.label ?? opt.value);
  const getValue = (opt: string | DropdownOption) => typeof opt === 'string' ? opt : opt.value;

  const selectedLabel = options.map(o => ({ v: getValue(o), l: getLabel(o) })).find(o => o.v === value)?.l ?? value;

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open, close]);

  function handleKey(e: React.KeyboardEvent) {
    if (disabled) return;
    if (e.key === 'Escape') { close(); }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(o => !o); }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const idx = options.findIndex(o => getValue(o) === value);
      const next = options[Math.min(idx + 1, options.length - 1)];
      if (next) onChange(getValue(next));
      setOpen(true);
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const idx = options.findIndex(o => getValue(o) === value);
      const prev = options[Math.max(idx - 1, 0)];
      if (prev) onChange(getValue(prev));
      setOpen(true);
    }
  }

  return (
    <div
      ref={ref}
      className={`erp-dropdown ${open ? 'open' : ''} ${disabled ? 'disabled' : ''} ${className}`}
      style={style}
      onKeyDown={handleKey}
    >
      <button
        type="button"
        className="erp-dropdown-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => !disabled && setOpen(o => !o)}
      >
        <span className={value ? '' : 'erp-dropdown-placeholder'}>
          {value ? selectedLabel : placeholder}
        </span>
        <svg className="erp-dropdown-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      <div className="erp-dropdown-menu" role="listbox">
        {options.map((opt) => {
          const v = getValue(opt);
          const l = getLabel(opt);
          const selected = v === value;
          return (
            <button
              key={v}
              type="button"
              role="option"
              aria-selected={selected}
              className={`erp-dropdown-item ${selected ? 'selected' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); onChange(v); close(); }}
            >
              <span>{l}</span>
              {selected && (
                <svg className="erp-dropdown-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
