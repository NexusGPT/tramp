import { Card, Money, StatusWord } from "../../components";
import type { CheckWords } from "./check-words";

export interface HeroCardProps {
  words: CheckWords;
  /** The payment's day, for the first step of the line: "12 Nov 2026". */
  paidDay: string | null;
  /** True once the pair is confirmed: the third step is done. */
  matched: boolean;
}

interface Step {
  when: string;
  what: string;
  done: boolean;
}

/** The payment's figure, its verdict, and its three steps: Paid, Document, Matched (hand-ops.js .heroc, .prog). */
export function HeroCard({ words, paidDay, matched }: HeroCardProps) {
  const steps: Step[] = [
    { when: paidDay ?? "Paid", what: "Paid", done: true },
    { when: "Added", what: "Document", done: true },
    { when: matched ? "Done" : "Next", what: "Matched", done: matched },
  ];
  return (
    <Card className="cd-hero" padded aria-label="The payment">
      <div className="cd-hero-figure">
        <p className="cd-hero-label">{words.paidLabel}</p>
        {words.amount && <Money value={words.amount} size="xl" />}
        <StatusWord tone={matched ? "ok" : words.summaryTone}>{matched ? "Matched · the payment is closed" : words.summary}</StatusWord>
      </div>
      <ol className="cd-steps" aria-label="Where this payment stands">
        {steps.map((s) => (
          <li key={s.what} className="cd-step" data-done={s.done ? "" : undefined}>
            <span className="cd-step-dot" aria-hidden="true" />
            <span className="cd-step-when">{s.when}</span>
            <span className="cd-step-what">
              {s.what}
              <span className="tk-sr-only">{s.done ? ", done" : ", next"}</span>
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
