import type { HTMLAttributes, ReactNode } from "react";
import "./Card.css";

export interface CardProps extends HTMLAttributes<HTMLElement> {
  /** true gives the inner space of a panel card (24 px); leave it off for a card holding a table or rows. */
  padded?: boolean;
  /** fill = the card takes the free height of its column (a table that fills the page). */
  fill?: boolean;
  as?: "section" | "div" | "article";
  children: ReactNode;
}

/** A white card with one radius and one shadow (hand.css .hand .card): no glass, no outline. */
export function Card({ padded, fill, as: Tag = "section", className, children, ...rest }: CardProps) {
  return (
    <Tag
      className={className ? `tk-card ${className}` : "tk-card"}
      data-padded={padded ? "" : undefined}
      data-fill={fill ? "" : undefined}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export interface CardHeadProps {
  title: ReactNode;
  /** A short grey note at the right: "1 line", "You choose per app". */
  aside?: ReactNode;
  /** The id a section uses as its name (aria-labelledby). */
  id?: string;
}

/** The 52 px head of a card with its title and a grey note (hand.css .ct). */
export function CardHead({ title, aside, id }: CardHeadProps) {
  return (
    <div className="tk-cardhead">
      <h2 id={id} className="tk-cardhead-title">
        {title}
      </h2>
      {aside && <span className="tk-cardhead-aside">{aside}</span>}
    </div>
  );
}
