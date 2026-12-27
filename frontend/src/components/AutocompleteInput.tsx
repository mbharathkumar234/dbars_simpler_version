import { VoiceButton } from "./VoiceButton";
import { useLanguage } from "../contexts/LanguageContext";
import { useId, useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Clock, X } from "lucide-react";
import { isVotingStop, suggestStops } from "../services/stopSearch";
import { useSearchHistory } from "../hooks/useSearchHistory";

type Props = {
  label: string;
  voice?: boolean;
  value: string;
  kind: "stop" | "destination";
  placeholder: string;
  onChange: (value: string) => void;
  remember?: boolean;
  voting?: boolean;
};

export function AutocompleteInput({ voice, label, value, kind, placeholder, onChange, remember = true, voting = false }: Props) {
  const { t } = useLanguage();
  const listId = useId();
  const [highlight, setHighlight] = useState(-1);
  const [open, setOpen] = useState(false);
  const { history: recent, addHistory, removeHistory, clearHistory } = useSearchHistory(`bmtc_history_${kind}`);
  const history = voting ? recent.filter(isVotingStop) : recent;
  const items = useMemo(() => open ? suggestStops(value, voting) : [], [value, open, voting]);
  const wrapperRef = useRef<HTMLDivElement>(null);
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
    <div className="input-shell" ref={wrapperRef} style={{ position: 'relative' }}>
      <label htmlFor={listId+"-input"} className="input-label">{label}</label>
      <div className="relative flex items-center" style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <MapPin className="input-icon" size={17} style={{ position: 'absolute', left: '14px', zIndex: 1, pointerEvents: 'none', color: 'var(--brand)' }} />
        <input
          ref={inputRef} id={listId+"-input"} title={value}
          role="combobox" aria-autocomplete="list"
          aria-expanded={open && (value.trim() ? items.length > 0 : remember && history.length > 0)}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open && highlight >= 0 ? listId + highlight : undefined}
          value={value}
          onChange={(e) => { setHighlight(-1); setOpen(true); onChange(e.target.value); }}
          onFocus={() => { setHighlight(-1); setOpen(true); }}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (!open && e.key === "ArrowDown") { e.preventDefault(); setOpen(true); return; }
            if (open && items.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              setHighlight(e.key === "ArrowDown" ? (highlight + 1) % items.length : (highlight <= 0 ? items.length - 1 : highlight - 1));
            }
            if (open && e.key === "Enter" && items[highlight]) {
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
          style={{ paddingLeft: '44px', paddingRight: voice && value ? '94px' : value || voice ? '50px' : '14px' }}
          placeholder={placeholder}
          autoComplete="off"
        />
        {/* Clear button — only shown when there's text */}
        {value && (
          <button
            type="button"
            onMouseDown={e => e.preventDefault()} onClick={clearValue}
            aria-label={t("ui.clear") + " " + label}
            style={{
              position: 'absolute',
              right: voice ? '46px' : '2px', width: 44, height: 44,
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
        {voice && <VoiceButton field={label} onTranscript={selectItem} />}
      </div>

      {/* Autocomplete suggestions */}
      {open && items.length > 0 && value.trim().length > 0 && (
        <div className="suggestion-menu" id={listId} role="listbox" aria-label={label}>
          {items.map((item, index) => (
            <button
              key={item.value} id={listId + index}
              aria-selected={highlight === index}
              ref={node => { if (node && highlight === index) node.scrollIntoView({ block: "nearest" }); }}
              type="button"
              role="option"
              onMouseDown={e => e.preventDefault()}
              onClick={() => selectItem(item.value)}
              className="suggestion-item"
            >
              <span>{highlightMatch(item.value, value.trim())}</span>
            </button>
          ))}
        </div>
      )}

      {open && value.trim() && !items.length && <span role="status" className="suggestion-menu">{t("ui.noStops")}</span>}

      {/* Recent history dropdown */}
      {remember && open && !value.trim() && history.length > 0 && (
        <div className="suggestion-menu" id={listId} role="listbox" aria-label={label}>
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
    </div>
  );
}


function highlightMatch(stop: string, query: string) {
  const at = stop.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return stop;
  return <>{stop.slice(0, at)}<mark>{stop.slice(at, at + query.length)}</mark>{stop.slice(at + query.length)}</>;
}
