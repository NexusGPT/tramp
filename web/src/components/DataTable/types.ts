import type { ReactNode } from "react";
import type { IconName } from "../Icon/Icon";

/** One column of the table. */
export interface Column<T> {
  key: string;
  /** The column's name in its head: "Supplier", "Due", "Amount". */
  label: string;
  /** The small grey icon before the name, as the drawn heads show (type, cal, hash, circd). */
  icon?: IconName;
  /** end = right-aligned (amounts and counts). */
  align?: "start" | "end";
  /** The grid track of the column: "minmax(0,2.4fr)", "112px". */
  width: string;
  /** true when a click on the head sorts by this column. */
  sortable?: boolean;
  render: (row: T) => ReactNode;
}

/** A saved view: a named filter with its count ("Drafts 5"). */
export interface TableView<K extends string = string> {
  id: K;
  label: string;
  count?: number;
}

/** Rows under one heading, with the heading's own count and total ("Aurore · 3 bills · €1,233.50"). */
export interface TableGroup<T> {
  key: string;
  label: string;
  /** A grey note after the label: "3 bills". */
  meta?: string;
  /** The group's total, at the right of its heading. */
  total?: ReactNode;
  rows: readonly T[];
}

/** What the table shows: one state at a time, each with only the data it can have. */
export type TableState<T> =
  | { status: "loading" }
  | {
      status: "error";
      title: string;
      text?: ReactNode;
      onRetry?: () => void;
      retrying?: boolean;
    }
  | {
      status: "ready";
      /** Rows in order, or rows under headings; one of the two. */
      rows?: readonly T[];
      groups?: readonly TableGroup<T>[];
      /** true while a new read runs: the rows on screen stay, dimmed, until the new ones arrive. */
      busy?: boolean;
    };

export interface TableSort {
  key: string;
  direction: "asc" | "desc";
  onSort: (key: string) => void;
}

export interface TableSelection {
  selected: ReadonlySet<string>;
  onToggle: (key: string) => void;
  onToggleAll: (keys: readonly string[]) => void;
}

/** A chip in the search field: a filter already applied ("Status: Failed"). */
export interface FilterChip {
  id: string;
  label: string;
  value: string;
}
