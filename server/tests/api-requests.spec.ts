// api-requests "Done when" on the REAL service (buildApp, route files, server-core), a throwaway Postgres + `npm run migrate` + `npm run seed`; mail = the sink.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { RequestsApi } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMailSink } from "../src/adapters/mail/index.js";
import { buildApp } from "../src/app.js";
import { type CoreDatabase, openDatabase, openSessionFor } from "../src/core/index.js";
import { buildPorts } from "../src/ports/build.js";
import { readEnv } from "../src/ports/env.js";
import type { Clock, Ports } from "../src/ports/index.js";
import { type LocalPostgres, postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";

const SERVER = fileURLToPath(new URL("../", import.meta.url));
const EXAMPLE = RequestsApi.RequestDraft.parse(JSON.parse(readFileSync(`${SERVER}../contracts/examples/draftRequest.garage-nordique.json`, "utf8")));
const [GN, CA, SQ, HP] = ["mv_gn20261017", "mv_ca20261029", "mv_sq20261116", "mv_hp20261102"]; // asked 17 Oct · asked 12 Nov · never asked · open, uncertain pair
const REFUSED = "refused@tramp-req.example"; // the test mailbox fails every send to this address (REQ-007)
const PEOPLE = { camille: "camille@centres-example.test", marc: "marc@centres-example.test", accountant: "accountant@fiduciaire-example.test", lotte: "lotte@verhaegen-example.test", ines: "ines@solo-example.test" };
type Who = keyof typeof PEOPLE;
type Draft = ReturnType<typeof RequestsApi.RequestDraft.parse>;
let pg: LocalPostgres, db: CoreDatabase, app: Awaited<ReturnType<typeof buildApp>>["app"], filesDir: string, ports: Ports, nowAt = "2026-11-17T09:20:00+01:00";
const clock: Clock = { today: () => nowAt.slice(0, 10), now: () => nowAt }, sink = createMailSink(clock), tokens: Partial<Record<Who, string>> = {};
async function post(url: string, who: Who, body: unknown) {
  const res = await app.inject({ method: "POST", url, headers: { authorization: `Bearer ${tokens[who] ?? "none"}` }, payload: body as object });
  const json = JSON.parse(res.body || "null") as { error?: { code?: string } } | null;
  return { status: res.statusCode, text: res.body, json, code: `${res.statusCode} ${json?.error?.code}` };
}
const draft = (who: Who, movementId: string) => post("/v1/requests/drafts", who, { movementId });
const send = (who: Who, d: Draft, tapToken: string | undefined, edits = {}) => post("/v1/requests", who, { movementId: d.movementId, to: d.to, subject: d.subject, body: d.body, ...(tapToken === undefined ? {} : { tapToken }), ...edits });
async function drafted(who: Who, movementId: string): Promise<Draft> {
  const a = await draft(who, movementId);
  expect(a.status, `draft ${movementId}: ${a.text.slice(0, 200)}`).toBe(200);
  return RequestsApi.RequestDraft.parse(a.json);
}
const rows = async (q: string, v: unknown[] = []) => (await db.pool.query(q, v)).rows as Array<Record<string, unknown>>;
const asked = async (mv: string) => (await rows("SELECT asked_date::text AS d FROM open_item WHERE movement_id = $1", [mv]))[0]?.d ?? null;
const ledger = async () => [sink.messages().length, Number((await rows("SELECT count(*)::int AS n FROM request"))[0]?.n)]; // [mails in the sink, request rows]
describe.skipIf(!postgresAvailable())("api-requests on the demo seed", () => {
  beforeAll(async () => {
    [pg, filesDir] = [await startLocalPostgres(), mkdtempSync(`${tmpdir()}/tramp-req-files-`)];
    pg.createDatabase("req");
    const settings = { TRAMP_DATABASE_URL: pg.url("req"), TRAMP_DATABASE_SSL: "off", TRAMP_TODAY: "2026-11-17", TRAMP_FILES_DIR: filesDir, TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no" };
    const runs = ["migrate", "seed"].map((s) => [s, spawnSync("npm", ["run", "-s", s], { cwd: SERVER, env: { ...process.env, ...settings }, encoding: "utf8" })] as const);
    for (const [s, r] of runs) if (r.status !== 0) throw new Error(`npm run ${s} exit ${r.status}: ${r.stdout}${r.stderr}`);
    const [env, sinkSend] = [readEnv(settings), sink.send.bind(sink)];
    [db, ports] = [openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase, buildPorts(env)];
    expect(ports.mail.describe().state, "the service's own mail port is the sink").toBe("sink");
    ports = { ...ports, clock, mail: { ...sink, send: async (m) => (m.to === REFUSED ? Promise.reject(new Error("upstream answered 550: mailbox refused the recipient (test)")) : sinkSend(m)) } };
    ({ app } = await buildApp({ env, ports }));
    for (const [who, email] of Object.entries(PEOPLE)) tokens[who as Who] = (await openSessionFor(db, clock, { email, name: who }))?.token;
  }, 180_000);
  afterAll(async () => void (await app?.close(), await db?.close(), pg?.stop(), filesDir && rmSync(filesDir, { recursive: true, force: true })));
  it("REQ-001 the draft is the contract's example: To, From = the entity's mailbox, Subject, body, the one-page PDF; it sends and records nothing", async () => {
    const { tapToken, tapTokenExpiresAt, attachment, ...text } = await drafted("camille", GN);
    const { tapToken: _t, tapTokenExpiresAt: _e, attachment: exAttachment, ...exText } = EXAMPLE;
    expect(text).toEqual(exText);
    expect([attachment.fileName, attachment.pages, tapTokenExpiresAt], "C17: 15 minutes").toEqual([exAttachment.fileName, exAttachment.pages, "2026-11-17T09:35:00+01:00"]);
    const pdf = await app.inject({ method: "GET", url: attachment.link.url.replace(/^https?:\/\/[^/]+/, "") });
    expect([pdf.statusCode, pdf.rawPayload.subarray(0, 5).toString("latin1"), pdf.rawPayload.includes("GN-0937")]).toEqual([200, "%PDF-", true]);
    expect(await rows("SELECT person_id, movement_id, used_at FROM tap_token WHERE token_sha256 = encode(sha256(convert_to($1, 'UTF8')), 'hex')", [tapToken])).toEqual([{ person_id: "per_camille1", movement_id: GN, used_at: null }]);
    expect([await ledger(), await rows("SELECT 1 FROM tap_token WHERE token_sha256 = $1", [tapToken])], "no mail, no request (2 seeded), the token itself never stored").toEqual([[0, 2], []]);
  });
  it("REQ-002 without the draft's own token nothing is sent: missing, empty, forged, another payment's, another person's, 15 minutes old", async () => {
    const [d, other, marcs, old] = [await drafted("camille", GN), await drafted("camille", SQ), await drafted("marc", GN), await drafted("camille", CA)];
    const codes = [(await send("camille", d, undefined)).code, (await send("camille", d, "")).code, (await send("camille", d, `tap_${"a".repeat(32)}`)).code];
    codes.push((await send("camille", d, other.tapToken)).code, (await send("camille", d, marcs.tapToken)).code);
    nowAt = "2026-11-17T09:35:00+01:00"; // exactly 15 minutes after the CA draft
    codes.push((await send("camille", old, old.tapToken)).code);
    expect(codes, "missing, empty, forged, other payment's, Marc's, expired").toEqual(["400 invalid", "400 invalid", ...Array(4).fill("403 not_allowed")]);
    expect([await ledger(), await asked(GN), await asked(CA), await asked(SQ)], "nothing left or written, no asked date moved").toEqual([[0, 2], "2026-10-17", "2026-11-12", null]);
    expect(await rows("SELECT 1 FROM tap_token WHERE used_at IS NOT NULL"), "no token used up").toEqual([]);
  });
  it("REQ-003 the tapped send: one message from the entity's mailbox with the PDF, one request row, the asked date; the token works once", async () => {
    nowAt = "2026-11-17T09:40:00+01:00";
    const d = await drafted("camille", GN);
    const a = await send("camille", d, d.tapToken);
    expect(a.status, a.text.slice(0, 300)).toBe(201);
    const [{ request, openItem }, [mail, ...more]] = [RequestsApi.SendRequestResponse.parse(a.json), sink.messages()];
    expect([more, { from: mail?.from, to: mail?.to, subject: mail?.subject, body: mail?.body }]).toEqual([[], { from: "aurore@centres-example.test", to: d.to, subject: d.subject, body: d.body }]);
    expect(mail?.attachments.map((x) => [x.fileName, x.contentType, Buffer.from(x.bytes).subarray(0, 5).toString("latin1")])).toEqual([["expected-document.pdf", "application/pdf", "%PDF-"]]);
    expect(Buffer.from(await ports.files.get(request.attachmentFileKey)).equals(Buffer.from(mail!.attachments[0]!.bytes)), "the stored PDF is the one mailed").toBe(true);
    const row = { open_item_id: "oi_gn20261017", supplier_email: "invoices@garagenordique.test", from_mailbox: "aurore@centres-example.test", sent_by: "per_camille1", now: true };
    expect(await rows("SELECT open_item_id, supplier_email, from_mailbox, sent_by, sent_at = $2::timestamptz AS now FROM request WHERE id = $1", [request.id, nowAt])).toEqual([row]);
    expect([await asked(GN), openItem.askedDate, openItem.state, openItem.remindersSent], "asked today; the chase is not reset").toEqual(["2026-11-17", "2026-11-17", "late", 3]);
    expect(await rows("SELECT person_id FROM event_log WHERE action = 'sendRequest' AND record_id = $1", [request.id])).toEqual([{ person_id: "per_camille1" }]);
    expect([(await send("camille", d, d.tapToken)).code, sink.messages().length], "the same token again").toEqual(["403 not_allowed", 1]);
  });
  it("REQ-004 two taps at the same moment with one token send one email", async () => {
    const both = await drafted("camille", SQ).then((d) => Promise.all([send("camille", d, d.tapToken), send("camille", d, d.tapToken)]));
    expect([both.map((a) => a.code).sort(), await ledger()]).toEqual([["201 undefined", "403 not_allowed"], [2, 4]]);
  });
  it("REQ-005 scope and rights: another centre's or company's payment reads as missing; the accountant may neither draft nor send", async () => {
    const [missing, lumen] = [await draft("camille", "mv_zz0000missing"), await draft("camille", "mv_lu20261103")];
    expect(`${lumen.code} ${lumen.text}`, "a Lumen payment reads as a missing one").toBe(`${missing.code} ${missing.text}`);
    expect([lumen.code, (await draft("lotte", GN)).code, (await draft("accountant", GN)).code]).toEqual(["404 not_found", "404 not_found", "403 not_allowed"]);
    const d = await drafted("camille", GN);
    expect([(await send("accountant", d, d.tapToken)).code, (await send("lotte", d, d.tapToken)).code, await ledger()]).toEqual(["403 not_allowed", "404 not_found", [2, 4]]);
  });
  it("REQ-006 nothing to ask: a payment with its document, one with no open item, no supplier address, no mailbox", async () => {
    const done = await rows("SELECT m.id FROM movement m WHERE m.entity_id = 'ent_aurore01' AND NOT EXISTS (SELECT 1 FROM open_item o WHERE o.movement_id = m.id) ORDER BY m.id LIMIT 1");
    expect([(await draft("camille", "mv_bl20261104")).code, (await draft("camille", String(done[0]?.id))).code], "closed by a match; no open item").toEqual(["409 conflict", "409 conflict"]);
    await rows(`UPDATE supplier SET email = NULL WHERE id = 'sup_hendrick1'; INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, counterparty, bank_id)
      VALUES ('mv_reqsolo001', 'ent_solo00001', 'BE00 0000 0000 0001', '2026-11-10', 'out', 1000, 'TEST Bois', 'req-solo-1');
      INSERT INTO open_item (id, entity_id, movement_id, state, opened_on) VALUES ('oi_reqsolo001', 'ent_solo00001', 'mv_reqsolo001', 'waiting', '2026-11-10')`);
    expect([(await draft("camille", HP)).code, (await draft("ines", "mv_reqsolo001")).code, await ledger()], "no supplier address; a company with no mailbox").toEqual(["400 invalid", "400 invalid", [2, 4]]);
    await rows("UPDATE supplier SET email = 'facturen@hendrickx-print.example' WHERE id = 'sup_hendrick1'");
  });
  it("REQ-007 a mailbox failure leaves no request and no asked date, frees the token; the next tap sends the person's own edits once", async () => {
    nowAt = "2026-11-17T10:00:00+01:00";
    const d = await drafted("camille", CA);
    const failed = await send("camille", d, d.tapToken, { to: REFUSED });
    expect([failed.code, failed.text.includes("mailbox refused the recipient (test)"), await ledger(), await asked(CA)], "the real error; nothing kept").toEqual(["502 upstream_down", true, [2, 4], "2026-11-12"]);
    const edits = { to: "compta@cabinet-alpha.example", subject: "Facture manquante", body: "Bonjour, pourriez-vous nous envoyer la facture ? Camille" };
    expect((await send("camille", d, d.tapToken, edits)).code).toBe("201 undefined");
    expect(sink.messages().at(-1), "the person's own edits leave as written").toMatchObject(edits);
    expect([await ledger(), await asked(CA)]).toEqual([[3, 5], "2026-11-17"]);
  });
});
