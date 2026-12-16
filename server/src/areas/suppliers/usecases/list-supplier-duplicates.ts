import { z } from "zod";
import { listDuplicates } from "../adapters/duplicate-store.js";
import { parseOr400 } from "../domain/basics.js";
import type { Deps } from "./deps.js";

const Query = z.object({ state: z.enum(["open", "merged", "ignored"]).optional() }).strict();

/**
 * GET /v1/supplier-duplicates (SUP-21): the organisation's proposed duplicates, each with both suppliers' ids and
 * names and why they look alike.
 */
export async function listSupplierDuplicates(d: Deps, query: unknown): Promise<Record<string, unknown>> {
  const q = parseOr400(Query, query);
  const { pool } = d.db;
  const { organisationId } = d.session;
  const rows = await listDuplicates(pool, organisationId, q.state ?? null);
  const ids = [...new Set(rows.flatMap((r) => [r.firstSupplierId, r.secondSupplierId]).filter((x): x is string => x !== null))];
  const names = new Map(
    (await pool.query<{ id: string; name: string }>(`SELECT id, name FROM supplier WHERE organisation_id = $1 AND id = ANY($2::text[])`, [organisationId, ids])).rows.map((r) => [r.id, r.name]),
  );
  const side = (id: string | null) => (id === null ? null : { id, name: names.get(id) ?? null });
  return { duplicates: rows.map((r) => ({ id: r.id, first: side(r.firstSupplierId), second: side(r.secondSupplierId), reasons: r.reasons, confidence: r.confidence, state: r.state })) };
}
