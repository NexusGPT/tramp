import { Avatar } from "../Avatar/Avatar";

export interface NameCellProps {
  /** Two letters; leave out for a row with no person or supplier. */
  initials?: string;
  /** The name, in medium weight. A long name wraps onto a second line; it is never cut. */
  name: string;
  /** One grey line under it: the bill number, the memo. */
  sub?: string;
}

/** The first cell of most rows: grey initials, the name, one grey line (look-base.css .sup · hand.css .hand .r4 .sup b). */
export function NameCell({ initials, name, sub }: NameCellProps) {
  return (
    <span className="tk-namecell">
      {initials && <Avatar initials={initials} />}
      <span className="tk-namecell-text">
        <b className="tk-namecell-name">{name}</b>
        {sub && <small className="tk-namecell-sub">{sub}</small>}
      </span>
    </span>
  );
}
