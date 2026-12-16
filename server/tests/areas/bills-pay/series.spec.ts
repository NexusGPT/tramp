import { describe, expect } from "vitest";
import { call, done, lit, runAreaJobs, SEED, signInCamille, signInMarc } from "../../high-risk/v2/payables/kit.js";
import type { AreaRig } from "./area.js";
import { row } from "./area.js";

/**
 * BILL-57 and BILL-58 (bill-pay.md section 3) under the lead's ruling (docs/CORE-SEAMS-V2.md "A bill series"; HR-BILL-12
 * rewritten to it): the series job makes each bill SERIES_CREATE_DAYS_BEFORE (10) days before its payment date,
 * numbered OUT-77, OUT-77-2, OUT-77-3. The FIRST bill takes the normal approvals (nobody approves a bill they added,
 * bill-pay.md:527). A later bill is approved alone by the series rule only while supplier, total and IBAN equal the
 * APPROVED first bill; that approval is recorded as the series rule's, naming the series' author. A changed IBAN goes to
 * step 1. The series row is written as svc-bills-intake's createSeries writes it (its routes are not on this copy);
 * Marc's approval of bill 1 is written as version 1's approve writes it (approval row, stage to_pay).
 */
const NEW_IBAN = "BE71 0961 2345 6769"; // published example IBAN (checksum-valid, never a real person's account)

function seriesRow(rig: AreaRig, author: string): void {
  const template = {
    entityId: SEED.aurore, supplierId: SEED.supplier.elec, total: { cents: 109218, currency: "EUR" }, iban: SEED.iban.elecBenelux,
    description: "Electricity, monthly", number: "OUT-77", endsDetail: { after: 6 }, day: 27, approveNextBill: false, made: 0,
  };
  rig.sql(
    `INSERT INTO bill_series (id, organisation_id, template, frequency, ends, approve_each, next_payment_date, created_by, active)
     VALUES ('rbs_testseries01', ${lit(SEED.org)}, '${JSON.stringify(template)}'::jsonb, 'monthly_on_day', 'after_count', false, '2026-11-27', ${lit(author)}, true)`,
  );
}

const seriesBills = (rig: AreaRig) =>
  rig.sql(`SELECT id, number, stage, iban, to_char(due_on, 'YYYY-MM-DD') FROM bill WHERE series_id = 'rbs_testseries01' ORDER BY series_index`);
const approvalsOf = (rig: AreaRig, billId: string) => rig.sql(`SELECT person_id, verdict, coalesce(reason, '') FROM approval WHERE bill_id = ${lit(billId)} AND reset = false`);

describe("bills-pay: the bill series job (BILL-57, BILL-58, HR-BILL-12)", () => {
  row("BILL-57", "bill 1 waits for normal approvals; bill 2 equal to the approved bill 1 is approved alone by the series rule; a changed IBAN goes to step 1", ["v2-bills-pay"], async (rig) => {
    const camille = await signInCamille(rig);
    const marc = await signInMarc(rig);
    seriesRow(rig, camille.personId);

    await runAreaJobs(rig, "bills-pay", "2026-11-16");
    expect(seriesBills(rig).length, "11 days before the payment date: no bill yet").toBe(0);
    await runAreaJobs(rig, "bills-pay", "2026-11-17");
    await runAreaJobs(rig, "bills-pay", "2026-11-17");
    const first = seriesBills(rig);
    expect(first.length, "one bill, even after two runs on the same day").toBe(1);
    expect(first[0]!.slice(1), "bill 1: OUT-77, paid on 27 Nov, waiting for its normal approvals").toEqual(["OUT-77", "to_approve", SEED.iban.elecBenelux, "2026-11-27"]);
    expect(approvalsOf(rig, first[0]![0]!), "the job approved nothing").toEqual([]);

    // Marc approves bill 1, as version 1's approve writes it
    rig.sql(
      `INSERT INTO approval (id, entity_id, bill_id, person_id, step, verdict, at) VALUES ('apr_testseries01', ${lit(SEED.aurore)}, ${lit(first[0]![0]!)}, ${lit(marc.personId)}, 1, 'approved', '2026-11-18T09:00:00+01:00');
       UPDATE bill SET stage = 'to_pay' WHERE id = ${lit(first[0]![0]!)}`,
    );

    await runAreaJobs(rig, "bills-pay", "2026-12-17");
    const second = seriesBills(rig)[1]!;
    expect(second.slice(1), "bill 2: OUT-77-2, equal to the approved bill 1, approved alone").toEqual(["OUT-77-2", "to_pay", SEED.iban.elecBenelux, "2026-12-27"]);
    const rule = approvalsOf(rig, second[0]!);
    expect(rule.map((r) => r.slice(0, 2)), "recorded as the series rule's approval, naming the series' author").toEqual([[camille.personId, "approved"]]);
    expect(rule[0]![2], "the reason says it is the series rule").toContain("series rule");
    done(await call(rig, marc, "createPaymentOrder", { params: { billId: second[0]! }, body: {} }), "createPaymentOrder", "bill 2 can be paid");

    rig.sql(`UPDATE bill_series SET template = template || jsonb_build_object('iban', '${NEW_IBAN}', 'approveNextBill', true) WHERE id = 'rbs_testseries01'`);
    await runAreaJobs(rig, "bills-pay", "2027-01-17");
    const third = seriesBills(rig)[2]!;
    expect(third.slice(1), "bill 3: OUT-77-3 with the new IBAN waits at step 1").toEqual(["OUT-77-3", "to_approve", NEW_IBAN, "2027-01-27"]);
    expect(approvalsOf(rig, third[0]!), "no approval was written for bill 3").toEqual([]);
  });
});
