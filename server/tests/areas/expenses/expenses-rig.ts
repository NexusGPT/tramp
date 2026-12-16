import { expect } from "vitest";
import { openDatabase } from "../../../src/core/database.js";
import { consoleJobLog } from "../../../src/jobs/context.js";
import { loadAreaJobs } from "../../../src/jobs/index.js";
import { CAMILLE, MARC, expectStatus, fixtureFile, freshEmail, startRig } from "../../high-risk/rig.js";
import type { Answer, Rig, RigOptions, SignedIn } from "../../high-risk/rig.js";

/**
 * The area tests of svc-expenses run the REAL service (buildApp, every route file, server-core) on a scratch database
 * with the demo seed of 17 Nov 2026 (tests/high-risk/rig.ts) on master's schema. Needs TRAMP_DATABASE_URL (a local
 * throwaway Postgres); without it each file is skipped, and with it no test skips.
 */
export const DB = process.env.TRAMP_DATABASE_URL;
export { fixtureFile };
export type { Answer, SignedIn };

/** A seeded id of this lane: `exp_svcexp0001` (lane letters "svcexp"). */
export const sid = (prefix: string, n: number): string => `${prefix}_svcexp${String(n).padStart(4, "0")}`;
export const eur = (cents: number) => ({ cents, currency: "EUR" as const });
const q = (s: string): string => `'${s.replace(/'/g, "''")}'`;

export interface ExpRig {
  rig: Rig;
  marc: SignedIn;
  org: string;
  aurore: string;
  lumen: string;
  cobalt: string;
  call(who: SignedIn, method: string, url: string, body?: unknown): Promise<Answer>;
  ok<T = Record<string, unknown>>(who: SignedIn, method: string, url: string, body?: unknown, status?: number): Promise<T>;
  person(name: string, role: "member" | "finance_lead" | "accountant", entities?: string[]): Promise<SignedIn>;
  movement(n: number, m: { entityId: string; date: string; cents: number; counterparty: string; reference?: string | null; direction?: "in" | "out"; iban?: string; currency?: string; original?: { cents: number; currency: string } }): string;
  /** One ECB rate of the fx store (svc-entities): `perEuro` units of `currency` per euro, in millionths. */
  rate(currency: string, date: string, perEuroMicros: number): void;
  expense(n: number, e: { movementId: string; spender: string; state?: string; memo?: string | null; bankCardId?: string | null; organisationId?: string }): string;
  card(n: number, c: { entityId: string; last4: string; holder: string | null; organisationId?: string }): string;
  /** count and digest of every row of the area's tables and the event log: "nothing was written" compares two of them. */
  snapshot(): string;
  jobs(today: string): Promise<void>;
  one(query: string): string | undefined;
  close(): Promise<void>;
}

const SNAPSHOT_TABLES = [
  "expense", "requirement", "pair", "document", "declaration", "repayment", "notice", "policy_version", "policy_rule", "policy_passage", "policy_check",
  "memo_rule", "attendee", "expense_attendee", "comment", "comment_subscription", "mailbox_opt_out", "reminder_pause", "handbook", "handbook_ack", "bank_card", "event_log",
];

/** One query for the whole snapshot (one psql process, not one per table). */
const SNAPSHOT_QUERY = `SELECT string_agg(t || '=' || c, ' ' ORDER BY t) FROM (${SNAPSHOT_TABLES.map(
  (t) => `SELECT '${t}' AS t, (SELECT count(*) || ':' || md5(coalesce(string_agg(row_to_json(x)::text, '|' ORDER BY row_to_json(x)::text), '')) FROM ${t} x) AS c`,
).join(" UNION ALL ")}) s`;

