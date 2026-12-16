import type { IconName } from "../shell/icon-names";
import type { MenuGroupId } from "./route-contract";

/**
 * The groups of the side menu, as the drawings show them (mockups/journeys/rough.js `SUBS`): a group appears as
 * soon as one visible screen names it, and its lines come from the screens' own `menu` entries.
 */
export interface MenuGroupDef {
  id: MenuGroupId;
  label: string;
  icon: IconName;
  order: number;
}

export const MENU_GROUPS: readonly MenuGroupDef[] = [
  { id: "spend", label: "Spend", icon: "cash", order: 40 },
  { id: "money-in", label: "Money in", icon: "sw", order: 50 },
  { id: "books", label: "Books", icon: "scale", order: 60 },
  { id: "company", label: "Company", icon: "build", order: 70 },
];

export function menuGroup(id: string): MenuGroupDef | undefined {
  return MENU_GROUPS.find((g) => g.id === id);
}
