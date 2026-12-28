import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ChevronDown, Check } from 'lucide-react';

/**
 * Searchable typing-selection combobox.
 * - allowCustom = false: selecting an option calls onSelectOption(opt); typing filters options.
 * - allowCustom = true: typing updates value directly via onChange(text) and filters suggestions.
 */
export function SearchableSelect({
  id,
  label,
  value = '',
  options = [], // [{ value, label, sublabel? }]
  placeholder = 'Type to search or select...',
  allowCustom = false,
  onChange,
  onSelectOption,
  emptyText = 'No matches found',
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const wrapRef = useRef(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value),
    [options, value]
  );

  useEffect(() => {
    if (!open) {
      setQuery(allowCustom ? value : selectedOption?.label || '');
    }
  }, [value, selectedOption, open, allowCustom]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
        if (!allowCustom) {
          setQuery(selectedOption?.label || '');
        }
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [allowCustom, selectedOption]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || (!allowCustom && selectedOption && query === selectedOption.label)) {
      return options;
    }
    return options.filter(
      (o) =>
        String(o.label || '').toLowerCase().includes(q) ||
        String(o.sublabel || '').toLowerCase().includes(q)
    );
  }, [options, query, allowCustom, selectedOption]);

  const commitOption = (opt) => {
    if (!opt) return;
    if (allowCustom) {
      onChange?.(opt.value);
      setQuery(opt.label);
    } else {
      onSelectOption?.(opt);
      setQuery(opt.label);
    }
    setOpen(false);
  };

  const handleKeyDown = (e) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      setHighlightIdx(0);
      return;
    }
    if (!open) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[highlightIdx]) {
      e.preventDefault();
      commitOption(filtered[highlightIdx]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      if (!allowCustom) setQuery(selectedOption?.label || '');
    }
  };

  return (
    <div className="ui-field ss-wrap" ref={wrapRef}>
      {label && (
        <label className="ui-field__label" htmlFor={id}>
          {label}
        </label>
      )}
      <div className="ss-input-wrap">
        <input
          id={id}
          type="text"
          className="ui-input ss-input"
          value={open ? query : allowCustom ? value : selectedOption?.label || ''}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          onFocus={(e) => {
            setOpen(true);
            setHighlightIdx(0);
            if (!allowCustom) {
              setQuery('');
            } else {
              setQuery(value);
              e.target.select();
            }
          }}
          onChange={(e) => {
            const next = e.target.value;
            setQuery(next);
            setOpen(true);
            setHighlightIdx(0);
            if (allowCustom) {
              onChange?.(next);
            }
          }}
          onKeyDown={handleKeyDown}
        />
        <button
          type="button"
          tabIndex={-1}
          className="ss-chevron-btn"
          aria-label="Toggle options"
          onClick={() => {
            setOpen((prev) => {
              const next = !prev;
              if (next && !allowCustom) setQuery('');
              return next;
            });
          }}
        >
          <ChevronDown size={15} />
        </button>
      </div>

      {open && (
        <div className="ss-menu" role="listbox">
          {filtered.length === 0 ? (
            <div className="ss-empty">{emptyText}</div>
          ) : (
            filtered.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHi = idx === highlightIdx;
              return (
                <button
                  key={`${opt.value}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`ss-item ${isSelected ? 'ss-item--selected' : ''} ${
                    isHi ? 'ss-item--hi' : ''
                  }`}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitOption(opt);
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div className="ss-item__label">{opt.label}</div>
                    {opt.sublabel && <div className="ss-item__sub">{opt.sublabel}</div>}
                  </div>
                  {isSelected && <Check size={14} color="var(--color-blue-primary)" />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
