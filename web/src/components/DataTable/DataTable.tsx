import type { CSSProperties, ReactNode } from "react";
import { Icon } from "../Icon/Icon";
import { Tabs } from "../Tabs/Tabs";
import { HeaderRow } from "./HeaderRow";
import { TableBar } from "./TableBar";
import { TableBody } from "./TableBody";
import type { SearchFieldProps } from "./SearchField";
import type { Column, TableSelection, TableSort, TableState, TableView } from "./types";
import "./DataTable.css";

export interface DataTableProps<T, V extends string = string> {
  /** The table's name for a screen reader: "Bills of Aurore". */
  label: string;
  /** Prefix of the ids of the views and their panel. */
  idBase: string;
  columns: readonly Column<T>[];
  rowKey: (row: T) => string;
  /** The row in words, for its tick box and its menu: "Delvaux Transport, DT-2026-121". */
  rowName: (row: T) => string;
  state: TableState<T>;
  /** The saved views above the table, with their counts, and the link that saves the current one. */
  views?: {
    items: readonly TableView<V>[];
    value: V;
    onChange: (id: V) => void;
    onSave?: () => void;
    /** Text at the right end of the views row: "29 drafts made". */
    end?: ReactNode;
  };
  /** The one search-or-filter field; leave it out for a short table with no bar. */
  search?: SearchFieldProps;
  /** The choices at the right of the bar (TableOption, IconButton). */
  options?: ReactNode;
  sort?: TableSort;
  selection?: TableSelection;
  /** The row open beside the table: it wears the same ring as its side panel. */
  activeKey?: string;
  onOpen?: (row: T) => void;
  onRowMenu?: (row: T) => void;
  /** The foot: a count at the left, a total at the right. */
  footer?: { start: ReactNode; end?: ReactNode };
  /** What an empty view says. */
  empty: { title: string; text?: ReactNode; action?: ReactNode };
  /** true: the table takes the free height of the page; its rows scroll and its foot stays. */
  fill?: boolean;
  /** A title row (CardHead) above the views, for a table inside a page with several cards. */
  head?: ReactNode;
}

function visibleKeys<T>(state: TableState<T>, rowKey: (row: T) => string): string[] {
  if (state.status !== "ready") return [];
  const rows = state.groups ? state.groups.flatMap((g) => g.rows) : (state.rows ?? []);
  return rows.map(rowKey);
}

/** The Ramp-style table of the look: saved views, one search-or-filter field, column heads with icons,
 *  60 px rows, group headings and a foot with the total (look-ramp.css round 4 · hand.css .t4.fill). */
export function DataTable<T, V extends string = string>(p: DataTableProps<T, V>) {
  const track = [p.selection ? "52px" : "", ...p.columns.map((c) => c.width), p.onRowMenu ? "44px" : ""]
    .filter(Boolean)
    .join(" ");
  const keys = visibleKeys(p.state, p.rowKey);
  const ticked = keys.filter((k) => p.selection?.selected.has(k)).length;
  const style = { "--tk-cols": track } as CSSProperties;
  const panel = p.views ? { role: "tabpanel", id: `${p.idBase}-panel-${p.views.value}`, "aria-labelledby": `${p.idBase}-tab-${p.views.value}` } : {};

  return (
    <section className="tk-table" data-fill={p.fill ? "" : undefined} style={style} aria-label={p.label}>
      {p.head}
      {p.views && (
        <Tabs
          items={p.views.items}
          value={p.views.value}
          onChange={p.views.onChange}
          label={`Views of ${p.label}`}
          idBase={p.idBase}
          space="inset"
          end={
            p.views.onSave || p.views.end ? (
              <span className="tk-views-end">
                {p.views.onSave && (
                  <button type="button" className="tk-views-save" onClick={p.views.onSave}>
                    <Icon name="plus" size="s" />
                    Save as new view
                  </button>
                )}
                {p.views.end && <span className="tk-views-note">{p.views.end}</span>}
              </span>
            ) : undefined
          }
        />
      )}
      {p.search && <TableBar search={p.search} options={p.options} />}
      <div className="tk-grid" role="table" aria-label={p.label} data-surface="" {...panel}>
        <div role="rowgroup">
          <HeaderRow
            columns={p.columns}
            sort={p.sort}
            withMenu={Boolean(p.onRowMenu)}
            selectAll={
              p.selection && keys.length
                ? {
                    checked: ticked === keys.length,
                    mixed: ticked > 0 && ticked < keys.length,
                    onToggle: () => p.selection?.onToggleAll(keys),
                  }
                : undefined
            }
          />
        </div>
        <TableBody
          state={p.state}
          columns={p.columns}
          rowKey={p.rowKey}
          rowName={p.rowName}
          selection={p.selection}
          activeKey={p.activeKey}
          onOpen={p.onOpen}
          onRowMenu={p.onRowMenu}
          empty={p.empty}
        />
      </div>
      {p.footer && p.state.status === "ready" && (
        <div className="tk-foot">
          <span>{p.footer.start}</span>
          {p.footer.end && <span>{p.footer.end}</span>}
        </div>
      )}
    </section>
  );
}
