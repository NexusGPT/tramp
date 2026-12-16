/**
 * api-payments (docs/lanes/api-payments.brief.md "Done when"): Pay on a bill missing an approval is refused with no
 * payment-order row; two Pays at once give one payment order and one bank call; a refused bank call returns the
 * details to copy. Plus the bank-return page GET /payments/done (contract 0.2.1).
 *
 * The REAL service (buildApp, real route files, real server-core) on a throwaway Postgres this file starts and stops,
 * migrated with 0001 + 0002 and loaded with the real demo seed (`npm run seed`). The bank is the fake adapter of
 * buildPorts, wrapped only to COUNT createPayment calls, slow them, or fail one. Sessions come from server-core's
 * openSessionFor. Approval states other lanes write (approve-bill) are set here with SQL, so this file proves the
 * payment rules alone; HR-05 and HR-07 prove them again through approve-bill once api-bills and api-auth are merged.
 */
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PaymentsApi } from "@tramp/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { isFakeBank } from "../src/adapters/bank/index.js";
import { buildApp } from "../src/app.js";
import { NOT_FOUND_MESSAGE, openDatabase, openSessionFor } from "../src/core/index.js";
import type { CoreDatabase } from "../src/core/index.js";
import { buildPorts } from "../src/ports/build.js";
import { makeClock } from "../src/ports/clock.js";
import { readEnv } from "../src/ports/env.js";
import type { BankPort, Ports, ServerEnv } from "../src/ports/index.js";
import { postgresAvailable, startLocalPostgres } from "./fixtures/contract/local-postgres.js";
import type { LocalPostgres } from "./fixtures/contract/local-postgres.js";

const SERVER = fileURLToPath(new URL("../", import.meta.url));
const DELVAUX = "bill_dt2026118"; // to_approve, €1,633.46: two steps
const ELEC = "bill_eb5521000"; // to_pay, both approvals given
const BRASSERIE = "bill_bl8802000"; // to_pay, both approvals given
const CAMILLE = "per_camille1";

let pg: LocalPostgres;
let env: ServerEnv;
let db: CoreDatabase;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const bank = { calls: [] as Array<{ idempotencyKey: string; toIban: string; cents: number }>, delayMs: 0, failNext: 0 };

function countingBank(inner: BankPort): BankPort {
  return {
    describe: () => inner.describe(),
    listMovements: (i) => inner.listMovements(i),
    balance: (i) => inner.balance(i),
    createPayment: async (input) => {
      bank.calls.push({ idempotencyKey: input.idempotencyKey, toIban: input.toIban, cents: input.amount.cents });
      if (bank.delayMs > 0) await new Promise((r) => setTimeout(r, bank.delayMs));
      if (bank.failNext > 0) {
        bank.failNext -= 1;
        throw new Error("test bank: connection reset by peer");
      }
      return inner.createPayment(input);
    },
  };
}

async function call(method: string, url: string, who?: string, body?: unknown) {
  const res = await app.inject({ method: method as "GET", url, headers: who ? { authorization: `Bearer ${tokens[who]}` } : {}, ...(body === undefined ? {} : { payload: body as object }) });
  let json: unknown = null;
  try {
    json = JSON.parse(res.body);
  } catch {
    json = null;
  }
  return { status: res.statusCode, text: res.body, headers: res.headers, json: json as { error?: { code?: string; message?: string } } | null };
}
const pay = (billId: string, who: string) => call("POST", `/v1/bills/${billId}/payment-order`, who, {});
const rows = async (text: string, values: unknown[] = []) => (await db.pool.query(text, values)).rows as Array<Record<string, unknown>>;
const orders = async (billId: string) => (await rows("SELECT * FROM payment_order WHERE bill_id = $1", [billId])).length;

