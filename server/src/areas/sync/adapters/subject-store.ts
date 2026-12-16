import { int } from "./db.js";
import type { Db } from "./db.js";

/** One line of an entry: a coding of the movement itself, or of one of its split lines (movement_line). */
export interface SubjectLine {
  codingId: string;
  subjectId: string;
  amountCents: number;
  /** The line's own currency (a split line keeps the currency it was written in). */
  currency: string;
  memo: string | null;
  accountRef: string | null;
  accountCode: string | null;
  accountName: string | null;
  /** Other coded values by field name ("Project": "P-12"), for the export file. */
  values: Record<string, string>;
}

/** One bank or card movement whose codings are all ready (the sync's subject, SYNC-04). */
export interface Subject {
  movementId: string;
  organisationId: string;
  entityId: string;
  kind: "card_movement" | "bank_movement";
  date: string;
  direction: "out" | "in";
  amountCents: number;
  currency: string;
  counterparty: string;
  reference: string | null;
  codingIds: string[];
  lines: SubjectLine[];
  /** Names of the fields marked required to sync that a line leaves empty (SYNC-24). */
  missingFields: string[];
}

/**
 * The movements of an entity whose every coding is `ready` ("Only ready items sync"; a line `to_review` holds back its
 * whole movement), with their lines and coded values. `onlyIds` narrows to some movements. Four queries, whatever the count.
 */
export async function readySubjects(db: Db, entityId: string, onlyIds: readonly string[] | null = null): Promise<Subject[]> {
  const codings = await db.query(
    `SELECT c.id, c.organisation_id, c.subject_type, c.subject_id, c.state, coalesce(ml.movement_id, c.subject_id) AS movement_id,
            ml.amount_cents AS line_cents, ml.amount_currency AS line_currency, ml.memo AS line_memo, ml.position
       FROM coding c LEFT JOIN movement_line ml ON c.subject_type = 'movement_line' AND ml.id = c.subject_id
      WHERE c.entity_id = $1 AND c.subject_type IN ('movement', 'movement_line')
        AND ($2::text[] IS NULL OR coalesce(ml.movement_id, c.subject_id) = ANY($2::text[]))
      ORDER BY movement_id, ml.position NULLS FIRST, c.id`,
    [entityId, onlyIds],
  );
  const byMovement = new Map<string, Array<Record<string, unknown>>>();
  for (const row of codings.rows) byMovement.set(String(row.movement_id), [...(byMovement.get(String(row.movement_id)) ?? []), row]);
  const readyIds = [...byMovement].filter(([, rows]) => rows.every((r) => r.state === "ready")).map(([id]) => id);
  if (readyIds.length === 0) return [];

  const movements = await db.query(
    `SELECT m.id, m.date::text AS date, m.direction, m.amount_cents, m.amount_currency, m.counterparty, m.reference,
            EXISTS (SELECT 1 FROM bank_card b WHERE b.entity_id = m.entity_id AND b.bank_account_iban = m.bank_account_iban) AS is_card
       FROM movement m WHERE m.entity_id = $1 AND m.id = ANY($2::text[]) ORDER BY m.date, m.id`,
    [entityId, readyIds],
  );
  const codingIds = readyIds.flatMap((id) => byMovement.get(id)!.map((r) => String(r.id)));
  const values = await db.query(
    `SELECT cv.coding_id, f.kind, coalesce(f.display_name, f.name, f.kind) AS field_name, fo.external_ref, fo.code, fo.name AS option_name, cv.text
       FROM coding_value cv JOIN accounting_field f ON f.id = cv.field_id LEFT JOIN field_option fo ON fo.id = cv.option_id
      WHERE cv.coding_id = ANY($1::text[])`,
    [codingIds],
  );
  const required = await db.query(
    `SELECT coalesce(display_name, name, kind) AS field_name, id FROM accounting_field
      WHERE organisation_id = (SELECT organisation_id FROM entity WHERE id = $1) AND state = 'active'
        AND coalesce(appears, '') LIKE '%required_to_sync%' AND (entity_id IS NULL OR entity_id = $1)`,
    [entityId],
  );

  return movements.rows.map((m) => {
    const rows = byMovement.get(String(m.id))!;
    const lines: SubjectLine[] = rows.map((r) => {
      const mine = values.rows.filter((v) => v.coding_id === r.id);
      const ledger = mine.find((v) => v.kind === "ledger_account");
      const named: Record<string, string> = {};
      for (const v of mine) if (v.kind !== "ledger_account") named[String(v.field_name)] = String(v.option_name ?? v.text ?? v.code ?? "");
      return {
        codingId: String(r.id),
        subjectId: String(r.subject_id),
        amountCents: r.subject_type === "movement_line" ? int(r.line_cents) : int(m.amount_cents),
        currency: r.subject_type === "movement_line" ? String(r.line_currency) : String(m.amount_currency),
        memo: (r.line_memo as string | null) ?? null,
        accountRef: (ledger?.external_ref as string | null) ?? null,
        accountCode: (ledger?.code as string | null) ?? null,
        accountName: (ledger?.option_name as string | null) ?? null,
        values: named,
      };
    });
    const missingFields = required.rows.map((f) => String(f.field_name)).filter((name) => lines.some((l) => !(name in l.values) || l.values[name] === ""));
    return {
      movementId: String(m.id),
      organisationId: String(rows[0]!.organisation_id),
      entityId,
      kind: m.is_card === true ? "card_movement" : "bank_movement",
      date: String(m.date),
      direction: m.direction as "out" | "in",
      amountCents: int(m.amount_cents),
      currency: String(m.amount_currency),
      counterparty: String(m.counterparty ?? ""),
      reference: (m.reference as string | null) ?? null,
      codingIds: rows.map((r) => String(r.id)),
      lines,
      missingFields,
    };
  });
}
