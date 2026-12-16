import { Card, Money, StatusWord } from "../../components";
import { type Movement, paidLabel, stateLine, steps } from "./wording";

/** The lead card: when it was paid, how much, its state, and the three steps Paid, Document, Matched. */
export function HeroCard({ m }: { m: Movement }) {
  const state = stateLine(m);
  return (
    <Card className="pm-hero" aria-label="The payment">
      <div className="pm-hero-main">
        <p className="pm-label">{paidLabel(m)}</p>
        <p className="pm-amount">
          <Money value={m.amount} size="xl" />
        </p>
        <StatusWord tone={state.tone}>{state.text}</StatusWord>
      </div>
      <ol className="pm-steps" aria-label="Steps">
        {steps(m).map((s) => (
          <li key={s.name} className="pm-step" data-mark={s.mark} aria-current={s.mark === "late" ? "step" : undefined}>
            <span className="pm-step-over">{s.over}</span>
            <span className="pm-step-name">{s.name}</span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
