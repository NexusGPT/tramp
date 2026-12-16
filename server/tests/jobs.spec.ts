/**
 * Lane jobs: the scheduled runs on a throwaway Postgres loaded with the demo seed (`npm run seed`), driven through
 * the jobs' own entry points with the fake bank, the mail sink, the fake push and a fixture reader. No live bank,
 * mailbox, reader, sender or push service is reached: every port is a fake or a sink.
 *
 * Done when (docs/lanes/jobs.brief.md): one bank read creates movements, runs matching, opens pending items and
 * sends one fake push per new pending item (case 2); a movement with the bill's reference and amount marks the bill
 * paid, a second one lands in paid twice (case 3); the chase hands an item to the finance lead on day 14 (case 4);
 * the mail sink holds 0 supplier mail across every run (every case). Standing rule: a run on the seed changes
 * nothing the seed already settled (case 1).
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { QueryResultRow } from "pg";
import type { ReadValues } from "@tramp/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createFakeBank } from "../src/adapters/bank/index.js";
import { createMailSink } from "../src/adapters/mail/index.js";
import { openDatabase } from "../src/core/index.js";
import type { CoreDatabase } from "../src/core/index.js";
import { chaseRun, dailyRun, mailDocumentId, mailSearch, startJobs } from "../src/jobs/index.js";
import type { JobContext, JobLog, RunTime } from "../src/jobs/index.js";
import { buildPorts } from "../src/ports/build.js";
import { brusselsDate, brusselsDateTime, makeClock } from "../src/ports/clock.js";
import { readEnv } from "../src/ports/env.js";
import type { BankMovement, Ports, PushNotice, ReaderPort, ServerEnv } from "../src/ports/index.js";
import { ApiFailure } from "../src/ports/index.js";
import { runMatching } from "../src/usecases/run-matching.js";
import { postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "./fixtures/contract/local-postgres.js";

const SERVER = fileURLToPath(new URL("../", import.meta.url));
const AURORE = "ent_aurore01";
const AURORE_IBAN = "BE12 3456 7890 2204";
const AURORE_MAILBOX = "aurore@centres-example.test";
const TOKEN = { camille: "ca".repeat(32), marc: "fa".repeat(32), sofia: "b0".repeat(32) };
const T = (day: string): RunTime => ({ today: day, now: `${day}T07:00:00+01:00` });
const realSetTimeout = globalThis.setTimeout;
const realSleep = (ms: number) => new Promise<void>((r) => realSetTimeout(r, ms));

const SNAPSHOT = ["movement", "document", "pair", "open_item", "duplicate", "bill", "payment_order", "request"]
  .map((t) => `SELECT '${t}' AS t, count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM ${t} x`)
  .join(" UNION ALL ");

let pg: LocalPostgres;
let filesDir: string;
const opened: CoreDatabase[] = [];

async function rows<T extends QueryResultRow>(db: CoreDatabase, sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.pool.query<T>(sql, params)).rows;
}

function seeded(name: string): { env: ServerEnv; db: CoreDatabase } {
  pg.createDatabase(name);
  // Every migration, in order: the areas' jobs read their own tables (0003, 0004), and the scheduler runs them all.
  for (const m of ["0001_stores", "0002_service_records", "0003_v2_records", "0004_v1_extensions"]) pg.psqlFile(name, join(SERVER, `migrations/${m}.sql`));
  const vars = { TRAMP_DATABASE_URL: pg.url(name), TRAMP_DATABASE_SSL: "off", TRAMP_TODAY: "2026-11-17", TRAMP_FILES_DIR: join(filesDir, name), TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no" } as const;
  const r = spawnSync("npm", ["run", "-s", "seed"], { cwd: SERVER, env: { ...process.env, ...vars }, encoding: "utf8", timeout: 180_000 });
  if (r.status !== 0) throw new Error(`npm run seed on ${name} failed (exit ${r.status}): ${r.stdout}${r.stderr}`);
  const env = readEnv(vars);
  const db = openDatabase(env, (m, e) => console.error(m, e));
  if (db === null) throw new Error("no database");
  opened.push(db);
  return { env, db };
}

/** Every event a job logged, kept for the assertions; warnings and errors also printed. */
function recorder(): { log: JobLog; events: Array<{ level: string; event: string; fields: Record<string, unknown> }> } {
  const events: Array<{ level: string; event: string; fields: Record<string, unknown> }> = [];
  return {
    events,
    log: (level, event, fields) => {
      events.push({ level, event, fields });
      if (level !== "info") console.log(JSON.stringify({ level, event, ...fields }));
    },
  };
}

