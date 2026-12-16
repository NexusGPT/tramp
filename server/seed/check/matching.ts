import type { ReadValues } from "@tramp/contracts";
import type pg from "pg";
import { matchMovements } from "../../src/domain/matching/index.js";
import type { MatchDocument, MatchMovement, TransactionCode } from "../../src/domain/matching/types.js";
import { BANK_FEE_CODE } from "../data/filler.js";
import type { Check } from "./report.js";
import { expectNone } from "./report.js";

/**
 * The seed must be a state the matching rules would leave alone: a run over it (job.matching, 90 days) changes no
 * number. This check runs domain-matching's own rules on the loaded movements and documents and compares each
 * movement's verdict with the record the seed holds for it. A movement a person matched (confirmed pair) is not
 * compared: the person's decision wins over the rules. Mapping of a document: date, total, supplier,
 * IBAN, structured reference and invoice number from its read values; of a movement: execution date, the parts.
 */
const code = (s: string | null): TransactionCode | null => {
  const [domain, family, subFamily] = (s ?? "").split("-");
  return domain && family && subFamily ? { domain, family, subFamily } : null;
};

type Expect = { list: string; link: string | null; candidates: string[] };

export async function checkMatching(client: pg.Client): Promise<Check[]> {
  const mv = await client.query<{ id: string; entity_id: string; day: string; direction: "out" | "in"; cents: string; counterparty: string; counterparty_iban: string | null; structured_reference: string | null; free_text: string | null; bank_transaction_code: string | null }>(
    `SELECT id, entity_id, to_char(coalesce(execution_date, date), 'YYYY-MM-DD') AS day, direction, amount_cents AS cents, counterparty, counterparty_iban, structured_reference, free_text, bank_transaction_code FROM movement`);
  const docs = await client.query<{ id: string; entity_id: string; read: ReadValues | null }>(`SELECT id, entity_id, read FROM document`);
  const entities = await client.query<{ id: string; ibans: string[] }>(`SELECT id, ARRAY(SELECT a->>'iban' FROM jsonb_array_elements(bank_accounts) a) AS ibans FROM entity`);

  const movements: MatchMovement[] = mv.rows.map((m) => ({
    id: m.id, entityId: m.entity_id, date: m.day, direction: m.direction, amountCents: Number(m.cents), counterpartyName: m.counterparty,
    counterpartyIban: m.counterparty_iban, structuredReference: m.structured_reference, freeText: m.free_text, transactionCode: code(m.bank_transaction_code),
  }));
  const documents: MatchDocument[] = docs.rows.filter((d) => d.read?.total && d.read.date).map((d) => ({
    id: d.id, entityId: d.entity_id, date: d.read!.date!, totalCents: d.read!.total!.cents, supplierName: d.read!.supplier,
    supplierIban: d.read!.iban, structuredReference: d.read!.reference, number: d.read!.invoiceNumber,
  }));
  const result = matchMovements({ movements, documents, entities: entities.rows.map((e) => ({ entityId: e.id, ibans: e.ibans })), feeCodes: [code(BANK_FEE_CODE)!] });

  const expected = new Map<string, Expect | "skip">();
  const set = (id: string, e: Expect | "skip") => expected.set(id, expected.get(id) === "skip" ? "skip" : e);
  for (const p of (await client.query<{ movement_id: string; document_id: string; state: string }>(`SELECT movement_id, document_id, state FROM pair ORDER BY document_id`)).rows) {
    if (p.state === "sure") set(p.movement_id, { list: "sure", link: p.document_id, candidates: [] });
    else if (p.state === "uncertain") {
      const prior = expected.get(p.movement_id);
      const candidates = prior && prior !== "skip" && prior.list === "uncertain" ? [...prior.candidates, p.document_id] : [p.document_id];
      set(p.movement_id, { list: "uncertain", link: null, candidates });
    } else expected.set(p.movement_id, "skip");
  }
  for (const d of (await client.query<{ first: string; second: string }>(`SELECT first_movement_id AS first, second_movement_id AS second FROM duplicate`)).rows) {
    set(d.second, { list: "paidTwice", link: d.first, candidates: [] });
  }
  for (const o of (await client.query<{ movement_id: string; state: string; reason_code: string | null; closed_by: string | null }>(`SELECT movement_id, state, reason_code, closed_by FROM open_item`)).rows) {
    if (expected.has(o.movement_id)) continue;
    if (o.closed_by === "reason" && (o.reason_code === "bank_fee" || o.reason_code === "own_transfer")) set(o.movement_id, { list: "noDocument", link: null, candidates: [] });
    else if (o.state === "waiting" || o.state === "late") set(o.movement_id, { list: "pending", link: null, candidates: [] });
    else expected.set(o.movement_id, "skip");
  }

  const got = new Map<string, Expect>();
  for (const [list, items] of Object.entries(result.lists)) for (const i of items) got.set(i.movementId, { list, link: i.link, candidates: i.candidates });
  const differ: string[] = [];
  const unaccounted: string[] = [];
  for (const m of movements) {
    const want = expected.get(m.id);
    if (want === undefined) { unaccounted.push(m.id); continue; }
    if (want === "skip") continue;
    const have = got.get(m.id);
    const norm = (e: Expect | undefined) => (e ? JSON.stringify([e.list, e.list === "uncertain" ? null : e.link, [...e.candidates].sort()]) : "none");
    if (norm(have) !== norm(want)) differ.push(`${m.id}: rules say ${norm(have)}, seed holds ${norm(want)}`);
  }
  return [
    expectNone(`movements whose seeded state differs from the matching rules' verdict, of ${movements.length}`, differ),
    expectNone("movements with no pair, open item or duplicate (a run would open an item for them)", unaccounted),
  ];
}
