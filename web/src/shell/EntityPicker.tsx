import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Viewer } from "../app/route-contract";
import { useEntityScope } from "./entity-scope";

/** Short form of a company name for the folded menu: "Centre Aurore" -> "CA". */
function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
}

/**
 * The company pill of the side menu (drawing: `.side2 .org .pick`). With two or more companies in scope it opens
 * a short list: all of them, or one. With one company it only names it.
 */
export function EntityPicker({ viewer, folded }: { viewer: Viewer | null; folded: boolean }) {
  const { entityId, setEntityId } = useEntityScope();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (box.current && e.target instanceof Node && !box.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!viewer) return <span className="fr-pick" data-state="loading" aria-hidden="true" />;

  const companies = viewer.entitiesInScope;
  const allLabel = `All ${viewer.organisation.entityWord.plural.toLowerCase()}`;
  const picked = companies.find((c) => c.id === entityId) ?? null;
  const label = companies.length === 1 ? (companies[0]?.name ?? "") : (picked?.name ?? allLabel);

  if (companies.length < 2) {
    return <span className="fr-pick" data-state="single" title={label}>{folded ? initials(label) : label}</span>;
  }

  const choose = (id: string | null) => {
    setEntityId(id);
    setOpen(false);
  };

  return (
    <div className="fr-pickbox" ref={box}>
      <button type="button" className="fr-pick" aria-haspopup="menu" aria-expanded={open} title={label} onClick={() => setOpen(!open)}>
        <span className="fr-pick-l">{folded ? (picked ? initials(picked.name) : "All") : label}</span>
        {!folded && <ChevronDown className="fr-i s" size={16} strokeWidth={1.8} aria-hidden="true" />}
      </button>
      {open && (
        <div className="fr-menu" role="menu" aria-label={viewer.organisation.entityWord.plural}>
          {[{ id: null, name: allLabel }, ...companies].map((c) => (
            <button key={c.id ?? "all"} type="button" role="menuitemradio" aria-checked={c.id === (picked?.id ?? null)} className="fr-menu-it" onClick={() => choose(c.id)}>
              <span>{c.name}</span>
              {c.id === (picked?.id ?? null) && <Check className="fr-i s" size={16} strokeWidth={1.8} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