describe.skipIf(!postgresAvailable())("api-payments on the real service and the demo seed", () => {
  let fake: Ports["bank"];
  beforeAll(async () => {
    pg = await startLocalPostgres();
    pg.createDatabase("pay");
    pg.migrate("pay"); // every migration: version 2 areas answer some version 1 calls
    const settings = { TZ: "Europe/Brussels", TRAMP_TODAY: "2026-11-17", TRAMP_DATABASE_URL: pg.url("pay"), TRAMP_DATABASE_SSL: "off", TRAMP_FILES_DIR: join(tmpdir(), `tramp-pay-files-${process.pid}`), TRAMP_MAIL_LIVE: "no", TRAMP_SENDER_LIVE: "no" };
    const seeded = spawnSync("npm", ["run", "-s", "seed"], { cwd: SERVER, env: { ...process.env, ...settings }, encoding: "utf8" });
    expect(seeded.status, `npm run seed: ${seeded.stdout}${seeded.stderr}`).toBe(0);
    env = readEnv(settings);
    db = openDatabase(env, (m, e) => console.error(m, e)) as CoreDatabase;
    for (const [who, email] of [["camille", "camille@centres-example.test"], ["marc", "marc@centres-example.test"], ["sofia", "sofia@centres-example.test"], ["accountant", "accountant@fiduciaire-example.test"], ["ines", "ines@solo-example.test"]] as const) {
      const s = await openSessionFor(db, makeClock(env), { email, name: who });
      if (s === null) throw new Error(`no session for ${email}`);
      tokens[who] = s.token;
    }
    const real = buildPorts(env);
    fake = real.bank;
    ({ app } = await buildApp({ env, ports: { ...real, bank: countingBank(real.bank) } }));
  }, 180_000);
  afterAll(async () => {
    await app?.close();
    await db?.close();
    pg?.stop();
  });
  beforeEach(() => {
    bank.calls.length = 0;
    bank.delayMs = 0;
    bank.failNext = 0;
    if (isFakeBank(fake)) fake.refusePaymentsWith(null);
  });

  it("PAY-001 Pay before every approval is refused not_allowed, with no payment order and no bank call", async () => {
    for (const who of ["camille", "marc"]) expect((await pay(DELVAUX, who)).json?.error?.code, `${who} at step 1 of 2`).toBe("not_allowed");
    await rows("INSERT INTO approval (id, entity_id, bill_id, person_id, step, verdict, at) VALUES ('apr_paytest001', 'ent_aurore01', $1, $2, 1, 'approved', now())", [DELVAUX, CAMILLE]);
    for (const who of ["camille", "marc"]) expect((await pay(DELVAUX, who)).json?.error?.code, `${who} at step 2 of 2`).toBe("not_allowed");
    for (const stage of ["to_check", "rejected"]) {
      await rows("UPDATE bill SET stage = $2 WHERE id = $1", [DELVAUX, stage]);
      const a = await pay(DELVAUX, "marc");
      expect(`${a.status} ${a.json?.error?.code}`, `a bill in ${stage}`).toBe("403 not_allowed");
    }
    await rows("UPDATE bill SET stage = 'to_approve' WHERE id = $1", [DELVAUX]);
    expect((await pay(DELVAUX, "accountant")).status, "the accountant may never pay (RIGHTS)").toBe(403);
    expect(await orders(DELVAUX), "no payment order").toBe(0);
    expect(bank.calls.length, "no bank call").toBe(0);
  });

  it("PAY-002 a bill marked to_pay without a live approval (every approval reset) is still refused", async () => {
    await rows("UPDATE bill SET stage = 'to_pay' WHERE id = $1", [DELVAUX]);
    await rows("UPDATE approval SET reset = true WHERE bill_id = $1", [DELVAUX]);
    expect((await pay(DELVAUX, "marc")).json?.error?.code).toBe("not_allowed");
    expect(await orders(DELVAUX)).toBe(0);
    expect(bank.calls.length).toBe(0);
    await rows("UPDATE bill SET stage = 'to_approve' WHERE id = $1", [DELVAUX]);
  });

  it("PAY-003 three Pay presses at the same moment: one payment order, one bank call, the others conflict", async () => {
    bank.delayMs = 400;
    const answers = await Promise.all([pay(ELEC, "camille"), pay(ELEC, "marc"), pay(ELEC, "camille")]);
    const created = answers.filter((a) => a.status === 201);
    expect(answers.map((a) => a.status).sort().join(","), "one 201, two 409").toBe("201,409,409");
    for (const a of answers.filter((x) => x.status !== 201)) expect(a.json?.error?.code).toBe("conflict");
    const body = PaymentsApi.CreatePaymentOrderResponse.parse(created[0]!.json);
    expect(await orders(ELEC), "exactly one payment order").toBe(1);
    expect(bank.calls.map((c) => c.idempotencyKey), "exactly one bank call, keyed by the order id").toEqual([body.paymentOrder.id]);
    expect(body.paymentOrder).toMatchObject({ billId: ELEC, state: "handed_to_bank_app", fromIban: "BE12 3456 7890 2204", toIban: "BE62 5100 0754 7060", amount: { cents: 109218, currency: "EUR" } });
    expect(body.handOff).toEqual({ kind: "bank_link", url: body.paymentOrder.bankLink });
    const later = await pay(ELEC, "marc");
    expect(`${later.status} ${later.json?.error?.code}`, "a press after the order exists").toBe("409 conflict");
    expect(bank.calls.length, "still one bank call").toBe(1);
    const events = await rows("SELECT person_id, record_id FROM event_log WHERE action = 'createPaymentOrder' AND record_id = $1", [ELEC]);
    expect(events.length, "one event-log row for the one successful Pay").toBe(1);
  });

  it("PAY-004 a refused bank call answers 201 with the details to copy; the order stays live as handed_to_bank_app (CORE-SEAMS-V2: copy details make an order live)", async () => {
    if (!isFakeBank(fake)) throw new Error("the test copy runs the fake bank");
    fake.refusePaymentsWith("test: the bank refused the payment");
    const a = await pay(BRASSERIE, "camille");
    expect(a.status, a.text).toBe(201);
    const body = PaymentsApi.CreatePaymentOrderResponse.parse(a.json);
    const [row] = await rows("SELECT b.iban, b.reference, b.total_cents, s.name FROM bill b JOIN supplier s ON s.id = b.supplier_id WHERE b.id = $1", [BRASSERIE]);
    expect(body.handOff).toEqual({ kind: "copy_details", beneficiary: row!.name, iban: row!.iban, reference: row!.reference, amount: { cents: Number(row!.total_cents), currency: "EUR" } });
    expect(body.paymentOrder).toMatchObject({ state: "handed_to_bank_app", bankLink: null }); // the person pays by hand from the copied details
    expect((await pay(BRASSERIE, "marc")).status, "Pay again after a refusal: the order exists").toBe(409);
    expect(bank.calls.length, "one bank call").toBe(1);
    expect(await orders(BRASSERIE)).toBe(1);
  });

  it("PAY-005 a bank that does not answer: 502 upstream_down, then Pay again retries the SAME order id once", async () => {
    await rows("UPDATE bill SET stage = 'to_pay' WHERE id = $1", [DELVAUX]);
    await rows("UPDATE approval SET reset = false WHERE bill_id = $1", [DELVAUX]);
    bank.failNext = 1;
    const first = await pay(DELVAUX, "camille");
    expect(`${first.status} ${first.json?.error?.code}`).toBe("502 upstream_down");
    const [unfinished] = await rows("SELECT id, state, bank_link FROM payment_order WHERE bill_id = $1", [DELVAUX]);
    expect(unfinished, "the order row was claimed before the bank call").toMatchObject({ state: "draft", bank_link: null }); // a live order before the bank answers (LIVE_ORDER_STATES)
    const again = await pay(DELVAUX, "camille");
    expect(again.status, again.text).toBe(201);
    expect(PaymentsApi.CreatePaymentOrderResponse.parse(again.json).paymentOrder.id).toBe(unfinished!.id);
    expect(bank.calls.map((c) => c.idempotencyKey), "two bank calls, one idempotency key").toEqual([unfinished!.id, unfinished!.id]);
    expect(await orders(DELVAUX)).toBe(1);
  });

  it("PAY-006 out of scope answers the body of a missing record; an entity without a bank account is refused", async () => {
    const lumen = await pay(ELEC, "sofia");
    const missing = await pay("bill_zz000000000000", "sofia");
    expect(lumen.status).toBe(404);
    expect(lumen.text).toBe(missing.text);
    expect(lumen.json?.error?.message).toBe(NOT_FOUND_MESSAGE);
    const [solo] = await rows("SELECT b.id FROM bill b JOIN entity e ON e.id = b.entity_id WHERE e.bank_accounts = '[]'::jsonb LIMIT 1");
    expect(solo, "the seed holds a bill of a company with no bank account (Atelier Martin)").toBeDefined();
    await rows("UPDATE bill SET stage = 'to_pay' WHERE id = $1", [solo!.id]);
    await rows("INSERT INTO approval (id, entity_id, bill_id, person_id, step, verdict, at) SELECT 'apr_paytest002', entity_id, id, 'per_solo0001', 1, 'approved', now() FROM bill WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM approval WHERE bill_id = $1 AND reset = false)", [solo!.id]);
    expect((await pay(String(solo!.id), "ines")).json?.error?.code).toBe("not_allowed");
    expect(await orders(String(solo!.id))).toBe(0);
    expect(bank.calls.length).toBe(0);
  });

  it("PAY-007 GET /payments/done: open, HTML, the same page whatever the bank adds, no payment detail", async () => {
    const plain = await call("GET", "/payments/done");
    expect(plain.status).toBe(200);
    expect(plain.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(plain.headers["referrer-policy"]).toBe("no-referrer");
    expect(plain.headers["cache-control"]).toBe("no-store");
    for (const line of ["Your payment is with your bank.", "Votre paiement est chez votre banque.", "Uw betaling is bij uw bank."]) expect(plain.text).toContain(line);
    const withBankParams = await call("GET", "/payments/done?paymentId=po_eb5521000&status=SIGNED&amount=1092.18&iban=BE62510007547060&x=%3Cscript%3Ealert(1)%3C%2Fscript%3E", "camille");
    expect(withBankParams.status).toBe(200);
    expect(withBankParams.text, "byte-identical: nothing of the link reaches the page").toBe(plain.text);
    const words = plain.text.replace(/<style>[\s\S]*?<\/style>/, "");
    expect(words, "no order id, bill id, amount, IBAN or script on the page").not.toMatch(/po_|bill_|€|EUR|BE\d{2}|\d[.,]\d{2}|<script/);
  });
});
