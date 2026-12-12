import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Clock, X } from "lucide-react";
import { suggestStops } from "../services/stopSearch";
import { useSearchHistory } from "../hooks/useSearchHistory";

type Props = {
  label: string;
  value: string;
  kind: "stop" | "destination";
  placeholder: string;
  onChange: (value: string) => void;
  remember?: boolean;
};

export function AutocompleteInput({ label, value, kind, placeholder, onChange, remember = true }: Props) {
  const [highlight, setHighlight] = useState(-1);
  const [open, setOpen] = useState(false);
  const { history, addHistory, removeHistory, clearHistory } = useSearchHistory(`bmtc_history_${kind}`);
  const items = useMemo(() => open ? suggestStops(value) : [], [value, open]);
  const wrapperRef = useRef<HTMLLabelElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Close the dropdown if the user clicks anywhere else on the page
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const selectItem = (val: string) => {
    onChange(val);
    if (remember) addHistory(val);
    setOpen(false);
    inputRef.current?.blur();
  };

  const clearValue = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onChange("");
    setHighlight(-1);
    setOpen(false);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  return (
    <label className="input-shell" ref={wrapperRef} style={{ position: 'relative' }}>
      <span className="input-label">{label}</span>
      <span className="relative flex items-center" style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <MapPin className="input-icon" size={17} style={{ position: 'absolute', left: '14px', zIndex: 1, pointerEvents: 'none', color: 'var(--brand)' }} />
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => { setHighlight(-1); setOpen(true); onChange(e.target.value); }}
          onFocus={() => { setHighlight(-1); setOpen(true); }}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (items.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              setHighlight(e.key === "ArrowDown" ? (highlight + 1) % items.length : (highlight <= 0 ? items.length - 1 : highlight - 1));
            }
            if (e.key === "Enter" && items[highlight]) {
              e.preventDefault();
              selectItem(items[highlight].value);
              return;
            }
            if (e.key === "Enter" && value.trim()) {
              if (remember) addHistory(value.trim());
              setOpen(false);
            }
            if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          className="smart-input"
          style={{ paddingLeft: '44px', paddingRight: value ? '36px' : '14px' }}
          placeholder={placeholder}
          autoComplete="off"
        />
        {/* Clear button — only shown when there's text */}
        {value && (
          <button
            type="button"
            onMouseDown={clearValue}
            tabIndex={-1}
            aria-label="Clear input"
            style={{
              position: 'absolute',
              right: '10px',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '4px',
              borderRadius: '50%',
              color: 'var(--text-muted)',
              zIndex: 2,
              transition: 'color 0.15s, background 0.15s',
            }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--text)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
          >
            <X size={15} />
          </button>
        )}
      </span>

      {/* Autocomplete suggestions */}
      {open && items.length > 0 && value.trim().length > 0 && (
        <div className="suggestion-menu" role="listbox">
          {items.map((item, index) => (
            <button
              key={item.value}
              aria-selected={highlight === index}
              ref={node => { if (node && highlight === index) node.scrollIntoView({ block: "nearest" }); }}
              type="button"
              role="option"
              onMouseDown={e => e.preventDefault()}
              onClick={() => selectItem(item.value)}
              className="suggestion-item"
            >
              <span>{item.value}</span>
            </button>
          ))}
        </div>
      )}

      {open && value.trim() && !items.length && <span role="status" className="suggestion-menu">No matching stops. Check the spelling.</span>}

      {/* Recent history dropdown */}
      {remember && open && !value.trim() && history.length > 0 && (
        <div className="suggestion-menu" role="listbox">
          <div style={{ padding: '8px 12px', fontSize: '0.8rem', color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Recent {kind === "stop" ? "Stops" : "Destinations"}</span>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); clearHistory(); }}
              style={{ background: 'none', border: 'none', color: 'var(--brand)', cursor: 'pointer', fontSize: '0.8rem' }}
            >
              Clear All
            </button>
          </div>
          {history.map((item) => (
            <button
              key={item}
              type="button"
              role="option"
              onMouseDown={(e) => {
                e.preventDefault();
                selectItem(item);
              }}
              className="suggestion-item"
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Clock size={14} className="text-muted" />
                <span>{item}</span>
              </div>
              <span
                style={{ cursor: 'pointer', opacity: 0.5, padding: '2px 4px' }}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  removeHistory(item);
                }}
              >
                <X size={14} />
              </span>
            </button>
          ))}
        </div>
      )}
    </label>
  );
}
