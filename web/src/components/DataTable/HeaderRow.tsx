import { Icon } from "../Icon/Icon";
import { Checkbox } from "./Checkbox";
import type { Column, TableSort } from "./types";

export interface HeaderRowProps<T> {
  columns: readonly Column<T>[];
  sort?: TableSort;
  /** When rows can be ticked: the state of the tick-all box and what it does. */
  selectAll?: { checked: boolean; mixed: boolean; onToggle: () => void };
  /** true leaves the last column empty for the row menus. */
  withMenu: boolean;
}

const ariaSort = (on: boolean, dir: "asc" | "desc") => (on ? (dir === "asc" ? "ascending" : "descending") : "none");

/** The head of the table: the column names with their icons, the sorted one darker (look-ramp.css .r4.th). */
export function HeaderRow<T>({ columns, sort, selectAll, withMenu }: HeaderRowProps<T>) {
  return (
    <div className="tk-row tk-row-head" role="row">
      {selectAll && (
        <span className="tk-cell tk-cell-check" role="columnheader">
          <Checkbox
            checked={selectAll.checked}
            mixed={selectAll.mixed}
            onChange={selectAll.onToggle}
            label="Tick all rows"
          />
        </span>
      )}
      {columns.map((c) => {
        const on = sort?.key === c.key;
        const content = (
          <>
            {c.icon && <Icon name={c.icon} size="s" />}
            {c.label}
            {on && <Icon name={sort?.direction === "asc" ? "up" : "chev"} size="s" />}
          </>
        );
        return (
          <span
            key={c.key}
            className="tk-cell"
            role="columnheader"
            data-align={c.align ?? "start"}
            data-on={on ? "" : undefined}
            aria-sort={c.sortable && sort ? ariaSort(on, sort.direction) : undefined}
          >
            {c.sortable && sort ? (
              <button type="button" className="tk-sort" onClick={() => sort.onSort(c.key)}>
                {content}
              </button>
            ) : (
              content
            )}
          </span>
        );
      })}
      {withMenu && <span className="tk-cell tk-cell-menu" role="columnheader" aria-label="Row menu" />}
    </div>
  );
}
