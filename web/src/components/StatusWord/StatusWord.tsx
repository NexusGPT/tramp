import type { ReactNode } from "react";
import "./StatusWord.css";

export type StatusTone = "late" | "wait" | "ok" | "muted" | "neutral";

export interface StatusWordProps {
  /** late = red dot and red word (only for late or refused); wait = amber dot; ok = green dot;
   *  muted = grey dot, grey word (done, nothing to do); neutral = grey dot, plain word. */
  tone: StatusTone;
  children: ReactNode;
}

/** A state as a dot and a word (look-ramp.css .sd). The word always says the state; the dot never says it alone. */
export function StatusWord({ tone, children }: StatusWordProps) {
  return (
    <span className="tk-status" data-tone={tone}>
      {children}
    </span>
  );
}
