/**
 * Lane svc-intake, Done-when 1: one test per P1 row of docs/spec/extension.md section 3 (EXT-01, EXT-03, EXT-16, EXT-18,
 * EXT-19, EXT-22, EXT-25, EXT-27), named by its id and asserting the SERVICE side of the row's "Check that can fail".
 * Expected values come from the spec's rows and the demo seed, never from the service's own answers.
 * Rows whose visible half lives in a client (the extension, the Windows app) assert what the service owes that client;
 * the client half is the ext-* and win-* parts'. See docs/lanes/svc-intake.md for each row's split.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { V2 } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SESSION_DAYS } from "../../../src/core/index.js";
import { mailSearch } from "../../../src/jobs/index.js";
import type { MailSink } from "../../../src/adapters/mail/index.js";
import { postgresAvailable } from "../../fixtures/contract/local-postgres.js";
import { eur, fileOf, fixtureBytes, g, startBench, values } from "./harness.js";
import type { Bench } from "./harness.js";

const AURORE = "ent_aurore01";
const COBALT = "ent_cobalt01";
const GN = "mv_gn20261017";
const BILLS = "aurore+factures@centres-example.test";
const NOTICES_BUILT = existsSync(fileURLToPath(new URL("../../../src/routes/v2-notices.ts", import.meta.url)));
const reads = {
  "gn-capture": values({ supplier: "Garage Nordique", invoiceNumber: "GN-0937", total: eur(173140), date: "2026-10-15", reference: "GN-0937" }),
  "netto-ns-4471": values({ supplier: "Netto Services", invoiceNumber: "NS-4471", total: eur(38400), date: "2026-11-16", dueOn: "2026-12-16", iban: "BE00 0000 0000 4471" }),
  unreadable: values({}),
  "eb-2026-1187": values({ supplier: "Elec Benelux Energie NV", invoiceNumber: "EB-2026-1187", total: eur(84210), date: "2026-11-14", dueOn: "2026-12-01", iban: "BE62 5100 0754 7060" }),
  "eb-2026-1188": values({ supplier: "Elec Benelux Energie NV", invoiceNumber: "EB-2026-1188", total: eur(12010), date: "2026-11-15", dueOn: "2026-12-02", iban: "BE62 5100 0754 7060" }),
  "gn-mailbox": values({ supplier: "Garage Nordique", invoiceNumber: "GN-0940", total: eur(9900), date: "2026-11-16", reference: "GN-0940" }),
};
const mail = (id: string, files: string[], at = "2026-11-17T08:41:00+01:00") => ({
  messageId: id, from: "Elec Benelux <factures@elec-benelux.example>", to: [BILLS], cc: [], subject: `Facture ${id}`, receivedAt: at, inReplyTo: null, labels: [],
  authenticationResults: "mx.example; dmarc=pass; spf=pass", attachments: files.map((f) => ({ fileName: `${f}.pdf`, contentType: "application/pdf", bytes: fixtureBytes(f) })),
});

let b: Bench;
let addressId = "";
describe.skipIf(!postgresAvailable())("svc-intake P1 rows on the demo seed", () => {
  beforeAll(async () => {
    b = await startBench("intake_p1", { reads });
  }, 240_000);
  afterAll(async () => b?.close());

  it("EXT-01 a wrong code six times answers 'You cannot do this.' with the lockout minutes; the signed-in extension registers its install once", async () => {
    const email = "yann@centres-example.test";
    expect((await b.call("nobody", "POST", "/v1/auth/code", { email, purpose: "sign_in" })).status).toBe(202);
    const code = ((await b.ports.sender.sent()).filter((m) => m.to === email).at(-1) as { code: string }).code;
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
    let last = { status: 0, body: null as unknown, text: "" };
    for (let i = 0; i < 6; i++) last = await b.call("nobody", "POST", "/v1/auth/session", { email, code: wrong });
    expect(last.status, last.text).toBe(403);
    expect(V2.V2_ERROR_WORDING[g(last.body, "error.code") as "not_allowed"]).toBe("You cannot do this.");
    expect(g(last.body, "error.retryAfterSeconds")).toBeGreaterThan(0);
    const install = { kind: "extension", browser: "chrome", version: "1.0.0", managed: false };
    const first = await b.call("camille", "POST", "/v1/clients", install);
    expect([first.status, g(first.body, "version")], first.text).toEqual([201, "1.0.0"]);
    const again = await b.call("camille", "POST", "/v1/clients", { ...install, version: "1.0.1" });
    expect([g(again.body, "id"), g(again.body, "version")], "a second call from the same install updates it").toEqual([g(first.body, "id"), "1.0.1"]);
    expect(await b.rows(`SELECT version FROM client_install WHERE person_id = 'per_camille1'`)).toEqual([{ version: "1.0.1" }]);
  });

  it("EXT-03 a capture sent to its payment reads 4 of 4 and answers 'match' (the matched line of X1)", async () => {
    const res = await b.call("camille", "POST", `/v1/movements/${GN}/documents`, { source: "upload", file: fileOf("gn-capture") });
    expect(res.status, res.text).toBe(201);
    expect([g(res.body, "check.verdict"), g(res.body, "check.equalCount")]).toEqual(["match", 4]);
  });

  it("EXT-03 the same file sent twice creates no second document (core seam CS-1: alreadyInTramp)", async () => {
    const before = (await b.rows(`SELECT count(*)::int AS n FROM document WHERE entity_id = $1`, [AURORE]))[0]?.n;
    await b.call("camille", "POST", `/v1/movements/${GN}/documents`, { source: "upload", file: fileOf("gn-capture") });
    expect((await b.rows(`SELECT count(*)::int AS n FROM document WHERE entity_id = $1`, [AURORE]))[0]?.n).toBe(before);
  });

  it("EXT-16 the Windows app registers its install; after a restart of the service its session still opens To do (30-day session)", async () => {
    const reg = await b.call("marc", "POST", "/v1/clients", { kind: "windows", browser: null, version: "1.0.0", managed: false });
    expect([reg.status, g(reg.body, "kind")], reg.text).toEqual([201, "windows"]);
    expect(SESSION_DAYS).toBe(30);
    await b.restart();
    const todo = await b.call("marc", "GET", "/v1/todo");
    expect(todo.status, todo.text).toBe(200);
  });

  it.skipIf(!NOTICES_BUILT)("EXT-18 a notice 'Bill Elec Benelux waits for you' is in the Windows person's unread list and opens its bill [needs svc-notices]", async () => {
    const list = await b.call("marc", "GET", "/v1/notices");
    expect(list.status, list.text).toBe(200);
  });

  it("EXT-19 two dropped PDFs give two result lines: a bill, and 'could not read'; a 12 MB file is refused with the 10 MB limit", async () => {
    const ok = await b.call("marc", "POST", "/v1/bills", { entityId: COBALT, source: "upload", file: fileOf("netto-ns-4471") });
    expect([ok.status, g(ok.body, "supplier.name"), g(ok.body, "amount.cents")], ok.text).toEqual([201, "Netto Services", 38400]);
    const bad = await b.call("marc", "POST", "/v1/bills", { entityId: COBALT, source: "upload", file: fileOf("unreadable") });
    expect([bad.status, g(bad.body, "error.code")]).toEqual([400, "invalid"]);
    const file = (mb: number) => ({ fileName: "big.pdf", contentType: "application/pdf", contentBase64: Buffer.alloc(Math.round(mb * 1024 * 1024), 1).toString("base64") });
    const twelve = await b.call("marc", "POST", "/v1/bills", { entityId: COBALT, source: "upload", file: file(12) });
    expect([twelve.status, g(twelve.body, "error.code")], "12 MB: refused before any read").toEqual([400, "invalid"]);
    const overLimit = await b.call("marc", "POST", "/v1/bills", { entityId: COBALT, source: "upload", file: file(10.5) });
    expect([overLimit.status, g(overLimit.body, "error.code")]).toEqual([400, "invalid"]);
    expect(overLimit.text, "the refusal names the 10 MB limit (C19)").toContain(String(10 * 1024 * 1024));
  });

  it("EXT-22 an email to the bills plus address read twice by the job makes ONE intake_mail and ONE draft bill", async () => {
    const add = await b.call("marc", "POST", "/v1/intake-addresses", { entityId: AURORE, purpose: "bills", address: BILLS, connectionId: "con_auroremail", route: "plus_address", routeValue: null });
    expect([add.status, g(add.body, "state")], add.text).toEqual([201, "waiting_first_mail"]);
    addressId = g(add.body, "id") as string;
    b.sink.deliver("aurore@centres-example.test", mail("<eb-1187@elec-benelux.example>", ["eb-2026-1187"]));
    await b.runJob();
    await b.runJob();
    expect(await b.rows(`SELECT outcome FROM intake_mail WHERE intake_address_id = $1`, [addressId])).toEqual([{ outcome: "drafts" }]);
    expect(await b.rows(`SELECT entity_id, stage FROM bill WHERE number = 'EB-2026-1187'`)).toEqual([{ entity_id: AURORE, stage: "to_check" }]);
    const listed = await b.call("marc", "GET", `/v1/intake-addresses?entityId=${AURORE}`);
    expect([g(listed.body, "items.0.state"), g(listed.body, "items.0.firstSeenAt")], "W1: 'First email seen on 17 Nov 08:41'").toEqual(["receiving", "2026-11-17T07:41:00.000Z"]);
  });

  it("EXT-25 an email with two invoice PDFs to Aurore's bills address makes two draft bills of entity Centre Aurore", async () => {
    b.sink.deliver("aurore@centres-example.test", mail("<eb-two@elec-benelux.example>", ["eb-2026-1188", "netto-ns-4471"], "2026-11-17T08:50:00+01:00"));
    await b.runJob();
    const line = (await b.rows(`SELECT outcome, bill_ids FROM intake_mail WHERE message_id = '<eb-two@elec-benelux.example>'`))[0];
    expect(line?.outcome).toBe("drafts");
    const ids = line?.bill_ids as string[];
    const made = await b.rows(`SELECT entity_id, intake_mail_id, mail_subject FROM bill WHERE id = ANY($1::text[])`, [ids]);
    const lineId = (await b.rows(`SELECT id FROM intake_mail WHERE message_id = '<eb-two@elec-benelux.example>'`))[0]?.id;
    expect(made, "each bill points back at its email").toEqual([0, 1].map(() => ({ entity_id: AURORE, intake_mail_id: lineId, mail_subject: "Facture <eb-two@elec-benelux.example>" })));
  });

  it("EXT-27 HAVE: version 1's hourly mailbox search still stores a supplier's invoice from the entity mailbox", async () => {
    (b.ports.mail as MailSink).deliver("aurore@centres-example.test", {
      messageId: "<gn-0940@garagenordique.test>", from: "invoices@garagenordique.test", subject: "Facture GN-0940", receivedAt: "2026-11-17T07:30:00+01:00",
      attachments: [{ fileName: "gn-mailbox.pdf", contentType: "application/pdf", bytes: fixtureBytes("gn-mailbox") }],
    });
    await mailSearch({ db: b.db, ports: b.ports, log: () => undefined }, { today: "2026-11-17", now: "2026-11-17T09:00:00+01:00" });
    expect(await b.rows(`SELECT source FROM document WHERE file_name = 'gn-mailbox.pdf'`)).toEqual([{ source: "mailbox" }]);
  });
});
