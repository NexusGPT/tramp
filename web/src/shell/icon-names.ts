/**
 * The icon names a menu line may use (route-contract.ts `MenuEntry.icon`). Each maps to one lucide icon in
 * ./icons.tsx, drawn at stroke 1.8 as in the drawings (mockups/journeys/icons.js).
 */
export const ICON_NAMES = [
  "list",
  "bank",
  "bill",
  "cash",
  "sw",
  "scale",
  "build",
  "home",
  "users",
  "shield",
] as const;

export type IconName = (typeof ICON_NAMES)[number];

export function isIconName(value: unknown): value is IconName {
  return typeof value === "string" && (ICON_NAMES as readonly string[]).includes(value);
}
