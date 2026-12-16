import type { ReactNode } from "react";
import "./KeyValue.css";

export interface KeyValueRow {
  label: string;
  value: ReactNode;
  /** late = the value is the reason to act (red), as "106% of November · €113.46 over". */
  tone?: "default" | "late";
}

export interface KeyValueProps {
  rows: readonly KeyValueRow[];
  /** inset = the 24 px side space of a card; flat = no side space (inside a panel that already has it). */
  space?: "inset" | "flat";
}

/** Facts as label and value pairs (look-ramp.css .kv · hand.css .kv.kvs). */
export function KeyValue({ rows, space = "flat" }: KeyValueProps) {
  return (
    <dl className="tk-kv" data-space={space}>
      {rows.map((r) => (
        <div className="tk-kv-row" key={r.label}>
          <dt>{r.label}</dt>
          <dd data-tone={r.tone ?? "default"}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}
