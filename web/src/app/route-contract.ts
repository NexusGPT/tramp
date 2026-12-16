import type { ComponentType } from "react";
import type { MeAnswer, RightName, RoleName } from "../api/index";
import type { IconName } from "../shell/icon-names";

/**
 * The contract every screen folder signs with the frame.
 *
 * A screen lives in `web/src/routes/<screen-id>/` and its folder holds a `route.tsx` whose default export is
 * `defineRoute({...})`. The frame finds every such file with `import.meta.glob` (app/found-routes.ts), so adding a
 * folder adds the page and, when it has a `menu` entry, its line in the side menu: nobody edits the frame for a
 * new screen.
 *
 * Keep `route.tsx` small (the path, the menu line, and a lazy `screen` import): every route.tsx is loaded at start
 * to build the menu, while each screen's own code loads only when someone opens it.
 */

/** The menu groups the frame draws (app/menu-groups.ts). A top-level line names no group. */
export type MenuGroupId = "spend" | "money-in" | "books" | "company";

export interface MenuEntry {
  /** The word in the menu, e.g. "Bills". */
  label: string;
  /** Lucide icon of the line. Needed for a top-level line; for a grouped line it is used when the menu is short
   *  enough to show every line flat (app/menu.ts FLAT_MENU_MAX). */
  icon?: IconName;
  /** The group the line sits in. Absent: a top-level line. */
  group?: MenuGroupId;
  /** Place among its siblings, ascending. Top-level lines below 40 sit above the divider (To do 10, Payments 20,
   *  Bills 30); the groups are 40 to 70. */
  order: number;
  /** Who sees the line. Absent: every role. */
  roles?: readonly RoleName[];
  /** A right the person must hold (GET /v1/me `rights`). Absent: no right needed. */
  needs?: RightName;
  /** A hook giving the small count after the label (the To do count), or null for none. */
  useCount?: () => number | null;
}

export interface RouteDef {
  /** The address, e.g. "/bills" or "/bills/:billId". */
  path: string;
  /** The screen module, loaded when the page opens: `() => import("./BillsScreen")`. */
  screen: () => Promise<{ default: ComponentType }>;
  /** The line in the side menu. Absent: the page is reached by a link only. */
  menu?: MenuEntry;
  /** "app" (default): inside the side menu and the top bar. "none": the whole window (sign-in). */
  shell?: "app" | "none";
  /** True: open without a session (sign-in). Default false: no session sends the person to sign-in. */
  public?: boolean;
  /** The browser tab title. Absent: the menu label, else "tramp". */
  title?: string;
}

export function defineRoute(def: RouteDef): RouteDef {
  return def;
}

/** A route as the frame holds it: the definition plus its folder name. */
export interface FoundRoute extends RouteDef {
  /** The folder name under web/src/routes, e.g. "bill-4-1-bills". */
  id: string;
}

/** Who is looking: the answer of GET /v1/me. */
export type Viewer = MeAnswer;
