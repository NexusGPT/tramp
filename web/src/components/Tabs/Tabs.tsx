import { useRef, type KeyboardEvent, type ReactNode } from "react";
import "./Tabs.css";

export interface TabItem<K extends string = string> {
  id: K;
  label: string;
  /** A count in a small grey bubble after the label. */
  count?: number;
}

export interface TabsProps<K extends string = string> {
  items: readonly TabItem<K>[];
  value: K;
  onChange: (id: K) => void;
  /** Names the tab list for a screen reader: "Supplier sections". */
  label: string;
  /** Prefix of the ids that tie each tab to its panel (TabPanel uses the same prefix). */
  idBase: string;
  /** inset = 24 px side space, for tabs at the top of a card; flush = none, for tabs under a page head. */
  space?: "inset" | "flush";
  /** Something at the right end of the row (a "Save as new view" link, a count). */
  end?: ReactNode;
}

export const tabId = (idBase: string, id: string) => `${idBase}-tab-${id}`;
export const panelId = (idBase: string, id: string) => `${idBase}-panel-${id}`;

/** Underlined tabs with counts (look-ramp.css .ut · hand.css .hand .ut a i). Arrow keys move between tabs. */
export function Tabs<K extends string>({ items, value, onChange, label, idBase, space = "flush", end }: TabsProps<K>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const last = items.length - 1;
    const next = e.key === "ArrowRight" ? (i === last ? 0 : i + 1) : e.key === "ArrowLeft" ? (i === 0 ? last : i - 1)
      : e.key === "Home" ? 0 : e.key === "End" ? last : -1;
    const item = items[next];
    if (next < 0 || !item) return;
    e.preventDefault();
    onChange(item.id);
    refs.current[next]?.focus();
  };

  return (
    <div className="tk-tabs" data-space={space}>
      <div className="tk-tabs-list" role="tablist" aria-label={label}>
        {items.map((t, i) => {
          const on = t.id === value;
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={tabId(idBase, t.id)}
              aria-selected={on}
              aria-controls={panelId(idBase, t.id)}
              tabIndex={on ? 0 : -1}
              className="tk-tab"
              onClick={() => onChange(t.id)}
              onKeyDown={(e) => onKey(e, i)}
            >
              {t.label}
              {t.count !== undefined && <i className="tk-tab-count">{t.count}</i>}
            </button>
          );
        })}
      </div>
      {end && <div className="tk-tabs-end">{end}</div>}
    </div>
  );
}

export interface TabPanelProps {
  idBase: string;
  id: string;
  className?: string;
  children: ReactNode;
}

/** The part of the page a tab shows; tied to its tab for a screen reader. */
export function TabPanel({ idBase, id, className, children }: TabPanelProps) {
  return (
    <div role="tabpanel" id={panelId(idBase, id)} aria-labelledby={tabId(idBase, id)} className={className} tabIndex={-1}>
      {children}
    </div>
  );
}
