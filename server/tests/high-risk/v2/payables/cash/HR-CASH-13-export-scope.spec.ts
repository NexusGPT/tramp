/**
 * HR-CASH-13, docs/spec/cash-forecast.md section 9, row "Export leaks data":
 * "`exportTable` with table key `bank_movements` for the Aurore-only role holds no Lumen row; the file link expires
 * as version 1 links."
 *
 * Red on the stubs: createRole answers 501 not_built.
 * Positive control: the export holds an Aurore movement.
 */
import { expect } from "vitest";
import { call, done, fileText, hr, SEED, signInMarc } from "../kit.js";
import { auroreCashReader } from "./cash.js";

hr("HR-CASH-13", "cash-forecast.md", "Export leaks data", ["createRole", "updatePerson", "exportTable"], async (rig) => {
  const marc = await signInMarc(rig);
  const nadia = await auroreCashReader(rig, marc);
  const exported = await call(rig, nadia, "exportTable", { params: { tableKey: "bank_movements" }, body: { format: "csv" } });
  done(exported, "exportTable", "Nadia exports the bank movements");
  const csv = await fileText(rig, exported, "the export file");
  const aureroMv = rig.sql(`SELECT counterparty FROM movement WHERE entity_id = '${SEED.aurore}' ORDER BY date DESC LIMIT 1`)[0]![0]!;
  expect(csv, "control: an Aurore movement is there").toContain(aureroMv);
  expect(csv.replace(/\s+/g, ""), "no Lumen account").not.toContain("BE68770000005530");
  for (const [id] of rig.sql(`SELECT id FROM movement WHERE entity_id = '${SEED.lumen}' LIMIT 50`)) expect(csv, `no Lumen row ${id}`).not.toContain(id!);
  expect(exported.text, "the link expires (an expiry time is given, as version 1 links)").toMatch(/expires/i);
});
