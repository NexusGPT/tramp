import { MATCHING_RUN_DAYS, ReadValues } from "@tramp/contracts";
import type { IsoDate, Pair } from "@tramp/contracts";
import type pg from "pg";
import { addDays } from "../domain/chase/index.js";
import { hasColumn } from "../areas/entities/columns.js";
import type { MatchDocument } from "../domain/matching/index.js";
import type { MatchInputWithMoney } from "../domain/matching/match.js";
import { FEE_CODES, toMatchMovement } from "./movement-parts.js";
import type { StoredMovementParts } from "./movement-parts.js";

export type PairRow = Pick<Pair, "id" | "movementId" | "documentId" | "state" | "candidateGroup">;

/** Everything one matching run of one entity reads, inside its transaction (docs/CONTRACT.md "## Matching runs"). */
export interface MatchingInputs {
  /** With the currencies beside the cents (multi-entity.md rule 8): match.ts compares amounts in one currency only. */
  input: MatchInputWithMoney;
  movements: Map<string, StoredMovementParts>;
  /** tramp's and the people's pairs whose movement AND document the run reads. */
  pairs: PairRow[];
  /**
   * Movements the run must leave alone: a confirmed pair, closed by a reason a person approved, or a pair whose
   * document lies outside the run's window (the rules cannot see it, so they could neither keep nor replace it).
   */
  decided: Set<string>;
  invalidDocuments: string[];
}

export async function loadMatchingInputs(client: pg.PoolClient, entityId: string, today: IsoDate): Promise<MatchingInputs> {
  const from = addDays(today, -MATCHING_RUN_DAYS);
  const mv = await client.query<Omit<StoredMovementParts, "cents" | "entityId"> & { cents: string }>(
    `SELECT id, to_char(coalesce(execution_date, date), 'YYYY-MM-DD') AS day, direction, amount_cents::text AS cents, counterparty,
            counterparty_iban AS "counterpartyIban", reference, structured_reference AS "structuredReference", free_text AS "freeText",
            bank_transaction_code AS "bankTransactionCode"
       FROM movement WHERE entity_id = $1 AND coalesce(execution_date, date) BETWEEN $2::date AND $3::date`,
    [entityId, from, today],
  );
  const movements = new Map<string, StoredMovementParts>();
  for (const r of mv.rows) movements.set(r.id, { ...r, entityId, cents: Number(r.cents) });

  const docRows = await client.query<{ id: string; read: unknown }>(
    // ISO dates compare as text: no cast that a malformed stored value could break.
    `SELECT id, read FROM document WHERE entity_id = $1 AND read IS NOT NULL AND jsonb_typeof(read->'total') = 'object' AND read->>'date' >= $2`,
    [entityId, from],
  );
  const documents: MatchDocument[] = [];
  const docCurrency = new Map<string, string>();
  const invalidDocuments: string[] = [];
  for (const d of docRows.rows) {
    const read = ReadValues.safeParse(d.read);
    if (!read.success) {
      invalidDocuments.push(d.id);
      continue;
    }
    const v = read.data;
    // A document with no read total or date is left out (contract); one dated before the window too.
    if (v.total === null || v.date === null || v.date < from) continue;
    documents.push({ id: d.id, entityId, date: v.date, totalCents: v.total.cents, supplierName: v.supplier, supplierIban: v.iban, structuredReference: v.reference, number: v.invoiceNumber });
    docCurrency.set(d.id, v.total.currency);
  }

  const ent = await client.query<{ ibans: string[] }>(
    `SELECT ARRAY(SELECT a->>'iban' FROM jsonb_array_elements(bank_accounts) a WHERE a->>'iban' IS NOT NULL) AS ibans FROM entity WHERE id = $1`,
    [entityId],
  );
  const pairRows = await client.query<PairRow>(
    `SELECT id, movement_id AS "movementId", document_id AS "documentId", state, candidate_group AS "candidateGroup"
       FROM pair WHERE entity_id = $1 AND movement_id = ANY($2::text[])`,
    [entityId, [...movements.keys()]],
  );
  const reasoned = await client.query<{ movement_id: string }>(
    `SELECT movement_id FROM open_item WHERE entity_id = $1 AND movement_id = ANY($2::text[]) AND closed_by = 'reason' AND reason_decision = 'approved'`,
    [entityId, [...movements.keys()]],
  );

  const seenDocs = new Set(documents.map((d) => d.id));
  const decided = new Set(reasoned.rows.map((r) => r.movement_id));
  const pairs: PairRow[] = [];
  for (const p of pairRows.rows) {
    if (p.state === "confirmed") decided.add(p.movementId);
    if (seenDocs.has(p.documentId)) pairs.push(p);
    else if (p.state !== "rejected") decided.add(p.movementId);
  }
  const money = { documents: docCurrency, movements: await movementMoney(client, [...movements.keys()]) };
  return {
    input: { movements: [...movements.values()].map(toMatchMovement), documents, entities: [{ entityId, ibans: ent.rows[0]?.ibans ?? [] }], feeCodes: FEE_CODES, money },
    movements,
    pairs,
    decided,
    invalidDocuments,
  };
}

/** Each movement's currency and the bank's original amount (0004; absent before it: none). */
async function movementMoney(client: pg.PoolClient, ids: readonly string[]): Promise<Map<string, { currency: string; original: { cents: number; currency: string } | null }>> {
  const withOriginal = await hasColumn(client, "movement", "original_amount_cents");
  const r = await client.query<{ id: string; currency: string; ocents: string | null; ocurrency: string | null }>(
    `SELECT id, amount_currency AS currency, ${withOriginal ? "original_amount_cents::text" : "NULL::text"} AS ocents,
            ${withOriginal ? "original_amount_currency" : "NULL::text"} AS ocurrency FROM movement WHERE id = ANY($1::text[])`,
    [[...ids]],
  );
  return new Map(r.rows.map((x) => [x.id, { currency: x.currency, original: x.ocents === null || x.ocurrency === null ? null : { cents: Number(x.ocents), currency: x.ocurrency } }]));
}
