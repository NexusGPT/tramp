import type { IconName } from "../shell/icon-names";
import { MENU_GROUPS, menuGroup } from "./menu-groups";
import type { FoundRoute, MenuEntry, MenuGroupId, Viewer } from "./route-contract";

/**
 * Builds the side menu from the screens' own menu entries. Pure: the shell renders what this returns.
 *
 * - Top-level lines and groups sit in one column, ordered by `order`; a divider separates the lines below
 *   PRIMARY_BAND_END (To do, Payments, Bills) from the groups, as in the drawings.
 * - A person who sees FLAT_MENU_MAX lines or fewer gets them flat, with no group and no divider: the employee
 *   of the drawings sees "To do, Expenses, Pay-backs" (mockups/journeys/hand-ops.js, the employee To do).
 */
export const PRIMARY_BAND_END = 40;
export const FLAT_MENU_MAX = 5;

export interface MenuItemNode {
  kind: "item";
  id: string;
  path: string;
  label: string;
  icon: IconName | null;
  useCount?: () => number | null;
}

export interface MenuGroupNode {
  kind: "group";
  id: MenuGroupId;
  label: string;
  icon: IconName;
  items: MenuItemNode[];
}

export interface MenuDividerNode {
  kind: "divider";
  id: string;
}

export type MenuNode = MenuItemNode | MenuGroupNode | MenuDividerNode;

type Line = { route: FoundRoute; entry: MenuEntry };

/** Can this person see this line? While GET /v1/me is still loading (viewer null), only open lines show. */
export function lineVisible(entry: MenuEntry, viewer: Viewer | null): boolean {
  if (!entry.roles && !entry.needs) return true;
  if (!viewer) return false;
  if (entry.roles && !entry.roles.includes(viewer.access.role)) return false;
  if (entry.needs && viewer.rights[entry.needs] !== true) return false;
  return true;
}

function itemOf({ route, entry }: Line, fallbackIcon: IconName | null): MenuItemNode {
  const node: MenuItemNode = { kind: "item", id: route.id, path: route.path, label: entry.label, icon: entry.icon ?? fallbackIcon };
  if (entry.useCount) node.useCount = entry.useCount;
  return node;
}

/** Order key: a top-level line ranks by its own order, a grouped line by its group's order, then its own. */
function rank({ entry }: Line): [number, number] {
  const group = entry.group ? menuGroup(entry.group) : undefined;
  return group ? [group.order, entry.order] : [entry.order, 0];
}

function byRank(a: Line, b: Line): number {
  const [a1, a2] = rank(a);
  const [b1, b2] = rank(b);
  return a1 - b1 || a2 - b2 || a.entry.label.localeCompare(b.entry.label);
}

export function buildMenu(routes: readonly FoundRoute[], viewer: Viewer | null): MenuNode[] {
  const lines: Line[] = routes
    .filter((r): r is FoundRoute & { menu: MenuEntry } => r.menu !== undefined)
    .map((route) => ({ route, entry: route.menu }))
    .filter(({ entry }) => lineVisible(entry, viewer))
    .sort(byRank);

  if (lines.length <= FLAT_MENU_MAX) {
    return lines.map((line) => itemOf(line, line.entry.group ? (menuGroup(line.entry.group)?.icon ?? null) : null));
  }

  const nodes: { order: number; node: MenuNode }[] = [];
  for (const line of lines.filter((l) => !l.entry.group)) nodes.push({ order: line.entry.order, node: itemOf(line, null) });
  for (const group of MENU_GROUPS) {
    const items = lines.filter((l) => l.entry.group === group.id).map((l) => itemOf(l, null));
    if (items.length > 0) nodes.push({ order: group.order, node: { kind: "group", id: group.id, label: group.label, icon: group.icon, items } });
  }
  nodes.sort((a, b) => a.order - b.order);

  const out: MenuNode[] = [];
  const firstBelowLine = nodes.findIndex((n) => n.order >= PRIMARY_BAND_END);
  nodes.forEach((n, i) => {
    if (i === firstBelowLine && i > 0) out.push({ kind: "divider", id: "primary" });
    out.push(n.node);
  });
  return out;
}

/** Is this menu line the page being looked at? "/bills" is current on "/bills/bil_123" too. */
export function isCurrent(itemPath: string, locationPath: string): boolean {
  if (itemPath === "/") return locationPath === "/";
  return locationPath === itemPath || locationPath.startsWith(`${itemPath}/`);
}

/** The group holding the current page, so the shell opens it. */
export function groupOfLocation(nodes: readonly MenuNode[], locationPath: string): MenuGroupId | null {
  for (const n of nodes) if (n.kind === "group" && n.items.some((i) => isCurrent(i.path, locationPath))) return n.id;
  return null;
}
