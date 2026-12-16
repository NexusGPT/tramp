import { V2 } from "@tramp/contracts";
import type { Rig } from "../../high-risk/rig.js";

/**
 * One stored ECB rate, checked against the contract's fx_rate record first. The books kit's seedRate leaves out
 * perEuro.currency, so the contract refuses its row (handback in docs/lanes/svc-entities.md); this one carries it.
 */
const text = (v: string): string => `'${v.replace(/'/g, "''")}'`;

export function seedFxRate(rig: Rig, n: number, currency: string, rateDate: string, perEuroMicros: number): string {
  const id = `fxr_entp1${String(n).padStart(4, "0")}`;
  const row = V2.FxRate.parse({ id, currency, rateDate, perEuro: { micros: perEuroMicros, currency, per: "euro" }, source: "ecb", readAt: `${rateDate}T16:00:00+01:00` });
  rig.sql(
    `INSERT INTO fx_rate (id, currency, rate_date, per_euro_micros, per_euro_currency, per_euro_per, source, read_at) VALUES (${text(row.id)}, ${text(row.currency)}, ${text(row.rateDate)}, ${row.perEuro.micros}, ${text(row.perEuro.currency)}, 'euro', 'ecb', ${text(row.readAt)})`,
  );
  return id;
}
