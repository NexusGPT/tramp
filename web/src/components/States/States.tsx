import type { ReactNode } from "react";
import { Button } from "../Button/Button";
import { Icon } from "../Icon/Icon";
import "./States.css";

export interface EmptyStateProps {
  /** What is missing, as a name: "No app yet". */
  title: string;
  /** What the thing is for and what happens next, in one or two sentences. */
  text?: ReactNode;
  /** A picture of what will come (a code sample, a sketch), drawn above the title. */
  visual?: ReactNode;
  /** The one action that fills the space. */
  action?: ReactNode;
  /** page = a whole card (40 px space); inline = inside a table body or a panel (24 px). */
  size?: "page" | "inline";
}

/** The state of a place with nothing in it yet (hand.css .empt). */
export function EmptyState({ title, text, visual, action, size = "page" }: EmptyStateProps) {
  return (
    <div className="tk-empty" data-size={size}>
      {visual}
      <p className="tk-empty-title">{title}</p>
      {text && <p className="tk-empty-text">{text}</p>}
      {action && <div className="tk-empty-action">{action}</div>}
    </div>
  );
}

export interface ErrorStateProps {
  /** What failed, as a name: "Odoo refused this item". */
  title: string;
  /** Why, and what the person can do: "Account 612000 is archived in Odoo. Pick an account that is in use, then retry." */
  text?: ReactNode;
  /** Runs the failed read or write again. Leave it out when only another change can fix it. */
  onRetry?: () => void;
  /** true while the retry runs: the button says so and waits. */
  retrying?: boolean;
}

/** A failure, in red, with its reason and a Retry (hand.css .errc). It is announced when it appears. */
export function ErrorState({ title, text, onRetry, retrying }: ErrorStateProps) {
  return (
    <div className="tk-error" role="alert" data-retry={onRetry ? "" : undefined}>
      <i className="tk-error-mark" aria-hidden="true">
        <Icon name="alert" />
      </i>
      <div className="tk-error-body">
        <p className="tk-error-title">{title}</p>
        {text && <p className="tk-error-text">{text}</p>}
      </div>
      {onRetry && (
        <Button size="s" variant="ghost" icon="refresh" onClick={onRetry} disabled={retrying}>
          {retrying ? "Retrying" : "Retry"}
        </Button>
      )}
    </div>
  );
}

export interface SkeletonProps {
  /** The width of the bar, as a share of its place (0.6 = 60%). */
  width?: number;
  /** text = one line of 12 px; block = a 20 px bar for a figure or a name. */
  kind?: "text" | "block";
}

/** A grey bar in the shape of the content that is on its way (never the word Loading alone). */
export function Skeleton({ width = 1, kind = "text" }: SkeletonProps) {
  return <span className="tk-skel" data-kind={kind} style={{ width: `${Math.round(width * 100)}%` }} aria-hidden="true" />;
}
