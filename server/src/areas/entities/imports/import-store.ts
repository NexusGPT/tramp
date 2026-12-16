import type pg from "pg";
import { z } from "zod";
import { notFound } from "../../../core/index.js";
import type { Session } from "../../../ports/index.js";
import { ImportRow, checkRows } from "./import-rows.js";

type Db = Pick<pg.Pool, "query"> | pg.PoolClient;

const Stored = z.object({
  id: z.string(),
  source: z.enum(["accounting", "documents", "sheet"]),
  rows: z.array(ImportRow),
  state: z.enum(["reading", "to_review", "confirmed", "failed"]),
  created_by: z.string(),
  confirmed_at: z.string().nullable(),
});

export interface ImportView {
  id: string;
  source: "accounting" | "documents" | "sheet";
  state: "reading" | "to_review" | "confirmed" | "failed";
  rows: ImportRow[];
  /** Rows with at least one problem: Confirm saves nothing while it is above 0 (rule 17). */
  rowsWithProblems: number;
  createdBy: string;
  confirmedAt: string | null;
}

export function importView(s: z.infer<typeof Stored>): ImportView {
  return {
    id: s.id, source: s.source, state: s.state, rows: s.rows, rowsWithProblems: s.rows.filter((r) => r.problems.length > 0).length,
    createdBy: s.created_by, confirmedAt: s.confirmed_at,
  };
}

/** One import of the caller's organisation (an import has no entity yet); `lock` holds the row for the transaction. */
export async function readImport(db: Db, session: Session, importId: string, lock = false): Promise<ImportView> {
  const r = await db.query(
    `SELECT id, source, rows, state, created_by, to_char(confirmed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS confirmed_at
       FROM entity_import WHERE id = $1 AND organisation_id = $2${lock ? " FOR UPDATE" : ""}`,
    [importId, session.organisationId],
  );
  if (r.rowCount !== 1) throw notFound();
  return importView(Stored.parse(r.rows[0]));
}

/** The names and bank accounts the organisation's entities already hold: an import row may not repeat them. */
export async function groupTaken(db: Db, organisationId: string): Promise<{ names: string[]; ibans: string[] }> {
  const r = await db.query<{ name: string; ibans: string[] }>(
    `SELECT e.name, coalesce(array(SELECT a->>'iban' FROM jsonb_array_elements(e.bank_accounts) a), '{}') AS ibans FROM entity e WHERE e.organisation_id = $1`,
    [organisationId],
  );
  return { names: r.rows.map((x) => x.name), ibans: r.rows.flatMap((x) => x.ibans) };
}

/** The rows checked against the group as it is now. */
export async function recheck(db: Db, organisationId: string, rows: ReadonlyArray<{ index: number; fields: Record<string, unknown>; readFrom: string }>): Promise<ImportRow[]> {
  return checkRows(rows, await groupTaken(db, organisationId));
}
