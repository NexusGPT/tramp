import { useState } from "react";
import { Button } from "../Button/Button";
import { Mark } from "../Icon/Icon";
import { TabPanel, Tabs } from "../Tabs/Tabs";
import { BillsSection } from "./BillsSection";
import { GalleryOverlays, type GalleryOverlay } from "./GalleryOverlays";
import { ReviewSection } from "./ReviewSection";
import { StatesSection } from "./StatesSection";
import { WordsSection } from "./WordsSection";
import "./Gallery.css";

type Section = "table" | "panel" | "states" | "parts";
type Theme = "system" | "light" | "dark";

const SECTIONS: readonly { id: Section; label: string }[] = [
  { id: "table", label: "Figures and table" },
  { id: "panel", label: "Side panel" },
  { id: "states", label: "Loading, error, empty" },
  { id: "parts", label: "Words, money, tabs, dialog" },
];

const THEMES: readonly Theme[] = ["system", "light", "dark"];

function fromUrl<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const v = new URLSearchParams(window.location.search).get(key);
  return allowed.find((a) => a === v) ?? fallback;
}

/** The kit's gallery: every shared part of the 37 drawn web screens, at work on the drawings' own data.
 *  Open it at 1512 x 900; ?section=table|panel|states|parts and ?theme=light|dark set where it opens. */
export default function Gallery() {
  const [section, setSection] = useState<Section>(() => fromUrl("section", SECTIONS.map((s) => s.id), "table"));
  const [theme, setTheme] = useState<Theme>(() => fromUrl("theme", THEMES, "system"));
  const [overlay, setOverlay] = useState<GalleryOverlay>(null);

  return (
    <div className="tk-gallery" data-theme={theme === "system" ? undefined : theme}>
      <header className="tk-g-top">
        <Mark height={14} />
        <span className="tk-g-name">Kit</span>
        <Tabs label="Gallery sections" idBase="g-sec" items={SECTIONS} value={section} onChange={setSection} />
        <div className="tk-g-theme" role="group" aria-label="Theme">
          {THEMES.map((t) => (
            <Button key={t} size="s" variant={theme === t ? "primary" : "secondary"} aria-pressed={theme === t} onClick={() => setTheme(t)}>
              {t === "system" ? "System" : t === "light" ? "Light" : "Dark"}
            </Button>
          ))}
        </div>
      </header>
      <TabPanel idBase="g-sec" id={section} className="tk-g-panel">
        {section === "table" && <BillsSection onEditView={() => setOverlay({ kind: "view" })} onOpenBill={(bill) => setOverlay({ kind: "bill", bill })} />}
        {section === "panel" && <ReviewSection />}
        {section === "states" && <StatesSection />}
        {section === "parts" && <WordsSection onOpenApp={() => setOverlay({ kind: "app" })} />}
      </TabPanel>
      <GalleryOverlays open={overlay} onClose={() => setOverlay(null)} />
    </div>
  );
}
