import { Fragment, type ReactNode } from "react";
import { Avatar } from "../Avatar/Avatar";
import { Icon } from "../Icon/Icon";
import "./PageHead.css";

export interface CrumbItem {
  label: string;
  /** A link to that level; leave href and onSelect out for a level that is not a page. */
  href?: string;
  onSelect?: () => void;
}

export interface PageHeadProps {
  /** The path above the title: Spend › Suppliers. */
  path?: readonly CrumbItem[];
  title: ReactNode;
  /** Facts under the title, separated by small dots: Supplier of Aurore and Lumen · Owner: you. */
  meta?: readonly ReactNode[];
  /** Initials before the title, for a supplier, a person or a company page. */
  initials?: string;
  /** The page's own buttons, at the right; one of them at most is primary. */
  actions?: ReactNode;
}

function Crumb({ item }: { item: CrumbItem }) {
  if (item.href) return <a className="tk-crumb-link" href={item.href}>{item.label}</a>;
  if (item.onSelect)
    return (
      <button type="button" className="tk-crumb-link" onClick={item.onSelect}>
        {item.label}
      </button>
    );
  return <span className="tk-crumb-text">{item.label}</span>;
}

/** The head of a page: its path, its title and its actions (look-base.css .ph, .crumb · hand.css .hl2, .meta). */
export function PageHead({ path, title, meta, initials, actions }: PageHeadProps) {
  return (
    <header className="tk-pagehead">
      <div className="tk-pagehead-main">
        {path && path.length > 0 && (
          <nav className="tk-crumb" aria-label="Path">
            {path.map((p, i) => (
              <Fragment key={`${p.label}-${i}`}>
                {i > 0 && <Icon name="chevr" size="xs" />}
                <Crumb item={p} />
              </Fragment>
            ))}
          </nav>
        )}
        <div className="tk-pagehead-title">
          {initials && <Avatar initials={initials} size="l" />}
          <div className="tk-pagehead-text">
            <h1 className="tk-pagehead-h1">{title}</h1>
            {meta && meta.length > 0 && (
              <div className="tk-meta">
                {meta.map((m, i) => (
                  <Fragment key={i}>
                    {i > 0 && <i className="tk-meta-dot" aria-hidden="true" />}
                    <span>{m}</span>
                  </Fragment>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      {actions && <div className="tk-pagehead-actions">{actions}</div>}
    </header>
  );
}
