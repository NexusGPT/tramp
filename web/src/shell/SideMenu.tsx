import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { groupOfLocation, type MenuNode } from "../app/menu";
import type { MenuGroupId } from "../app/route-contract";
import { EntityPicker } from "./EntityPicker";
import { Mark } from "./Mark";
import { MeBlock, type MeState } from "./MeBlock";
import { MenuGroup } from "./MenuGroup";
import { MenuLine } from "./MenuLine";

interface Props {
  nodes: MenuNode[];
  me: MeState;
  folded: boolean;
  setFolded: (folded: boolean) => void;
}

/** The side menu of the picked look (round 4 of the Ramp look): open at 232 px, folded to its icons at 72 px. */
export function SideMenu({ nodes, me, folded, setFolded }: Props) {
  const { pathname } = useLocation();
  const current = groupOfLocation(nodes, pathname);
  const [openId, setOpenId] = useState<MenuGroupId | null>(current);

  useEffect(() => {
    if (current) setOpenId(current);
  }, [current]);

  const toggle = (id: MenuGroupId) => {
    if (folded) {
      setFolded(false);
      setOpenId(id);
      return;
    }
    setOpenId(openId === id ? null : id);
  };

  return (
    <aside className="fr-side" data-folded={folded ? "true" : "false"}>
      <div className="fr-org">
        <Mark />
        <EntityPicker viewer={me.data ?? null} folded={folded} />
        <button type="button" className="fr-fold" aria-label={folded ? "Open the menu" : "Fold the menu"} title={folded ? "Open the menu" : "Fold the menu"} onClick={() => setFolded(!folded)}>
          {folded ? <PanelLeftOpen className="fr-i s" size={16} strokeWidth={1.8} aria-hidden="true" /> : <PanelLeftClose className="fr-i s" size={16} strokeWidth={1.8} aria-hidden="true" />}
        </button>
      </div>
      <nav className="fr-nav" aria-label="Main menu">
        {nodes.map((node) => {
          if (node.kind === "divider") return <div key={node.id} className="fr-gl" role="separator" />;
          if (node.kind === "item") return <MenuLine key={node.id} item={node} />;
          return <MenuGroup key={node.id} group={node} open={openId === node.id} current={current === node.id} folded={folded} onToggle={() => toggle(node.id)} />;
        })}
      </nav>
      <MeBlock me={me} />
    </aside>
  );
}
