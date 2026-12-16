import type { V2 } from "@tramp/contracts";
import { moneyParts } from "./format";
import "./Money.css";

export interface MoneyProps {
  value: V2.Money | V2.SignedMoney;
  /** m = in a row or a sentence (the text size around it); l = a figure (24 px); xl = the lead figure (32 px). */
  size?: "m" | "l" | "xl";
  /** true (the default) draws the minor units smaller and grey, as the look does; false writes them at full size. */
  split?: boolean;
  /** late = red, for an amount that is overdue or over its plan. */
  tone?: "default" | "late" | "muted";
}

/** An amount of money from the contract's minor units: €5,094.56. */
export function Money({ value, size = "m", split = true, tone = "default" }: MoneyProps) {
  const p = moneyParts(value);
  return (
    <span className="tk-money" data-size={size} data-tone={tone}>
      {split ? (
        <>
          {p.whole}
          {p.minor && <span className="tk-money-minor">{p.minor}</span>}
        </>
      ) : (
        p.full
      )}
    </span>
  );
}
