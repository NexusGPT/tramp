import type { ExportApi } from "@tramp/contracts";
import type { z } from "zod";
import { documentFileKey, SIGNED_LINK_SECONDS } from "../adapters/files/keys.js";
import { dbOf, notFound, requireEntityInScope, sessionOf } from "../core/index.js";
import { ApiFailure } from "../ports/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";
import { zip } from "./export-month/zip.js";
import type { ZipEntry } from "./export-month/zip.js";

type Params = z.infer<typeof ExportApi.ExportParams>;
interface Row { id: string; date: string; direction: string; cents: string; counterparty: string; reference: string | null; state: string }
interface Doc { id: string; movement_id: string; file_key: string; file_name: string }

/** Every movement of the entity and month with its state (the MovementState words; derived at read, never stored). */
const MOVEMENTS_SQL = `
SELECT m.id, to_char(m.date, 'YYYY-MM-DD') AS date, m.direction, m.amount_cents::text AS cents, m.counterparty, m.reference,
  CASE WHEN m.direction = 'in' THEN 'money_in'
    WHEN EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.state IN ('sure','confirmed')) THEN 'matched'
    WHEN EXISTS (SELECT 1 FROM duplicate d WHERE d.second_movement_id = m.id AND d.entity_id = m.entity_id
                 AND (d.verdict IS NULL OR d.verdict = 'double_payment')) THEN 'paid_twice'
    WHEN EXISTS (SELECT 1 FROM pair p WHERE p.movement_id = m.id AND p.state = 'uncertain') THEN 'uncertain'
    WHEN o.state = 'closed' AND o.closed_by = 'reason' THEN 'no_document_needed'
    WHEN o.state = 'closed' THEN 'matched'
    ELSE coalesce(o.state, 'waiting') END AS state
FROM movement m LEFT JOIN open_item o ON o.movement_id = m.id AND o.entity_id = m.entity_id
WHERE m.entity_id = $1 AND m.entity_id = ANY($2::text[]) AND m.date >= $3::date AND m.date < $4::date
ORDER BY m.date, m.time NULLS FIRST, m.id`;

/** The documents of the month's sure or confirmed pairs: the matched documents, each once. */
const DOCUMENTS_SQL = `
SELECT DISTINCT ON (d.id) d.id, p.movement_id, d.file_key, d.file_name
FROM pair p JOIN document d ON d.id = p.document_id AND d.entity_id = p.entity_id JOIN movement m ON m.id = p.movement_id
WHERE p.entity_id = $1 AND p.entity_id = ANY($2::text[]) AND p.state IN ('sure','confirmed') AND m.date >= $3::date AND m.date < $4::date
ORDER BY d.id, p.movement_id`;

const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+|_+$/g, "") || "file";
const euros = (cents: number) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

/** The CSV separator: a semicolon, which Belgian Excel opens directly. */
const SEP = ";";
/** A file of the month the store no longer holds: the line says so, the zip holds the rest. */
const FILE_MISSING = "file missing";

/** One CSV cell (RFC 4180 with SEP); only a cell a spreadsheet would run as a formula starts with a quote mark. */
function cell(value: string): string {
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function nextMonth(month: string): string {
  const [y, m] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

/** GET /v1/entities/{entityId}/exports/{month}: one zip per entity and month, one file per matched document + a CSV of every movement. */
export async function exportMonth(ctx: UseCaseContext, input: RouteInput<Params, undefined, undefined>): Promise<z.infer<typeof ExportApi.ExportResponse>> {
  const session = sessionOf(ctx);
  const { entityId, month } = input.params;
  requireEntityInScope(session, entityId);
  const db = dbOf(ctx);
  const args = [entityId, session.entityIds, `${month}-01`, nextMonth(month)];
  const entity = await db.pool.query<{ name: string }>(`SELECT name FROM entity WHERE id = $1 AND id = ANY($2::text[]) AND organisation_id = $3`, [entityId, session.entityIds, session.organisationId]);
  const entityName = entity.rows[0]?.name;
  if (entityName === undefined) throw notFound();
  const rows = (await db.pool.query<Row>(MOVEMENTS_SQL, args)).rows;
  const docs = (await db.pool.query<Doc>(DOCUMENTS_SQL, args)).rows;
  const entries: ZipEntry[] = [];
  const namesOf = new Map<string, string[]>();
  const taken = new Set<string>();
  const dateOf = new Map(rows.map((r) => [r.id, r.date]));
  for (const doc of docs) {
    let bytes: Uint8Array;
    try {
      bytes = await ctx.ports.files.get(doc.file_key);
    } catch (err) {
      // a store that does not answer fails the export; one file the store no longer holds is marked on its line
      if (!(err instanceof ApiFailure && err.code === "not_found")) throw err;
      console.error(`export ${entityId} ${month}: document ${doc.id} has no stored file at ${doc.file_key}: ${err.message}`);
      namesOf.set(doc.movement_id, [...(namesOf.get(doc.movement_id) ?? []), `${FILE_MISSING} (${doc.file_name})`]);
      continue;
    }
    const base = `documents/${dateOf.get(doc.movement_id) ?? month}_${safe(doc.file_name)}`;
    let name = base;
    for (let n = 2; taken.has(name); n++) name = base.replace(/(\.[^./]*)?$/, `_${n}$1`);
    taken.add(name);
    entries.push({ name, bytes });
    namesOf.set(doc.movement_id, [...(namesOf.get(doc.movement_id) ?? []), name]);
  }
  const documents = entries.length; // the files in the zip: a missing file is not counted
  const header = ["date", "counterparty", "direction", "amount", "currency", "state", "reference", "documents", "movement_id"].join(SEP);
  const lines = rows.map((r) => [r.date, r.counterparty, r.direction, euros(Number(r.cents)), "EUR", r.state, r.reference ?? "", (namesOf.get(r.id) ?? []).join(", "), r.id].map(cell).join(SEP));
  entries.unshift({ name: `movements-${month}.csv`, bytes: Buffer.from(`${[header, ...lines].join("\r\n")}\r\n`, "utf8") });
  const fileName = `${safe(entityName)}-${month}.zip`;
  const key = documentFileKey(entityId, `export-${month}`, fileName);
  await ctx.ports.files.put({ key, bytes: zip(entries, ctx.ports.clock.now()), contentType: "application/zip" });
  const download = await ctx.ports.files.signedRead({ key, fileName, contentType: "application/zip", expiresInSeconds: SIGNED_LINK_SECONDS });
  return { download, documents, rows: rows.length };
}
