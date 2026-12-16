import { isRecord, type Result } from "./platform.js";
import { call, type NexusCallError, type NexusClientConfig } from "./execute.js";

/** The org's custom tools whose name matches `search` (GET /external-tools?search=). */
export async function findExternalTools(config: NexusClientConfig, search: string): Promise<Result<Array<{ id: string; name: string }>, NexusCallError>> {
  const answer = await call(config, "GET", `/external-tools?search=${encodeURIComponent(search)}&limit=20`, undefined);
  if (!answer.ok) return answer;
  let rows: unknown = answer.value;
  if (isRecord(rows) && "data" in rows) rows = rows.data;
  if (isRecord(rows) && "items" in rows) rows = rows.items;
  if (!Array.isArray(rows)) return { ok: false, error: { kind: "nexus", status: null, message: "tool list: no list in the answer" } };
  const tools: Array<{ id: string; name: string }> = [];
  for (const row of rows) {
    if (isRecord(row) && typeof row.id === "string" && typeof row.name === "string") tools.push({ id: row.id, name: row.name });
  }
  return { ok: true, value: tools };
}
