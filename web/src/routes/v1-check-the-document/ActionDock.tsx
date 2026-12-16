import { useRef } from "react";
import { Button, StatusWord } from "../../components";
import type { CheckWords } from "./check-words";
import { ACCEPT_ATTR } from "./file-to-upload";

export type DockState =
  | { kind: "ready" }
  | { kind: "matching" }
  | { kind: "matched"; next: string | null }
  | { kind: "failed"; words: string };

export interface ActionDockProps {
  verdict: CheckWords["verdict"];
  noun: CheckWords["noun"];
  state: DockState;
  capturing: boolean;
  /** Words refusing a picked file, or the service's words when the new file failed. */
  captureWords: string | null;
  onMatch: () => void;
  onCapture: (file: File) => void;
}

/** Why Match and close is not offered, in the person's words. */
function blockedWords(verdict: CheckWords["verdict"], noun: string): string | null {
  if (verdict === "match") return null;
  if (verdict === "unreadable") return `tramp could not read this ${noun}. Capture it again.`;
  return "A detail differs. Compare it on your phone, or capture again.";
}

/** The page's actions, at the foot: Capture again at the left, Match and close at the right (hand-ops.js dock). */
export function ActionDock({ verdict, noun, state, capturing, captureWords, onMatch, onCapture }: ActionDockProps) {
  const input = useRef<HTMLInputElement>(null);
  const blocked = blockedWords(verdict, noun);
  return (
    <div className="cd-dock" role="group" aria-label="Actions">
      <input
        ref={input}
        className="tk-sr-only"
        type="file"
        accept={ACCEPT_ATTR}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onCapture(f);
        }}
      />
      {state.kind !== "matched" && (
        <Button variant="ghost" disabled={capturing} onClick={() => input.current?.click()}>
          {capturing ? "Reading…" : "Capture again"}
        </Button>
      )}
      {captureWords && (
        <p className="cd-dock-note" role="alert">
          {captureWords}
        </p>
      )}
      <span className="cd-grow" />
      {state.kind === "matched" ? (
        <p className="cd-dock-note" role="status">
          <StatusWord tone="ok">Matched · the payment is closed</StatusWord>
          {state.next && <span className="cd-dock-next">{state.next}</span>}
        </p>
      ) : (
        <>
          {state.kind === "failed" ? (
            <p className="cd-dock-note cd-dock-error" role="alert">
              {state.words}
            </p>
          ) : (
            <p className="cd-dock-note">{blocked ?? "Closes the payment in To do"}</p>
          )}
          <Button variant="primary" disabled={blocked !== null || state.kind === "matching"} onClick={onMatch}>
            {state.kind === "matching" ? "Matching…" : "Match and close"}
          </Button>
        </>
      )}
    </div>
  );
}
