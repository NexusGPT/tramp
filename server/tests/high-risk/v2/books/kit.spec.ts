// The instrument of the books money tests: the seeder's row encoding (kit.ts encodeRow), checked without a database.
/**
 * Not a section 9 row: this guards the kit every row spec arranges its data with. A seeder that writes a Money field
 * into the wrong columns, or doubles no quote, would make a row spec red (or green) for the kit's fault.
 */
import { expect, it } from "vitest";
import { encodeRow } from "./kit.js";
import type { Column } from "./kit.js";

const cols = (spec: Array<[string, string]>) => new Map<string, Column>(spec.map(([name, udt]) => [name, { name, dataType: udt, udt }]));

it("TESTS-MONEY-BOOKS-190 the seeder writes Money as x_cents + x_currency when the table splits it", () => {
  const r = encodeRow("coding", { vatPaid: { cents: 1803, currency: "EUR" }, vatRecoverable: null }, cols([["vat_paid_cents", "int8"], ["vat_paid_currency", "text"], ["vat_recoverable_cents", "int8"], ["vat_recoverable_currency", "text"]]));
  expect(r.names).toEqual(['"vat_paid_cents"', '"vat_paid_currency"', '"vat_recoverable_cents"', '"vat_recoverable_currency"']);
  expect(r.values).toEqual(["1803", "'EUR'", "NULL", "NULL"]);
});

it("TESTS-MONEY-BOOKS-191 the seeder writes Money as jsonb when the table keeps one column, and arrays as typed arrays", () => {
  const r = encodeRow("movement_line", { amount: { cents: 10, currency: "EUR" }, entityIds: ["ent_a", "ent_b"], empty: [] }, cols([["amount", "jsonb"], ["entity_ids", "_text"], ["empty", "_text"]]));
  expect(r.values).toEqual([`'{"cents":10,"currency":"EUR"}'::jsonb`, "ARRAY['ent_a', 'ent_b']::text[]", "'{}'::text[]"]);
});

it("TESTS-MONEY-BOOKS-192 the seeder doubles quotes, quotes every column name, and refuses a field with no column", () => {
  const r = encodeRow("movement", { counterparty: `=HYPERLINK("x") l'été`, check: "gap" }, cols([["counterparty", "text"], ["check", "text"]]));
  expect(r.values[0]).toBe(`'=HYPERLINK("x") l''été'`);
  expect(r.names).toEqual(['"counterparty"', '"check"']);
  expect(() => encodeRow("movement", { nowhere: 1 }, cols([["counterparty", "text"]]))).toThrow(/no column nowhere/);
});
