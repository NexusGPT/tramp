/**
 * HR-SUP-10, docs/spec/vendors.md section 9, row "A Lumen member reads Aurore's spend at a shared supplier":
 * "Lumen member `getSupplier` on Delvaux returns no Aurore bill or movement, and spend €0.00."
 *
 * Red on the stubs: getSupplier answers 501 not_built.
 * Fails on a built service if: a supplier's spend, bills or movements are summed over the organisation, not over the
 * reader's entities.
 * Positive control: Marc (finance lead) sees DT-2026-118 and a spend above €0.00.
 */
import { expect } from "vitest";
import { call, done, hr, objects, SEED, SOFIA, signInMarc } from "../kit.js";

const spendCents = (body: unknown) => objects(body, (o) => "spend" in o).map((o) => (o.spend as { cents?: number } | null)?.cents ?? null);

hr("HR-SUP-10", "vendors.md", "A Lumen member reads Aurore's spend at a shared supplier", ["getSupplier"], async (rig) => {
  const sofia = await rig.signIn(SOFIA);
  const marc = await signInMarc(rig);
  const lumen = await call(rig, sofia, "getSupplier", { params: { supplierId: SEED.supplier.delvaux } });
  done(lumen, "getSupplier", "Sofia (Lumen) reads Delvaux");
  for (const leak of [SEED.bill.delvaux, "DT-2026-118"]) expect(lumen.text, `no Aurore bill: ${leak}`).not.toContain(leak);
  const aureroMovements = rig.sql(`SELECT id FROM movement WHERE entity_id = '${SEED.aurore}' AND (counterparty_iban = '${SEED.iban.delvauxOld}' OR counterparty_iban = '${SEED.iban.delvauxOld.replace(/\s+/g, "")}')`).map((r) => r[0]!);
  for (const mv of aureroMovements) expect(lumen.text, `no Aurore movement: ${mv}`).not.toContain(mv);
  expect(spendCents(lumen.body), "spend €0.00 for Lumen").toEqual([0]);

  const lead = await call(rig, marc, "getSupplier", { params: { supplierId: SEED.supplier.delvaux } });
  expect(lead.text, "control: Marc sees DT-2026-118").toContain("DT-2026-118");
  expect((spendCents(lead.body)[0] ?? 0) > 0, "control: Marc sees a spend above €0.00").toBe(true);
});
