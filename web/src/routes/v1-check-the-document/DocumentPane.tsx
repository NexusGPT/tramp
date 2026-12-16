import { useState } from "react";
import { EmptyState, IconButton } from "../../components";
import type { Schemas } from "../../api/index";

const ZOOMS = [50, 75, 100, 125, 150, 200] as const;

export interface DocumentPaneProps {
  file: Schemas["DocumentView"]["file"];
  /** "Receipt" or "Invoice": the name of the pane. */
  title: string;
}

/** The document itself, beside the check, with its zoom (hand-ops.js .docw, .dtools). The file comes through its
 *  signed link: an image is shown as is, a PDF in the browser's own viewer. */
export function DocumentPane({ file, title }: DocumentPaneProps) {
  const [step, setStep] = useState(2);
  const [broken, setBroken] = useState(false);
  const zoom = ZOOMS[step] ?? 100;
  const isPdf = file.contentType === "application/pdf";
  return (
    <aside className="cd-docpane" aria-label={`The ${title.toLowerCase()}`}>
      <div className="cd-doctools">
        <h2 className="cd-doctab">{title}</h2>
        <span className="cd-grow" />
        <IconButton icon="minus" label="Zoom out" variant="raised" disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))} />
        <output className="cd-zoom" aria-live="polite" aria-label="Zoom">
          {zoom}%
        </output>
        <IconButton icon="plus" label="Zoom in" variant="raised" disabled={step === ZOOMS.length - 1} onClick={() => setStep((s) => Math.min(ZOOMS.length - 1, s + 1))} />
      </div>
      <div className="cd-docview">
        {broken ? (
          <EmptyState size="inline" title="The file does not open" text="Its link may have expired. Reload the page to get a new one." />
        ) : isPdf ? (
          <object className="cd-paper cd-pdf" data={file.url} type="application/pdf" aria-label={file.fileName} style={{ width: `${zoom}%` }}>
            <a href={file.url}>Open {file.fileName}</a>
          </object>
        ) : (
          <img className="cd-paper" src={file.url} alt={`${title}: ${file.fileName}`} style={{ width: `${zoom}%` }} onError={() => setBroken(true)} />
        )}
      </div>
    </aside>
  );
}
