import { ChevronRight } from "lucide-react";
import { useId } from "react";
import type { MenuGroupNode } from "../app/menu";
import { MenuIcon } from "./icons";
import { MenuLine } from "./MenuLine";

/** A group of the side menu (drawing: Spend, Money in, Books, Company): its word opens and closes its lines. */
export function MenuGroup(props: { group: MenuGroupNode; open: boolean; current: boolean; folded: boolean; onToggle: () => void }) {
  const { group, open, current, folded, onToggle } = props;
  const listId = useId();
  const shown = open && !folded;
  return (
    <>
      <button
        type="button"
        className="fr-line fr-group"
        data-label={group.label}
        data-current={current ? "true" : undefined}
        aria-expanded={shown}
        aria-controls={listId}
        onClick={onToggle}
      >
        <MenuIcon name={group.icon} />
        <span className="fr-lb">{group.label}</span>
        <ChevronRight className="fr-i s fr-ch" size={16} strokeWidth={1.8} aria-hidden="true" />
      </button>
      {shown && (
        <div className="fr-sub" id={listId}>
          {group.items.map((item) => (
            <MenuLine key={item.id} item={item} sub />
          ))}
        </div>
      )}
    </>
  );
}
