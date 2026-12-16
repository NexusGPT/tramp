import {
  ArrowDownLeft,
  Banknote,
  Building2,
  House,
  Landmark,
  ListChecks,
  type LucideIcon,
  Receipt,
  Scale,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { IconName } from "./icon-names";

/** The lucide icon of each menu icon name; the shapes match mockups/journeys/icons.js. */
const ICONS: Record<IconName, LucideIcon> = {
  list: ListChecks,
  bank: Landmark,
  bill: Receipt,
  cash: Banknote,
  sw: ArrowDownLeft,
  scale: Scale,
  build: Building2,
  home: House,
  users: Users,
  shield: ShieldCheck,
};

export function MenuIcon({ name }: { name: IconName }) {
  const Glyph = ICONS[name];
  return <Glyph className="fr-i" size={20} strokeWidth={1.8} aria-hidden="true" />;
}
