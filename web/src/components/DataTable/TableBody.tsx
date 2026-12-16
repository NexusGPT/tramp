import { useState, type ReactNode } from "react";
import { Icon } from "../Icon/Icon";
import { EmptyState, ErrorState, Skeleton } from "../States/States";
import { TableRow } from "./TableRow";
import type { Column, TableGroup, TableSelection, TableState } from "./types";

export interface TableBodyProps<T> {
  state: TableState<T>;
  columns: readonly Column<T>[];
  rowKey: (row: T) => string;
  rowName: (row: T) => string;
  selection?: TableSelection;
  activeKey?: string;
  onOpen?: (row: T) => void;
  onRowMenu?: (row: T) => void;
  empty: { title: string; text?: ReactNode; action?: ReactNode };
}

const SKELETON_ROWS = 6;
const SKELETON_WIDTHS = [0.72, 0.5, 0.64, 0.38, 0.58, 0.46];

function GroupHead<T>({ group, open, onToggle }: { group: TableGroup<T>; open: boolean; onToggle: () => void }) {
  return (
    <div className="tk-row tk-row-group" role="row">
      <span className="tk-cell tk-cell-group" role="cell">
        <button type="button" className="tk-group-toggle" aria-expanded={open} onClick={onToggle}>
          <Icon name={open ? "chev" : "chevr"} size="s" />
          <b>{group.label}</b>
          {group.meta}
        </button>
        {group.total && <span className="tk-group-total">{group.total}</span>}
      </span>
    </div>
  );
}

/** The rows of the table in each of its states: content-shaped bars while it loads, the error with Retry,
 *  the empty state, or the rows (kept on screen, dimmed, while a new read runs). */
export function TableBody<T>(p: TableBodyProps<T>) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const { state, columns } = p;

  if (state.status === "loading") {
    return (
      <div className="tk-body" role="rowgroup" aria-busy="true" aria-label="Loading">
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <div className="tk-row" role="row" key={i}>
            {p.selection && <span className="tk-cell tk-cell-check" role="cell" />}
            {columns.map((c, j) => (
              <span key={c.key} className="tk-cell" role="cell" data-align={c.align ?? "start"}>
                <Skeleton width={SKELETON_WIDTHS[(i + j) % SKELETON_WIDTHS.length]} />
              </span>
            ))}
            {p.onRowMenu && <span className="tk-cell tk-cell-menu" role="cell" />}
          </div>
        ))}
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="tk-body tk-body-state" role="rowgroup">
        <ErrorState title={state.title} text={state.text} onRetry={state.onRetry} retrying={state.retrying} />
      </div>
    );
  }

  const groups: readonly TableGroup<T>[] = state.groups ?? [{ key: "", label: "", rows: state.rows ?? [] }];
  const count = groups.reduce((n, g) => n + g.rows.length, 0);
  if (count === 0) {
    return (
      <div className="tk-body tk-body-state" role="rowgroup">
        <EmptyState size="inline" title={p.empty.title} text={p.empty.text} action={p.empty.action} />
      </div>
    );
  }

  const toggle = (k: string) =>
    setClosed((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  return (
    <div className="tk-body" role="rowgroup" aria-busy={state.busy ? "true" : undefined} data-busy={state.busy ? "" : undefined}>
      {groups.map((g) => (
        <div key={g.key || "all"} className="tk-group" role="presentation">
          {state.groups && <GroupHead group={g} open={!closed.has(g.key)} onToggle={() => toggle(g.key)} />}
          {!closed.has(g.key) &&
            g.rows.map((r) => {
              const k = p.rowKey(r);
              return (
                <TableRow
                  key={k}
                  row={r}
                  rowKey={k}
                  name={p.rowName(r)}
                  columns={columns}
                  active={p.activeKey === k}
                  checked={p.selection?.selected.has(k)}
                  onCheck={p.selection ? () => p.selection?.onToggle(k) : undefined}
                  onOpen={p.onOpen ? () => p.onOpen?.(r) : undefined}
                  onMenu={p.onRowMenu ? () => p.onRowMenu?.(r) : undefined}
                />
              );
            })}
        </div>
      ))}
    </div>
  );
}
