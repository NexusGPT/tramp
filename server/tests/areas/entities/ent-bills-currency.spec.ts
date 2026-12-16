// A bill read in another currency keeps that currency (grant of 553c7680): a $1,200.00 read is a $1,200.00 bill, never
// a €1,200.00 one, on both paths that write a bill from a read: POST /v1/bills (add-bill.ts) and the intake fallback
// (areas/intake/hand-bill.ts). On the demo seed of 17 Nov 2026 in a scratch database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handBillFallback } from "../../../src/areas/intake/hand-bill.js";
import { openDatabase } from "../../../src/core/index.js";
import type { CoreDatabase } from "../../../src/core/index.js";
import { RIG_TIMEOUT_MS, TEST_TIMEOUT_MS, fixtureFile, readValues, startRig } from "../../high-risk/rig.js";
import type { Rig } from "../../high-risk/rig.js";
import { AURORE, ORG, PER, lit, people } from "../../high-risk/v2/books/kit.js";

let rig: Rig;
let db: CoreDatabase;
const usd = (cents: number) => ({ cents, currency: "USD" as const });
const bill = (invoiceNumber: string) => readValues({
  supplier: "Figma Inc.", invoiceNumber, total: usd(120000), vat: usd(20826), date: "2026-11-10", dueOn: "2026-12-10", iban: "BE00 0000 0000 0118", reference: null,
});
beforeAll(async () => {
  rig = await startRig({ name: "entbills", seed: true, fixtures: { "bill-usd-add": bill("FIG-INV-77"), "bill-usd-mail": bill("FIG-INV-78") } });
  const opened = openDatabase(rig.env, (m, e) => console.error(m, e.message));
  if (opened === null) throw new Error("the checks need the scratch database (TRAMP_DATABASE_URL)");
  db = opened;
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await db?.close?.();
  await rig?.close();
});
const text = (v: string): string => `'${v.replace(/'/g, "''")}'`;
const stored = (number: string) =>
  rig.sql(`SELECT total_cents::text, total_currency, vat_cents::text, vat_currency FROM bill WHERE number = ${text(number)} AND entity_id = ${lit(AURORE)}`);

describe("a bill read in another currency", () => {
  it("BILL-USD-1 a $1,200.00 bill added from its file is stored as $1,200.00 with $208.26 VAT", { timeout: TEST_TIMEOUT_MS }, async () => {
    const { marc } = await people(rig);
    const added = await rig.call("POST", "/v1/bills", { token: marc.token, body: { entityId: AURORE, source: "photo", file: fixtureFile("bill-usd-add") } });
    expect(stored("FIG-INV-77"), `the row as read, never euros (answer ${added.status} ${added.text.slice(0, 200)})`).toEqual([["120000", "USD", "20826", "USD"]]);
    expect(added.status, added.text.slice(0, 300)).toBe(201);
    // The answer still reads the bill as euros: version 1's bill read (get-bill.ts through list-movements.ts money())
    // and the BillDetail contract are EUR only, outside this part (named in docs/lanes/svc-entities.md).
  });

  it("BILL-USD-2 a $1,200.00 bill handed from a bills address keeps its dollars", { timeout: TEST_TIMEOUT_MS }, async () => {
    const sql = async <R,>(text: string, values: unknown[]): Promise<R[]> => (await db.pool.query(text, values)).rows as R[];
    const file = fixtureFile("bill-usd-mail", "application/pdf");
    const handled = await handBillFallback({
      sql, ports: rig.ports, log: () => undefined, now: "2026-11-17T09:00:00+01:00", intakeMailId: "iml_entbills0001",
      mail: {
        messageId: "<entbills-1@test>", from: "billing@figma.test", to: ["factures@aurore.test"], cc: [], subject: "Invoice FIG-INV-78",
        receivedAt: "2026-11-17T08:55:00+01:00", inReplyTo: null, labels: [], authenticationResults: null,
        attachments: [{ fileName: file.fileName, contentType: file.contentType, bytes: new Uint8Array(Buffer.from(file.contentBase64, "base64")) }],
      },
      address: { id: "ina_entbills01", organisationId: ORG, entityId: AURORE, purpose: "bills", address: "factures@aurore.test", createdBy: PER.marc },
    });
    expect(handled?.billIds.length, `one draft bill (${JSON.stringify(handled)})`).toBe(1);
    expect(stored("FIG-INV-78"), "the row as read, never euros").toEqual([["120000", "USD", "20826", "USD"]]);
  });
});
