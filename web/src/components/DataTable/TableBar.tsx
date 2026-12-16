import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "../Icon/Icon";
import { SearchField, type SearchFieldProps } from "./SearchField";
import "./TableBar.css";

export interface TableOptionProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  icon?: IconName;
  /** The grey name of the choice: "Group", "Sort". Leave it out for a plain action ("Edit view"). */
  label?: string;
  /** The current choice: "None", "Newest first". */
  value: string;
  /** true adds the small down arrow of a menu. */
  menu?: boolean;
}

/** A choice of the table bar, as a 40 px pill: Group None, Sort Newest first (look-ramp.css .opt4). */
export function TableOption({ icon, label, value, menu, type = "button", ...rest }: TableOptionProps) {
  return (
    <button type={type} className="tk-opt" {...rest}>
      {icon && <Icon name={icon} size="s" />}
      {label && <span className="tk-opt-label">{label}</span>}
      {value}
      {menu && <Icon name="chev" size="s" />}
    </button>
  );
}

export interface TableBarProps {
  search: SearchFieldProps;
  /** The choices at the right: TableOption buttons and an IconButton for the columns. */
  options?: ReactNode;
}

/** The bar between the views and the rows: one search-or-filter field, then the table's choices (look-ramp.css .bar4). */
export function TableBar({ search, options }: TableBarProps) {
  return (
    <div className="tk-tablebar">
      <SearchField {...search} />
      <span className="tk-tablebar-gap" />
      {options}
    </div>
  );
}