const bm = (bankId: string, date: string, direction: "out" | "in", cents: number, counterparty: string, counterpartyIban: string | null, reference: string | null): BankMovement => ({
  bankId, bankAccountIban: AURORE_IBAN, date, time: "09:00", direction, amount: { cents, currency: "EUR" }, counterparty, counterpartyIban, reference,
});

const FIXTURES: Record<string, ReadValues> = {
  saule: {
    supplier: "TEST Vitrerie Saule", invoiceNumber: "VS-2026-77", total: { cents: 12347, currency: "EUR" }, vat: null, date: "2026-11-14", dueOn: null,
    reference: null, iban: "BE00 0000 0009 0002", confidence: { supplier: 0.99, total: 0.99, date: 0.99, reference: 0 },
  },
};
const fixtureBytes = (key: string) => new TextEncoder().encode(`tramp-jobs-fixture:${key}`);
const fixtureReader: ReaderPort = {
  describe: () => ({ state: "fake", note: "jobs test reader: fixture read values" }),
  read: async ({ bytes }) => {
    const text = new TextDecoder().decode(bytes);
    const values = FIXTURES[text.replace("tramp-jobs-fixture:", "")];
    if (values === undefined) throw new Error(`jobs test reader: no fixture for ${JSON.stringify(text.slice(0, 40))}`);
    return values;
  },
};

