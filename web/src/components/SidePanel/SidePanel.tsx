import type { CSSProperties, ReactNode } from "react";
import { Avatar } from "../Avatar/Avatar";
import "./SidePanel.css";

export interface SideLayoutProps {
  /** The page's main column: a table, cards. */
  main: ReactNode;
  /** The side panel. */
  side: ReactNode;
  /** l = 400 px; m = 360 px; doc = 508 px, for a document shown beside a bill. */
  width?: "m" | "l" | "doc";
}

const WIDTH = { m: "var(--w-side-m)", l: "var(--w-side-l)", doc: "var(--w-side-doc)" } as const;

/** A page in two columns: the work at the left, its side panel at the right (hand.css .g2, .r400, .r360, .bill2). */
export function SideLayout({ main, side, width = "l" }: SideLayoutProps) {
  const style = { "--tk-side-w": WIDTH[width] } as CSSProperties;
  return (
    <div className="tk-sidelayout" style={style}>
      <div className="tk-sidelayout-main">{main}</div>
      {side}
    </div>
  );
}

export interface SidePanelProps {
  /** The name of what the panel shows: a supplier, a person, a payment. */
  title?: ReactNode;
  /** One grey line under the title. */
  subtitle?: ReactNode;
  initials?: string;
  /** true when the panel shows the row open in the table beside it: both wear the same grey ring. */
  linked?: boolean;
  /** stretch = the panel takes the column's full height (an assistant, a long list). */
  stretch?: boolean;
  /** The panel's own buttons, at its foot: a row at the right (Send back, Approve), or a column of full-width buttons. */
  actions?: ReactNode;
  actionsLayout?: "row" | "column";
  /** Names the panel for a screen reader when it has no title. */
  label?: string;
  children?: ReactNode;
}

/** The card beside a table that shows the open row or the page's side facts (hand.css .sidec, .sidec.linked). */
export function SidePanel({ title, subtitle, initials, linked, stretch, actions, actionsLayout = "row", label, children }: SidePanelProps) {
  return (
    <aside
      className="tk-side"
      data-linked={linked ? "" : undefined}
      data-stretch={stretch ? "" : undefined}
      aria-label={label}
      aria-live={linked ? "polite" : undefined}
    >
      {(title || initials) && (
        <div className="tk-side-head">
          {initials && <Avatar initials={initials} size="l" />}
          <div className="tk-side-titles">
            {title && <p className="tk-side-title">{title}</p>}
            {subtitle && <p className="tk-side-sub">{subtitle}</p>}
          </div>
        </div>
      )}
      {children}
      {actions && <div className="tk-side-actions" data-layout={actionsLayout}>{actions}</div>}
    </aside>
  );
}
