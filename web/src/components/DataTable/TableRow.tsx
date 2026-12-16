import type { KeyboardEvent } from "react";
import { IconButton } from "../Button/Button";
import { Checkbox } from "./Checkbox";
import type { Column } from "./types";

export interface TableRowProps<T> {
  row: T;
  rowKey: string;
  /** Said by a screen reader for the tick box and the menu: "Delvaux Transport, DT-2026-121". */
  name: string;
  columns: readonly Column<T>[];
  /** true draws the row as the one open beside the table (the ring of the linked side panel). */
  active: boolean;
  checked?: boolean;
  onCheck?: () => void;
  onOpen?: () => void;
  onMenu?: () => void;
}

/** One 60 px row of the table (look-ramp.css .r4 · hand.css .r4.hv). Enter or a click opens it. */
export function TableRow<T>({ row, rowKey, name, columns, active, checked, onCheck, onOpen, onMenu }: TableRowProps<T>) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!onOpen || e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen();
    }
  };
  return (
    <div
      className="tk-row"
      role="row"
      data-key={rowKey}
      data-active={active ? "" : undefined}
      data-opens={onOpen ? "" : undefined}
      aria-selected={onOpen ? active : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={onKey}
    >
      {onCheck && (
        <span className="tk-cell tk-cell-check" role="cell">
          <Checkbox checked={checked ?? false} onChange={onCheck} label={`Tick ${name}`} />
        </span>
      )}
      {columns.map((c) => (
        <span key={c.key} className="tk-cell" role="cell" data-align={c.align ?? "start"}>
          {c.render(row)}
        </span>
      ))}
      {onMenu && (
        <span className="tk-cell tk-cell-menu" role="cell">
          <IconButton
            icon="dots2"
            variant="plain"
            label={`More for ${name}`}
            onClick={(e) => {
              e.stopPropagation();
              onMenu();
            }}
          />
        </span>
      )}
    </div>
  );
}
