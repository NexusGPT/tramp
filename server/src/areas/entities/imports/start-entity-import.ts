import { UploadedFile } from "@tramp/contracts";
import { z } from "zod";
import { dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { areaPort } from "../../../ports/v2/index.js";
import { idWith, invalidField, parseInput } from "../input.js";
import { ENT_IMPORT_MAX_ROWS, sheetRows } from "./import-rows.js";
import { readImport, recheck } from "./import-store.js";
import type { ImportView } from "./import-store.js";

/** A typed sheet may start from one CSV file whose lines prefill its rows (the lead's ruling on multi-entity.md 5.7). */
const SheetFile = z.object({ fileName: z.string().min(1).max(200), contentType: z.enum(["text/csv", "text/plain"]), contentBase64: z.string().min(1) }).strict();

const Body = z.discriminatedUnion("source", [
  z.object({ source: z.literal("sheet"), files: z.array(SheetFile).max(1).optional() }).strict(),
  z.object({ source: z.literal("documents"), files: z.array(UploadedFile).min(1).max(20) }).strict(),
  z.object({ source: z.literal("accounting") }).strict(),
]);

/**
 * POST /v1/entity-imports (startEntityImport, ENT-03): one import, nothing saved before Confirm. The sheet source
 * works with no AI key: its CSV lines become rows, each checked (state to_review). The documents source needs the AI
 * reader (ai area port, svc-ai-helpers) and the accounting source the accounting software (accounting-sync.md): both
 * answer 501 naming what is missing until those parts offer it.
 */
export async function startEntityImport(ctx: UseCaseContext, body: unknown): Promise<ImportView> {
  const b = parseInput(Body, body);
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  if (b.source === "documents") {
    areaPort("ai");
    throw new ApiFailure("not_built", "the documents source reads statutes with the AI reader: its proposal parsing is not built in svc-entities yet");
  }
  if (b.source === "accounting") throw new ApiFailure("not_built", "the accounting source needs an accounting-software port (accounting-sync.md), which no part offers yet");
  const file = b.files?.[0];
  const lines = file === undefined ? [] : sheetRows(Buffer.from(file.contentBase64, "base64").toString("utf8"));
  if (lines.length > ENT_IMPORT_MAX_ROWS) throw invalidField("files", `at most ${ENT_IMPORT_MAX_ROWS} rows per import`);
  const rows = await recheck(db.pool, session.organisationId, lines.map((l) => ({ index: l.index, fields: l.raw, readFrom: `${file?.fileName ?? "sheet"} line ${l.index + 1}` })));
  const id = idWith("eim");
  await db.pool.query(`INSERT INTO entity_import (id, organisation_id, source, rows, state, created_by, confirmed_at) VALUES ($1, $2, 'sheet', $3::jsonb, 'to_review', $4, NULL)`, [
    id, session.organisationId, JSON.stringify(rows), session.personId,
  ]);
  return readImport(db.pool, session, id);
}
