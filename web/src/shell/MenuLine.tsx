import { NavLink } from "react-router";
import type { MenuItemNode } from "../app/menu";
import { MenuIcon } from "./icons";

function Count({ use }: { use: () => number | null }) {
  const n = use();
  return n ? <i className="fr-cnt">{n}</i> : null;
}

/** One line of the side menu; inside a group it is indented and carries no icon (drawing: `.side2 .sub a`). */
export function MenuLine({ item, sub }: { item: MenuItemNode; sub?: boolean }) {
  return (
    <NavLink to={item.path} className={sub ? "fr-line fr-subline" : "fr-line"} data-label={item.label} end={item.path === "/"}>
      {!sub && item.icon && <MenuIcon name={item.icon} />}
      <span className="fr-lb">{item.label}</span>
      {item.useCount && <Count use={item.useCount} />}
    </NavLink>
  );
}
