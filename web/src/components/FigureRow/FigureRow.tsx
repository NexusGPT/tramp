import type { CSSProperties, ReactNode } from "react";
import "./FigureRow.css";

export interface Figure {
  /** The short name above the figure, written in capitals by the look: "To pay". */
  label: string;
  /** The figure itself, usually a <Money size="xl" /> for the first and <Money size="l" split={false} /> after. */
  value: ReactNode;
  /** One grey line under it: "3 bills · first due 20 Nov". */
  note?: ReactNode;
  /** A share from 0 to 1, drawn as a thin bar under the note. */
  progress?: number;
}

export interface FigureRowProps {
  figures: readonly Figure[];
  /** The width of each column as a grid track list, as the drawings set it per page: "1.2fr 1fr 1fr". */
  columns?: string;
  /** The name of the row for a screen reader: "Bills of Aurore in figures". */
  label?: string;
}

/** The figures at the top of a page, side by side in one card (look-ramp.css .strip, .fig, .pl). */
export function FigureRow({ figures, columns, label }: FigureRowProps) {
  const style = { "--tk-fig-cols": columns ?? `repeat(${figures.length}, minmax(0, 1fr))` } as CSSProperties;
  return (
    <section className="tk-figrow" style={style} aria-label={label}>
      {figures.map((f) => (
        <div className="tk-fig" key={f.label}>
          <div className="tk-fig-label">{f.label}</div>
          <div className="tk-fig-value">{f.value}</div>
          {f.note && <div className="tk-fig-note">{f.note}</div>}
          {f.progress !== undefined && (
            <div
              className="tk-fig-bar"
              role="meter"
              aria-label={f.label}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(Math.min(1, Math.max(0, f.progress)) * 100)}
            >
              <span style={{ width: `${Math.min(1, Math.max(0, f.progress)) * 100}%` }} />
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
