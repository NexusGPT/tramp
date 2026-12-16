import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { ApiFailure } from "../../../ports/index.js";
import { AttendeeIn, insertAttendee } from "../attendees.js";

export const ImportBody = z.object({ csv: z.string().min(1).max(2_000_000) }).strict();
const HEADER = ["name", "kind", "company", "email"];

/** One CSV line into its cells (RFC 4180 quotes: "a,b" and "" for a quote). */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted && ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

/**
 * POST /v1/attendees/import (EXP-20): a CSV with the header `name,kind,company,email`. Every row is checked first;
 * one bad row refuses the whole file with `invalid` naming each row and field ("csv.row.2.name": "no name"), so a
 * file is never half imported. A clean file adds every row.
 */
export async function importAttendees(ctx: UseCaseContext, body: z.infer<typeof ImportBody>): Promise<{ items: unknown[] }> {
  const session = sessionOf(ctx);
  const home = [...session.entityIds].sort()[0];
  if (home === undefined) throw new ApiFailure("not_allowed", "this person has no entity");
  const lines = body.csv.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim().length > 0);
  const head = cells(lines[0] ?? "").map((h) => h.trim().toLowerCase());
  if (head.join(",") !== HEADER.join(",")) throw new ApiFailure("invalid", "the header is name,kind,company,email", { fields: [{ path: "csv.header", problem: "not name,kind,company,email" }] });
  const rows: AttendeeIn[] = [];
  const fields: Array<{ path: string; problem: string }> = [];
  for (const [i, line] of lines.slice(1).entries()) {
    const [name, kind, company, email] = cells(line).map((c) => c.trim());
    const r = AttendeeIn.safeParse({ name: name ?? "", kind: kind ?? "", company: company || null, email: email || null });
    if (r.success) rows.push(r.data);
    else for (const issue of r.error.issues) fields.push({ path: `csv.row.${i + 1}.${issue.path.join(".")}`, problem: issue.message });
  }
  if (fields.length > 0) throw new ApiFailure("invalid", `${new Set(fields.map((f) => f.path.split(".")[2])).size} row(s) of the file are refused; nothing was imported`, { fields });
  const items = await withTransaction(dbOf(ctx), async (c) => {
    const out: unknown[] = [];
    for (const a of rows) out.push(await insertAttendee(c, { organisationId: session.organisationId, entityId: home }, a));
    return out;
  });
  return { items };
}