export async function startExpensesRig(name: string, extra: Partial<RigOptions> = {}): Promise<ExpRig> {
  const rig = await startRig({ name, seed: true, ...extra });
  const marc = await rig.signIn(MARC);
  await rig.signIn(CAMILLE);
  const ent = (n: string) => marc.me.entitiesInScope.find((e) => e.name === n)?.id ?? "";
  const call: ExpRig["call"] = (who, method, url, body) => rig.call(method, url, { token: who.token, ...(body === undefined ? {} : { body }) });
  const ok: ExpRig["ok"] = async (who, method, url, body, status = 200) => {
    const a = await call(who, method, url, body);
    expectStatus(a, status, `${method} ${url}`);
    return a.body as never;
  };
  const one = (query: string) => rig.sql(query)[0]?.[0];
  const ibanOf = (entityId: string) => one(`SELECT bank_accounts->0->>'iban' FROM entity WHERE id = ${q(entityId)}`) ?? "";
  return {
    rig, marc, call, ok, one,
    org: marc.me.organisation.id,
    aurore: ent("Centre Aurore"),
    lumen: ent("Centre Lumen"),
    cobalt: ent("Centre Cobalt"),
    person: async (personName, role, entities = []) => {
      const scope = role === "member" && entities.length > 0 ? { kind: "entities", entityIds: entities } : { kind: "organisation" };
      const local = personName.split(" ")[0]!.normalize("NFD").replace(/[^A-Za-z]/g, "").toLowerCase();
      return rig.invite(marc, { name: personName, email: freshEmail(local), access: { role, scope } });
    },
    movement: (n, m) => {
      const id = sid("mv", n);
      const original = m.original ? `${m.original.cents}, ${q(m.original.currency)}` : "NULL, NULL";
      rig.sql(`INSERT INTO movement (id, entity_id, bank_account_iban, date, direction, amount_cents, amount_currency, counterparty, reference, bank_id, original_amount_cents, original_amount_currency)
        VALUES (${q(id)}, ${q(m.entityId)}, ${q(m.iban ?? ibanOf(m.entityId))}, ${q(m.date)}, ${q(m.direction ?? "out")}, ${m.cents}, ${q(m.currency ?? "EUR")}, ${q(m.counterparty)}, ${m.reference ? q(m.reference) : "NULL"}, ${q(`svcexp-${id}`)}, ${original})`);
      return id;
    },
    expense: (n, e) => {
      const id = sid("exp", n);
      const entity = one(`SELECT entity_id FROM movement WHERE id = ${q(e.movementId)}`) ?? "";
      const submitted = e.state === "submitted" ? "'2026-11-16T09:00:00+01:00'" : "NULL";
      rig.sql(`INSERT INTO expense (id, organisation_id, entity_id, movement_id, spender_person_id, bank_card_id, memo, memo_source, state, cleared_by_ai, submitted_at, changed_after_sync)
        VALUES (${q(id)}, ${q(e.organisationId ?? marc.me.organisation.id)}, ${q(entity)}, ${q(e.movementId)}, ${q(e.spender)}, ${e.bankCardId ? q(e.bankCardId) : "NULL"},
        ${e.memo ? q(e.memo) : "NULL"}, ${e.memo ? "'person'" : "NULL"}, ${q(e.state ?? "to_complete")}, false, ${submitted}, false)`);
      return id;
    },
    card: (n, c) => {
      const id = sid("bc", n);
      rig.sql(`INSERT INTO bank_card (id, organisation_id, entity_id, bank_account_iban, last4, holder_person_id, first_seen_on)
        VALUES (${q(id)}, ${q(c.organisationId ?? marc.me.organisation.id)}, ${q(c.entityId)}, ${q(ibanOf(c.entityId) || "BE68539007547034")}, ${q(c.last4)}, ${c.holder ? q(c.holder) : "NULL"}, '2026-10-01')`);
      return id;
    },
    jobs: async (today) => {
      const jobs = (await loadAreaJobs()).filter((j) => j.area === "expenses");
      expect(jobs.length, "server/src/areas/expenses/jobs.ts declares the area's jobs").toBeGreaterThan(0);
      const db = openDatabase(rig.env, (m, e) => console.error(m, e));
      if (db === null) throw new Error("the rig has no database");
      try {
        for (const j of jobs) await j.run({ db, ports: rig.ports, log: consoleJobLog }, { today, now: `${today}T08:00:00+01:00` });
      } finally {
        await db.close();
      }
    },
    rate: (currency, date, perEuroMicros) => {
      rig.sql(`INSERT INTO fx_rate (id, currency, rate_date, per_euro_micros, per_euro_currency, per_euro_per, source, read_at)
        VALUES ('fxr_svcexp${currency.toLowerCase()}${date.replace(/-/g, "")}', ${q(currency)}, ${q(date)}, ${perEuroMicros}, ${q(currency)}, 'euro', 'test', now())
        ON CONFLICT (currency, rate_date) DO UPDATE SET per_euro_micros = EXCLUDED.per_euro_micros`);
    },
    snapshot: () => rig.sql(SNAPSHOT_QUERY)[0]?.[0] ?? "",
    close: () => rig.close(),
  };
}

/** A published policy for one entity, the way the admin writes it (saveExpensePolicyDraft then publishExpensePolicy). */
export async function publishPolicy(x: ExpRig, entityId: string, body: { rules: unknown[]; text?: string | null; notes?: string | null }): Promise<void> {
  const draft = await x.ok<{ draftNumber: number }>(x.marc, "PUT", `/v1/entities/${entityId}/expense-policy/draft`, { text: null, notes: null, ...body });
  await x.ok(x.marc, "POST", `/v1/entities/${entityId}/expense-policy/publish`, { draftNumber: draft.draftNumber });
}
