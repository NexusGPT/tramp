import { notFound } from "../../../core/scope.js";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { openArea, tx } from "../area.js";
import type { Area } from "../area.js";
import { areaId } from "../ids.js";
import { bodyOf, oneOf, optText, text, textList } from "../input.js";
import type { Body } from "../input.js";
import { deleteRecord, getRecord, insertRecord, listRecords, updateRecord } from "../stores/records.js";
import type { Rec } from "../stores/records.js";

/** The kinds of `person_field` (section 5). */
const KINDS = ["choice", "yes_no", "number", "text", "person", "accounting_field"] as const;
const MAX_IMPORT_ROWS = 200;

async function uniqueName(area: Area, name: string, except: string): Promise<void> {
  if ((await listRecords(area.pool, "person_field", area.organisationId, "lower(name) = lower($2) AND id <> $3", [name, except])).length > 0) {
    throw new ApiFailure("conflict", `a person field named ${name} already exists`);
  }
}

function fieldOf(b: Body): { name: string; kind: (typeof KINDS)[number]; choices: string[] | null; description: string | null } {
  const kind = oneOf(b, "kind", KINDS);
  if (kind === undefined) throw new ApiFailure("invalid", `kind is required: ${KINDS.join(", ")}`);
  const choices = b.choices === null ? null : (textList(b, "choices") ?? null);
  if (kind === "choice" && (choices === null || choices.length === 0)) throw new ApiFailure("invalid", "a choice field needs choices");
  return { name: text(b, "name", { max: 80 }), kind, choices: kind === "choice" ? choices : null, description: optText(b, "description", 500) ?? null };
}

export async function listPersonFields(ctx: UseCaseContext): Promise<{ fields: Rec[] }> {
  const area = await openArea(ctx);
  return { fields: await listRecords(area.pool, "person_field", area.organisationId) };
}

export async function createPersonField(ctx: UseCaseContext, raw: unknown): Promise<Rec> {
  const area = await openArea(ctx);
  const f = fieldOf(bodyOf(raw));
  await uniqueName(area, f.name, "");
  return insertRecord(area.pool, "person_field", area.organisationId, areaId("pfld"), f);
}

export async function updatePersonField(ctx: UseCaseContext, id: string, raw: unknown): Promise<Rec> {
  const area = await openArea(ctx);
  const before = await getRecord(area.pool, "person_field", area.organisationId, id);
  if (before === null) throw notFound();
  const f = fieldOf({ ...before, ...bodyOf(raw) });
  await uniqueName(area, f.name, id);
  return (await updateRecord(area.pool, "person_field", area.organisationId, id, f)) ?? before;
}

export async function deletePersonField(ctx: UseCaseContext, id: string): Promise<{ id: string; deleted: true }> {
  const area = await openArea(ctx);
  if (!(await deleteRecord(area.pool, "person_field", area.organisationId, id))) throw notFound();
  return { id, deleted: true };
}

/** POST /v1/person-fields/import: `{ csv }` with a header `name,kind,choices` (choices separated by `|`); all or nothing. */
export async function importPersonFields(ctx: UseCaseContext, raw: unknown): Promise<{ id: string; fields: Rec[] }> {
  const area = await openArea(ctx);
  const lines = text(bodyOf(raw), "csv", { max: 100_000 }).split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "");
  if (lines[0]?.toLowerCase().replace(/\s/g, "") !== "name,kind,choices") throw new ApiFailure("invalid", "the first line must be name,kind,choices");
  const rows = lines.slice(1);
  if (rows.length === 0 || rows.length > MAX_IMPORT_ROWS) throw new ApiFailure("invalid", `1 to ${MAX_IMPORT_ROWS} fields per file`);
  const fields = rows.map((l, i) => {
    const [name = "", kind = "", choices = ""] = l.split(",").map((c) => c.trim());
    try {
      return fieldOf({ name, kind, choices: choices === "" ? undefined : choices.split("|") });
    } catch (e) {
      throw new ApiFailure("invalid", `line ${i + 2}: ${e instanceof Error ? e.message : String(e)}`);
    }
  });
  for (const f of fields) await uniqueName(area, f.name, "");
  const saved = await tx(area, async (client) => {
    const out: Rec[] = [];
    for (const f of fields) out.push(await insertRecord(client, "person_field", area.organisationId, areaId("pfld"), f));
    return out;
  });
  return { id: saved[0]?.id ?? "", fields: saved };
}