describe.skipIf(!postgresAvailable())("jobs on a throwaway Postgres with the demo seed", () => {
  let seed: { env: ServerEnv; db: CoreDatabase };
  let flow: { env: ServerEnv; db: CoreDatabase };
  let ports: Ports;
  const bank = createFakeBank({ feed: [] });
  const sink = createMailSink(makeClock({ TRAMP_TODAY: "2026-11-17" }));
  const rec = recorder();
  let job: JobContext;
  const notices = async (movementId: string): Promise<PushNotice[]> =>
    (await ports.push.sent()).filter((n) => n.target.kind === "movement" && n.target.movementId === movementId);
  const mv = async (bankId: string) => (await rows<{ id: string }>(flow.db, `SELECT id FROM movement WHERE bank_id = $1`, [bankId]))[0]?.id ?? "";

  beforeAll(async () => {
    pg = await startLocalPostgres();
    filesDir = mkdtempSync(join(tmpdir(), "tramp-jobs-files-"));
    seed = seeded("seedrun");
    flow = seeded("flow");
    ports = { ...buildPorts(flow.env), bank, mail: sink, reader: fixtureReader };
    job = { db: flow.db, ports, log: rec.log };
    // phones of Camille (member, Aurore), Sofia (member, Lumen) and Marc (finance lead)
    for (const [email, token] of [["camille@centres-example.test", TOKEN.camille], ["sofia@centres-example.test", TOKEN.sofia], ["marc@centres-example.test", TOKEN.marc]] as const) {
      await flow.db.pool.query(
        `INSERT INTO device_registration (person_id, device_id, push_token, platform, environment, registered_at, updated_at)
         SELECT id, 'phone-1', $2, 'ios', 'production', now(), now() FROM person WHERE lower(email) = $1`,
        [email, token],
      );
    }
    expect(Number((await rows<{ n: string }>(flow.db, `SELECT count(*) AS n FROM device_registration`))[0]?.n), "three phones registered").toBe(3);
  }, 300_000);

  afterAll(async () => {
    for (const db of opened) await db.close();
    pg?.stop();
    if (filesDir) rmSync(filesDir, { recursive: true, force: true });
  });

  it("JOB-001 a daily run and a mail search on the demo seed (17 Nov) change no record the seed settled, and the runs are logged", async () => {
    const before = await rows(seed.db, SNAPSHOT);
    const seedPorts = buildPorts(seed.env); // the fake bank's own book: 4 seed payments + 4 dated after 17 Nov
    const seedJob = { db: seed.db, ports: seedPorts, log: rec.log };
    const out = await dailyRun(seedJob, T("2026-11-17"));
    const mail = await mailSearch(seedJob, T("2026-11-17"));
    expect(out).toEqual({ movementsAdded: 0, billsPaid: [], itemsOpened: 0, noticesSent: 0, reminded: 0, handedOver: 0 });
    expect(mail.added).toBe(0);
    expect(await rows(seed.db, SNAPSHOT), "every settled record is unchanged").toEqual(before);
    expect((await seedPorts.push.sent()).length, "no notice").toBe(0);
    expect((await seedPorts.mail.sent()).length, "no supplier mail").toBe(0);
    const actions = await rows<{ action: string; n: number }>(seed.db, `SELECT action, count(*)::int AS n FROM event_log GROUP BY action ORDER BY action`);
    expect(actions, "one row per bank link (3), per mailbox (2), per entity (5)").toEqual([
      { action: "job.bankRead", n: 3 },
      { action: "job.mailSearch", n: 2 },
      { action: "job.matching", n: 5 },
    ]);
  });

  it("JOB-002 one bank read adds the new movements, runs matching, opens one item per payment with no document and sends one push for each; a rerun adds and sends nothing", async () => {
    bank.add([
      bm("JOB-A", "2026-11-16", "out", 45013, "TEST Menuiserie Orme", "BE00 0000 0009 0001", "TEST-ORME-77"),
      bm("JOB-B", "2026-11-16", "out", 12347, "TEST Vitrerie Saule", "BE00 0000 0009 0002", null),
      { ...bm("JOB-C", "2026-11-16", "out", 991, "TEST Frais bancaires", null, null), bankTransactionCode: "PMNT-MDOP-CHRG" },
      bm("JOB-D", "2026-11-16", "in", 50017, "TEST Client Chene", "BE00 0000 0009 0004", "Paiement facture"),
      bm("JOB-E", "2026-11-19", "out", 7777, "TEST Futur", "BE00 0000 0009 0005", null),
    ]);
    const out = await dailyRun(job, T("2026-11-17"));
    expect(out.movementsAdded, "4 booked; the one dated after today waits").toBe(4);
    expect(await mv("JOB-E"), "no movement dated after today").toBe("");
    const items = await rows<{ bank_id: string; state: string; opened_on: string; closed_by: string | null; reason_code: string | null }>(
      flow.db,
      `SELECT m.bank_id, o.state, to_char(o.opened_on, 'YYYY-MM-DD') AS opened_on, o.closed_by, o.reason_code
         FROM movement m JOIN open_item o ON o.movement_id = m.id WHERE m.bank_id LIKE 'JOB-%' ORDER BY m.bank_id`,
    );
    expect(items).toEqual([
      { bank_id: "JOB-A", state: "waiting", opened_on: "2026-11-17", closed_by: null, reason_code: null },
      { bank_id: "JOB-B", state: "waiting", opened_on: "2026-11-17", closed_by: null, reason_code: null },
      { bank_id: "JOB-C", state: "closed", opened_on: "2026-11-17", closed_by: "reason", reason_code: "bank_fee" },
    ]);
    const a = await mv("JOB-A");
    const b = await mv("JOB-B");
    expect(out.itemsOpened).toBe(2);
    expect(out.noticesSent).toBe(2);
    const sent = await ports.push.sent();
    expect(sent.map((n) => (n.target.kind === "movement" ? n.target.movementId : n.target.billId)).sort(), "one push per new item").toEqual([a, b].sort());
    expect(sent.every((n) => JSON.stringify(n.deviceTokens) === JSON.stringify([TOKEN.camille])), "to Aurore's member only").toBe(true);
    expect(sent.find((n) => n.target.kind === "movement" && n.target.movementId === a)?.body).toBe("TEST Menuiserie Orme · €450.13 · paid 16 Nov 2026 · document missing");
    expect(await notices(await mv("JOB-D")), "money in: no item, no push").toEqual([]);

    const again = await dailyRun(job, T("2026-11-17"));
    expect([again.movementsAdded, again.itemsOpened, again.noticesSent]).toEqual([0, 0, 0]);
    expect((await ports.push.sent()).length, "the rerun sends nothing").toBe(2);
    expect((await sink.sent()).length, "no supplier mail").toBe(0);
  });

  it("JOB-003 a movement with the bill's reference and amount marks the bill paid; a second movement for that bill lands in paid twice; a cent or a reference off pays nothing", async () => {
    const [bill] = await rows<{ iban: string; reference: string }>(flow.db, `SELECT iban, reference FROM bill WHERE id = 'bill_bl8802000' AND stage = 'to_pay'`);
    expect(bill, "the seed's Brasserie Lumen bill waits to be paid").toBeDefined();
    await flow.db.pool.query(
      `INSERT INTO payment_order (id, bill_id, from_iban, to_iban, reference, amount_cents, state, bank_link, created_by, created_at)
       SELECT 'po_jobtest0001', 'bill_bl8802000', $1, $2, $3, 249326, 'handed_to_bank_app', 'https://bank.example/approve/po_jobtest0001', id, now()
         FROM person WHERE lower(email) = 'camille@centres-example.test'`,
      [AURORE_IBAN, bill!.iban, bill!.reference],
    );
    const brasserie = "Brasserie Lumen & Fils Distribution SRL";
    bank.add([
      bm("JOB-P1", "2026-11-17", "out", 249326, brasserie, bill!.iban, bill!.reference),
      bm("JOB-N1", "2026-11-17", "out", 109217, "Elec Benelux Energie NV", "BE62 5100 0754 7060", "+++090/1122/33417+++"),
      bm("JOB-N2", "2026-11-17", "out", 109218, "Elec Benelux Energie NV", "BE62 5100 0754 7060", "+++090/1122/33418+++"),
    ]);
    const d1 = await dailyRun(job, T("2026-11-17"));
    expect(d1.billsPaid).toEqual(["bill_bl8802000"]);
    const p1 = await mv("JOB-P1");
    const stage = async (id: string) => (await rows<{ stage: string }>(flow.db, `SELECT stage FROM bill WHERE id = $1`, [id]))[0]?.stage;
    expect(await stage("bill_bl8802000")).toBe("paid");
    expect(await stage("bill_eb5521000"), "1 cent off, or another reference: the Elec Benelux bill stays to pay").toBe("to_pay");
    expect(await rows(flow.db, `SELECT state, movement_id FROM payment_order WHERE bill_id = 'bill_bl8802000'`)).toEqual([{ state: "seen_on_bank", movement_id: p1 }]);
    const pairs = await rows<{ state: string; invoice: string }>(flow.db, `SELECT p.state, d.read->>'invoiceNumber' AS invoice FROM pair p JOIN document d ON d.id = p.document_id WHERE p.movement_id = $1`, [p1]);
    expect(pairs, "the payment is paired with the bill").toEqual([{ state: "sure", invoice: "BL-8802" }]);
    expect(await rows(flow.db, `SELECT 1 FROM open_item WHERE movement_id = $1`, [p1]), "no To do item for a paid bill").toEqual([]);
    expect(await notices(p1)).toEqual([]);

    bank.add([bm("JOB-P2", "2026-11-18", "out", 249326, brasserie, bill!.iban, bill!.reference)]);
    const d2 = await dailyRun(job, T("2026-11-18"));
    const p2 = await mv("JOB-P2");
    expect(d2.billsPaid).toEqual([]);
    const dup = await rows<{ first_movement_id: string; verdict: string | null; shared_fields: string[] }>(
      flow.db, `SELECT first_movement_id, verdict, shared_fields FROM duplicate WHERE second_movement_id = $1`, [p2]);
    expect(dup).toEqual([{ first_movement_id: p1, verdict: null, shared_fields: ["supplier", "amount", "reference", "iban"] }]);
    expect(await rows(flow.db, `SELECT 1 FROM open_item WHERE movement_id = $1`, [p2]), "paid twice is its own To do row").toEqual([]);
    expect(await rows(flow.db, `SELECT count(*)::int AS n FROM payment_order WHERE bill_id = 'bill_bl8802000'`)).toEqual([{ n: 1 }]);
    expect((await sink.sent()).length).toBe(0);
  });

  it("JOB-004 the chase reminds on days 5 and 10 and hands the item to the finance lead on day 14, once", async () => {
    const a = await mv("JOB-A");
    const item = async () => (await rows<{ state: string; reminders_sent: number; handed_over_on: string | null }>(
      flow.db, `SELECT state, reminders_sent, to_char(handed_over_on, 'YYYY-MM-DD') AS handed_over_on FROM open_item WHERE movement_id = $1`, [a]))[0];
    const seen: Record<string, string> = {};
    for (let d = 18; d <= 31; d += 1) {
      const day = d <= 30 ? `2026-11-${String(d).padStart(2, "0")}` : "2026-12-01";
      await chaseRun(job, T(day));
      const i = await item();
      seen[day] = `${i?.state}/${i?.reminders_sent}/${i?.handed_over_on ?? "-"}`;
    }
    expect(seen["2026-11-21"]).toBe("waiting/0/-");
    expect(seen["2026-11-22"], "day 5: first reminder").toBe("late/1/-");
    expect(seen["2026-11-27"], "day 10: second reminder").toBe("late/2/-");
    expect(seen["2026-11-30"], "day 13: still with the centre").toBe("late/2/-");
    expect(seen["2026-12-01"], "day 14: handed over").toBe("handed_over/2/2026-12-01");
    await chaseRun(job, T("2026-12-01"));
    const pushes = await notices(a);
    expect(pushes.map((n) => [n.title, n.deviceTokens.join(",")])).toEqual([
      ["Document missing", TOKEN.camille], // the new item, at the bank read of 17 Nov
      ["Document missing", TOKEN.camille],
      ["Document missing", TOKEN.camille],
      ["Passed to you", TOKEN.marc],
    ]);
    expect(pushes[3]?.body).toBe("TEST Menuiserie Orme · €450.13 · paid 16 Nov 2026 · no document after 14 days");
    expect(await rows(flow.db, `SELECT e.detail->>'step' AS step FROM event_log e JOIN open_item o ON o.id = e.record_id WHERE e.action = 'job.chase' AND o.movement_id = $1 ORDER BY e.at`, [a]))
      .toEqual([{ step: "remind" }, { step: "remind" }, { step: "hand_over" }]);
    expect((await sink.sent()).length, "reminders are pushes, never supplier mail").toBe(0);
  });

  it("JOB-005 the mail search stores a supplier's attached invoice once, pairs it and closes the payment's item; a lookalike domain is not read", async () => {
    await flow.db.pool.query(
      `INSERT INTO supplier (id, organisation_id, name, email, email_domains, known_ibans)
       SELECT 'sup_testsaule1', organisation_id, 'TEST Vitrerie Saule', 'factures@test-saule.example', '{test-saule.example}', '{}' FROM entity WHERE id = $1`,
      [AURORE],
    );
    const pdf = { fileName: "VS-2026-77.pdf", contentType: "application/pdf", bytes: fixtureBytes("saule") };
    sink.deliver(AURORE_MAILBOX, { messageId: "msg-saule-1", from: "factures@test-saule.example", subject: "Facture VS-2026-77", receivedAt: "2026-11-30T10:00:00+01:00", attachments: [pdf] });
    sink.deliver(AURORE_MAILBOX, { messageId: "msg-look-1", from: "x@nottest-saule.example", subject: "Facture", receivedAt: "2026-11-30T10:05:00+01:00", attachments: [{ ...pdf, bytes: fixtureBytes("lookalike") }] });
    const b = await mv("JOB-B");
    const first = await mailSearch(job, T("2026-12-01"));
    expect(first.added).toBe(1);
    const docId = mailDocumentId(AURORE, "msg-saule-1", "VS-2026-77.pdf");
    const [doc] = await rows<{ source: string; file_key: string; total: string }>(flow.db, `SELECT source, file_key, read->'total'->>'cents' AS total FROM document WHERE id = $1`, [docId]);
    expect(doc).toEqual({ source: "mailbox", file_key: `${AURORE}/${docId}/VS-2026-77.pdf`, total: "12347" });
    expect(new TextDecoder().decode(await ports.files.get(doc!.file_key)), "the file is in storage").toBe("tramp-jobs-fixture:saule");
    expect(await rows(flow.db, `SELECT state FROM pair WHERE movement_id = $1 AND document_id = $2`, [b, docId])).toEqual([{ state: "sure" }]);
    expect(await rows(flow.db, `SELECT state, closed_by FROM open_item WHERE movement_id = $1`, [b]), "the handed-over item closes by the match").toEqual([{ state: "closed", closed_by: "match" }]);
    expect(rec.events.some((e) => e.event === "job.mailSearch.read_failed"), "the lookalike's file was never read").toBe(false);

    const second = await mailSearch(job, T("2026-12-01"));
    expect(second.added, "a second search stores nothing twice").toBe(0);
    expect(await rows(flow.db, `SELECT count(*)::int AS n FROM document WHERE id = $1`, [docId])).toEqual([{ n: 1 }]);
    expect((await sink.sent()).length, "the search only reads").toBe(0);
  });

  it("JOB-006 a person's decision wins: a rejected pair is never proposed again and a confirmed pair is left as it is", async () => {
    await flow.db.pool.query(
      `UPDATE pair SET state = 'rejected', confirmed_by = (SELECT id FROM person WHERE lower(email) = 'camille@centres-example.test'), confirmed_at = now() WHERE id = 'pair_hp20261102'`,
    );
    const confirmedBefore = await rows(flow.db, `SELECT * FROM pair WHERE id = 'pair_bl20261104'`);
    const out = await runMatching(job, { entityId: AURORE, time: T("2026-12-01") });
    expect(out.pairsAdded, "nothing proposed again").toBe(0);
    expect(await rows(flow.db, `SELECT id, state FROM pair WHERE movement_id = 'mv_hp20261102'`)).toEqual([{ id: "pair_hp20261102", state: "rejected" }]);
    expect(await rows(flow.db, `SELECT state <> 'closed' AS open FROM open_item WHERE movement_id = 'mv_hp20261102'`), "the payment still waits for a document").toEqual([{ open: true }]);
    expect(await rows(flow.db, `SELECT * FROM pair WHERE id = 'pair_bl20261104'`)).toEqual(confirmedBefore);
  });

  it("JOB-007 a bank that fails does not stop the run: its real error lands in the log and the event log, and matching still runs", async () => {
    const failing = { ...bank, listMovements: async () => { throw new ApiFailure("upstream_down", "MyBanx answered 503: maintenance window"); } };
    const out = await dailyRun({ ...job, ports: { ...ports, bank: failing } }, T("2026-12-02"));
    expect(out.movementsAdded).toBe(0);
    const runs = await rows<{ action: string; failed: string | null }>(
      flow.db, `SELECT action, detail->>'failed' AS failed FROM event_log WHERE at = $1::timestamptz AND action IN ('job.bankRead', 'job.matching') ORDER BY action, record_id`, [T("2026-12-02").now]);
    expect(runs.filter((r) => r.action === "job.bankRead").map((r) => r.failed)).toEqual(Array(3).fill("ApiFailure: MyBanx answered 503: maintenance window"));
    expect(runs.filter((r) => r.action === "job.matching" && r.failed === null).length, "matching ran for all 5 entities").toBe(5);
    expect(rec.events.some((e) => e.level === "error" && e.event === "job.bankRead.failed" && String(e.fields.error).includes("maintenance window"))).toBe(true);
  });

  it("JOB-010 a removed person's phone gets no notice: neither the new item nor the hand-over reaches it", async () => {
    // A removed person's phone rows stay in device_registration (api-devices): the runs must filter on person.status.
    const removed = { member: "de".repeat(32), lead: "ad".repeat(32) };
    await flow.db.pool.query(
      `WITH org AS (SELECT organisation_id AS id FROM entity WHERE id = $1)
       INSERT INTO person (id, organisation_id, name, email, status, role, whole_organisation, created_at)
       SELECT 'per_jobremovedm1', id, 'TEST Removed Member', 'removed-member@tramp-jobs.example', 'removed', 'member', false, now() FROM org
       UNION ALL SELECT 'per_jobremovedl1', id, 'TEST Removed Lead', 'removed-lead@tramp-jobs.example', 'removed', 'finance_lead', true, now() FROM org`,
      [AURORE],
    );
    await flow.db.pool.query(`INSERT INTO person_entity (person_id, entity_id, organisation_id) SELECT 'per_jobremovedm1', id, organisation_id FROM entity WHERE id = $1`, [AURORE]);
    for (const [person, token] of [["per_jobremovedm1", removed.member], ["per_jobremovedl1", removed.lead]] as const) {
      await flow.db.pool.query(
        `INSERT INTO device_registration (person_id, device_id, push_token, platform, environment, registered_at, updated_at) VALUES ($1, 'phone-1', $2, 'ios', 'production', now(), now())`,
        [person, token],
      );
    }
    bank.add([bm("JOB-R1", "2026-12-03", "out", 33119, "TEST Serrurerie Tilleul", "BE00 0000 0009 0010", null)]);
    const out = await dailyRun(job, T("2026-12-03"));
    expect(out.movementsAdded, "JOB-R1, and JOB-E now that its day (19 Nov) has passed").toBe(2);
    const r1 = await mv("JOB-R1");
    for (let d = 4; d <= 17; d += 1) await chaseRun(job, T(`2026-12-${String(d).padStart(2, "0")}`));
    expect(await rows(flow.db, `SELECT state, to_char(handed_over_on, 'YYYY-MM-DD') AS on FROM open_item WHERE movement_id = $1`, [r1])).toEqual([{ state: "handed_over", on: "2026-12-17" }]);
    const pushes = await notices(r1);
    expect(pushes.map((n) => [n.title, n.deviceTokens.join(",")]), "new item and 2 reminders to Camille, the hand-over to Marc").toEqual([
      ["Document missing", TOKEN.camille],
      ["Document missing", TOKEN.camille],
      ["Document missing", TOKEN.camille],
      ["Passed to you", TOKEN.marc],
    ]);
    const everyToken = (await ports.push.sent()).flatMap((n) => n.deviceTokens);
    expect(everyToken.filter((t) => t === removed.member || t === removed.lead), "no notice of any run reached a removed person").toEqual([]);
  });

  it("JOB-008 with no database the service still boots: startJobs logs that the runs are off and returns a stop function", () => {
    const r = recorder();
    const env = readEnv({});
    const stop = startJobs({ env, ports: buildPorts(env), log: r.log });
    expect(r.events.map((e) => e.event)).toEqual(["jobs.off"]);
    expect(() => stop()).not.toThrow();
  });

  it("JOB-009 a simulated month of the scheduler on the seed: one daily run per day, the mailbox search, the Elec Benelux bill paid by its movement, the hand-over of Garage Nordique, and 0 supplier emails", async () => {
    const r = recorder();
    const DAY = 24 * 60 * 60 * 1000;
    // Only the clock is faked: the scheduler checks the SERVICE clock on a real timer, so moving the clock a day is enough.
    const start = new Date("2026-11-17T09:00:00+01:00").getTime();
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    const monthPorts: Ports = { ...buildPorts(seed.env), clock: { today: () => brusselsDate(new Date()), now: () => brusselsDateTime(new Date()) } };
    const requests = await rows(seed.db, `SELECT count(*)::int AS n FROM request`);
    const dailies = () => r.events.filter((e) => e.event === "jobs.daily.done").map((e) => String(e.fields.today));
    const searches = () => r.events.filter((e) => e.event === "jobs.mail.done").length;
    // database I/O runs on the real clock: wait (real time) until the runs of the day are done before the next day
    const waitFor = async (n: number) => {
      for (let i = 0; i < 400 && (dailies().length < n || searches() < n); i += 1) await realSleep(50);
    };
    const stop = startJobs({ env: seed.env, ports: monthPorts, log: r.log, checkEveryMs: 25 });
    try {
      await waitFor(1);
      for (let day = 1; day <= 31; day += 1) {
        vi.setSystemTime(start + day * DAY);
        await waitFor(day + 1);
      }
    } finally {
      stop();
      vi.useRealTimers();
    }
    const days = dailies();
    expect(days.length, "one daily run per day").toBe(32);
    expect(days[0]).toBe("2026-11-17");
    expect(days[31]).toBe("2026-12-18");
    expect(new Set(days).size, "never twice the same day").toBe(32);
    expect(r.events.filter((e) => e.level === "error"), "no run failed").toEqual([]);
    const counts = Object.fromEntries((await rows<{ action: string; n: number }>(seed.db, `SELECT action, count(*)::int AS n FROM event_log WHERE at >= '2026-11-17T09:00:00+01:00' GROUP BY action`)).map((x) => [x.action, x.n]));
    expect(counts["job.matching"], "5 entities x 32 days").toBe(5 * 32);
    expect(counts["job.bankRead"], "3 bank links x 32 days").toBe(3 * 32);
    expect(counts["job.mailSearch"] ?? 0, "the mailbox search ran at least once a day on each of the 2 mailboxes").toBeGreaterThanOrEqual(2 * 32);
    expect(counts["job.chase"] ?? 0).toBeGreaterThan(0);
    expect(await rows(seed.db, `SELECT stage FROM bill WHERE id = 'bill_eb5521000'`), "paid by FAKE-0008 on 26 Nov").toEqual([{ stage: "paid" }]);
    expect(await rows(seed.db, `SELECT state, to_char(handed_over_on, 'YYYY-MM-DD') AS on FROM open_item WHERE id = 'oi_gn20261017'`)).toEqual([{ state: "handed_over", on: "2026-11-20" }]);
    expect((await monthPorts.mail.sent()).length, "0 supplier emails in the month").toBe(0);
    expect(await rows(seed.db, `SELECT count(*)::int AS n FROM request`), "no supplier request written").toEqual(requests);
  }, 180_000);
});
