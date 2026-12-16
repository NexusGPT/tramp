import { describe, expect } from "vitest";
import { openDatabase } from "../../../src/core/index.js";
import { markBillPaid } from "../../../src/usecases/mark-bill-paid.js";
import { call, done, lit, SEED, signInMarc } from "../../high-risk/v2/payables/kit.js";
import type { AreaRig } from "./area.js";
import { row } from "./area.js";
import { stageOf, TODAY } from "./helpers.js";

/**
 * A bill in another currency (docs/CORE-SEAMS-V2.md round 3, "A read amount keeps its currency", and the lead's rule of
 * 16 Dec): a payment order and a paid mark carry the bill's own amount and currency (the bank pays the invoice's
 * currency), never the euro value; a euro figure shown beside it is the converted value and says so. A foreign total
 * equals a payment only through the movement's original bank amount, in the same currency, to the cent.
 * Elec Benelux's seeded bill is made a USD bill of $1,200.00, dated 10 Nov 2026; the ECB rate of 9 Nov is 1.05 USD per
 * euro (invented), so its euro value is €1,142.86 (120000 × 1,000,000 / 1,050,000 = 114285.7, half up).
 */
const ELEC = SEED.bill.elec;

function usdBill(rig: AreaRig): void {
  rig.sql(
    `UPDATE bill SET total_currency = 'USD', total_cents = 120000, vat_cents = NULL, vat_currency = NULL, issued_on = '2026-11-10' WHERE id = ${lit(ELEC)};
     INSERT INTO fx_rate (id, currency, rate_date, per_euro_micros, per_euro_currency, per_euro_per, source, read_at)
     VALUES ('fxr_testusd0001', 'USD', '2026-11-09', 1050000, 'USD', 'euro', 'ecb', '2026-11-09T16:00:00+01:00')`,
  );
}

function movement(rig: AreaRig, id: string, euroCents: number, original: { cents: number; currency: string } | null): void {
  rig.sql(
    `INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, amount_currency, counterparty, counterparty_iban, reference, bank_id,
       original_amount_cents, original_amount_currency)
     VALUES (${lit(id)}, ${lit(SEED.aurore)}, 'BE12 3456 7890 2204', '2026-11-17', 'out', ${euroCents}, 'EUR', 'Elec Benelux', '${SEED.iban.elecBenelux}', NULL, 'bank-${id}',
       ${original === null ? "NULL" : original.cents}, ${original === null ? "NULL" : `'${original.currency}'`})`,
  );
}

describe("bills-pay: a bill in another currency keeps its own amount and currency", () => {
  row("BILL-currency", "Pay on a USD bill: the order carries $1,200.00 in USD; the euro figure beside it is converted and says so", ["v2-bills-pay"], async (rig) => {
    const marc = await signInMarc(rig);
    usdBill(rig);
    const paid = await call(rig, marc, "createPaymentOrder", { params: { billId: ELEC }, body: {} });
    done(paid, "createPaymentOrder", "Pay the USD bill");
    const body = paid.body as { paymentOrder: { amount: unknown }; handOff: { kind: string; amount?: unknown }; euroValue?: unknown };
    expect(body.paymentOrder.amount, "the order's amount is the bill's own, in USD").toEqual({ cents: 120000, currency: "USD" });
    expect(body.handOff.kind, "the bank link pays euros only: the person copies the details").toBe("copy_details");
    expect(body.handOff.amount, "the details to copy are in USD").toEqual({ cents: 120000, currency: "USD" });
    expect(body.euroValue, "the euro figure beside it is the converted value and says so").toEqual({ amount: { cents: 114286, currency: "EUR" }, rateDate: "2026-11-09", converted: true });
    expect(rig.sql(`SELECT amount_cents, amount_currency FROM payment_order WHERE bill_id = ${lit(ELEC)}`), "the stored order").toEqual([["120000", "USD"]]);
    expect(rig.seen.length, "no euro call to the bank").toBe(0);
  });

  row("BILL-currency", "a USD bill is marked paid only by the movement's original USD amount, never by the same number of euro cents", ["v2-bills-pay"], async (rig) => {
    usdBill(rig);
    const db = openDatabase(rig.env, () => undefined)!;
    try {
      const job = { db, ports: rig.ports, log: () => undefined };
      const time = { today: TODAY, now: `${TODAY}T10:00:00+01:00` };
      movement(rig, "mv_testeuro0001", 120000, null);
      expect(await markBillPaid(job, { entityId: SEED.aurore, movementId: "mv_testeuro0001", time }), "€1,200.00 does not pay $1,200.00").toBeNull();
      expect(stageOf(rig, ELEC), "the USD bill is still to pay").toBe("to_pay");
      movement(rig, "mv_testusd00001", 114286, { cents: 120000, currency: "USD" });
      expect(await markBillPaid(job, { entityId: SEED.aurore, movementId: "mv_testusd00001", time }), "the movement whose original amount is $1,200.00 pays it").toEqual({ billId: ELEC });
      expect(stageOf(rig, ELEC), "control: marked paid").toBe("paid");
    } finally {
      await db.close();
    }
  });
});
