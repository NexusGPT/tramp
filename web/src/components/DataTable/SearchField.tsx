import { useEffect, useRef, useState } from "react";
import { Icon } from "../Icon/Icon";
import type { FilterChip } from "./types";

export interface SearchFieldProps {
  query: string;
  onQuery: (q: string) => void;
  chips?: readonly FilterChip[];
  onRemoveChip?: (id: string) => void;
  placeholder?: string;
  /** Names the field for a screen reader: "Search bills". */
  label: string;
  /** true (the default) lets the / key jump into this field from anywhere on the page. */
  slashKey?: boolean;
}

function typingIn(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el as HTMLElement).isContentEditable;
}

/** The one search-or-filter field at the top of a table (look-ramp.css .sq4, .chip4). */
export function SearchField({
  query,
  onQuery,
  chips = [],
  onRemoveChip,
  placeholder = "Search or filter",
  label,
  slashKey = true,
}: SearchFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!slashKey) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || typingIn(document.activeElement)) return;
      e.preventDefault();
      input.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [slashKey]);

  return (
    <div className="tk-search" data-focused={focused ? "" : undefined}>
      <Icon name="search" size="s" />
      {chips.map((c) => (
        <span className="tk-chip" key={c.id}>
          <span className="tk-chip-label">{c.label}</span>
          {c.value}
          {onRemoveChip && (
            <button
              type="button"
              className="tk-chip-x"
              aria-label={`Remove filter ${c.label} ${c.value}`}
              onClick={() => onRemoveChip(c.id)}
            >
              <Icon name="x" size="xs" />
            </button>
          )}
        </span>
      ))}
      <input
        ref={input}
        className="tk-search-input"
        type="search"
        value={query}
        placeholder={chips.length ? "" : placeholder}
        aria-label={label}
        data-surface-filter=""
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => onQuery(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (query) onQuery("");
            else e.currentTarget.blur();
          }
          if (e.key === "Backspace" && !query && chips.length && onRemoveChip) {
            const lastChip = chips[chips.length - 1];
            if (lastChip) onRemoveChip(lastChip.id);
          }
        }}
      />
      {slashKey && !focused && !query && <kbd aria-hidden="true">/</kbd>}
    </div>
  );
}
