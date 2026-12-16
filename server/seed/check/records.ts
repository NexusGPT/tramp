import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { daysBetween, ibanChecksumOk } from "@tramp/contracts";
import type pg from "pg";
import type { Check } from "./report.js";
import { expectEqual, expectNone } from "./report.js";

/**
 * The records the journeys and the lane briefs name, read back from the database: the three organisations and
 * their people (lane brief "Done when"), the rows of docs/CONTRACT.md JR8, Garage Nordique 31 days late, and the
 * two invented-data rules: every IBAN fails mod-97 (docs/DIGEST.md trap 2), and every name is either a name of
 * the approved example data (contracts/examples) or a generated one prefixed "TEST ".
 */
const EXAMPLES = fileURLToPath(new URL("../../../contracts/examples/", import.meta.url));
const NAME_KEYS = new Set(["name", "counterparty", "supplierName", "entityName"]);

function exampleNames(): Set<string> {
  const names = new Set<string>();
  const walk = (v: unknown, key: string | null): void => {
    if (typeof v === "string" && key !== null && NAME_KEYS.has(key)) names.add(v);
    else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  for (const f of readdirSync(EXAMPLES).filter((n) => n.endsWith(".json"))) walk(JSON.parse(readFileSync(EXAMPLES + f, "utf8")), null);
  return names;
}

async function col(client: pg.Client, sql: string, params: unknown[] = []): Promise<string[]> {
  return (await client.query<{ v: string | null }>(sql, params)).rows.map((r) => r.v).filter((v): v is string => v !== null);
}

const IBAN_SQL = `
SELECT a->>'iban' AS v FROM entity, jsonb_array_elements(bank_accounts) a
UNION ALL SELECT bank_account_iban FROM movement UNION ALL SELECT counterparty_iban FROM movement
UNION ALL SELECT unnest(known_ibans) FROM supplier UNION ALL SELECT iban FROM bill
UNION ALL SELECT from_iban FROM payment_order UNION ALL SELECT to_iban FROM payment_order
UNION ALL SELECT bank_account_iban FROM connection UNION ALL SELECT read->>'iban' FROM document`;

const NAMES_SQL = `
SELECT name AS v FROM organisation UNION SELECT name FROM entity UNION SELECT name FROM person
UNION SELECT name FROM supplier UNION SELECT counterparty FROM movement`;

export async function checkRecords(client: pg.Client, today: string): Promise<Check[]> {
  const out: Check[] = [];
  const orgs = await client.query<{ name: string; entities: string; roles: string }>(`
    SELECT o.name, (SELECT count(*) FROM entity e WHERE e.organisation_id = o.id) AS entities,
           (SELECT string_agg(p.role || ':' || p.name, ', ' ORDER BY p.role, p.name) FROM person p WHERE p.organisation_id = o.id) AS roles
    FROM organisation o ORDER BY o.name`);
  out.push(expectEqual("organisations, entity count and people (role:name)", orgs.rows.map((r) => [r.name, Number(r.entities), r.roles]), [
    ["Atelier Martin", 1, "finance_lead:Inès Martin"],
    ["Bureau Verhaegen", 1, "finance_lead:Lotte Verhaegen, member:TEST Jonas Wouters"],
    ["Groupe Aurore", 3, "accountant:Accountant, finance_lead:Marc Dumont-Vanderstraeten, member:Camille Lefèvre, member:Sofia Peeters, member:Yann Claes"],
  ]));
  out.push(expectEqual("members' centres (person:entity)", await col(client, `SELECT p.name || ':' || e.name AS v FROM person_entity pe JOIN person p ON p.id = pe.person_id JOIN entity e ON e.id = pe.entity_id WHERE e.organisation_id = 'org_demogroup' ORDER BY 1`),
    ["Camille Lefèvre:Centre Aurore", "Sofia Peeters:Centre Lumen", "Yann Claes:Centre Cobalt"]));

  const gn = await client.query<{ id: string; cents: string; date: string; state: string | null; pairs: string; asked_today: string }>(`
    SELECT m.id, m.amount_cents AS cents, to_char(m.date, 'YYYY-MM-DD') AS date, o.state,
           (SELECT count(*) FROM pair p WHERE p.movement_id = m.id) AS pairs,
           (SELECT count(*) FROM request r WHERE r.open_item_id = o.id AND (r.sent_at AT TIME ZONE 'Europe/Brussels')::date = $1::date) AS asked_today
    FROM movement m LEFT JOIN open_item o ON o.movement_id = m.id WHERE m.counterparty ILIKE 'Garage Nordique%'`, [today]);
  const g = gn.rows[0];
  out.push(expectEqual("Garage Nordique (JR8): payments, cents, paid on, days since payment, open item, pairs, asked today",
    [gn.rows.length, Number(g?.cents), g?.date, g ? daysBetween(g.date, today) : null, g?.state, Number(g?.pairs), Number(g?.asked_today)],
    [1, 173140, "2026-10-17", 31, "late", 0, 0]));
  out.push(expectEqual("Delvaux bills (JR8): count, stage, approvals, payment orders", (await client.query(`
    SELECT b.stage, (SELECT count(*)::int FROM approval a WHERE a.bill_id = b.id) AS approvals, (SELECT count(*)::int FROM payment_order po WHERE po.bill_id = b.id) AS orders
    FROM bill b JOIN supplier s ON s.id = b.supplier_id WHERE s.name ILIKE 'Delvaux Transport%'`)).rows, [{ stage: "to_approve", approvals: 0, orders: 0 }]));
  out.push(expectEqual("people named Camille…, Marc… (JR8)", [
    (await col(client, `SELECT name AS v FROM person WHERE name ILIKE 'Camille%'`)).length,
    (await col(client, `SELECT name AS v FROM person WHERE name ILIKE 'Marc%'`)).length,
  ], [1, 1]));

  const ibans = [...new Set(await col(client, IBAN_SQL))];
  out.push(expectNone(`IBANs that pass mod-97, of ${ibans.length} distinct`, ibans.filter((i) => ibanChecksumOk(i))));
  const allowed = exampleNames();
  const names = await col(client, NAMES_SQL);
  out.push(expectNone(`names neither in contracts/examples nor prefixed TEST, of ${names.length} distinct`, names.filter((n) => !n.startsWith("TEST ") && !allowed.has(n))));
  return out;
}
