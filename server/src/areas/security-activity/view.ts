import { kindOf } from "./kinds.js";
import type { RecordFacts } from "./records.js";

/**
 * One Activity row as W6 shows it (security-roles.md section 4): time, actor (person or tramp), kind in words, the
 * record with its name, its entity, the affected person, and whether the actor acted on an item they created.
 */
export interface EventRow {
  id: string;
  person_id: string | null;
  action: string;
  record_id: string;
  at: string;
  detail: Record<string, unknown>;
  own_item: boolean;
}

export interface EventView {
  id: string;
  at: string;
  kind: string;
  words: string;
  action: string;
  /** The sentence of the row: "Camille Lefèvre approved bill Delvaux Transport & Logistique BVBA". */
  text: string;
  actor: { type: "person" | "tramp"; id: string | null; name: string | null };
  record: { id: string; type: string | null; label: string | null };
  entity: { id: string; name: string } | null;
  affectedPerson: { id: string; name: string } | null;
  ownItem: boolean;
  method: string | null;
  place: string | null;
}

const text = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

/** The actor created the record: its table's creator column when it has one, else the actor wrote its first log row. */
export function ownItemOf(row: EventRow, facts: RecordFacts | undefined): boolean {
  if (row.person_id === null) return false;
  const creator = facts?.creatorId ?? null;
  return creator !== null ? creator === row.person_id : row.own_item;
}

export function viewOf(row: EventRow, facts: RecordFacts | undefined, names: ReadonlyMap<string, string>): EventView {
  const k = kindOf(row.action);
  const actorName = row.person_id === null ? null : names.get(row.person_id) ?? null;
  const entityId = facts?.entityId ?? null;
  const affectedId = facts?.type === "person" ? row.record_id : text(row.detail.affectedPersonId);
  const label = facts?.label ?? null;
  return {
    id: row.id,
    at: row.at,
    kind: k.kind,
    words: k.words,
    action: row.action,
    text: `${actorName ?? "tramp"} ${k.words} ${label ?? row.record_id}`,
    actor: { type: row.person_id === null ? "tramp" : "person", id: row.person_id, name: actorName },
    record: { id: row.record_id, type: facts?.type ?? null, label },
    entity: entityId === null ? null : { id: entityId, name: names.get(entityId) ?? entityId },
    affectedPerson: affectedId === null ? null : { id: affectedId, name: names.get(affectedId) ?? affectedId },
    ownItem: ownItemOf(row, facts),
    method: text(row.detail.method),
    place: text(row.detail.place),
  };
}

/** Keys whose values are secrets (security-roles.md R16, R17): shown as their last 4 characters only. */
const SECRET_KEY = /(secret|token|password|passcode|api_?key|private|otp|code_hash)/i;

export function masked(value: unknown, key = ""): unknown {
  if (SECRET_KEY.test(key)) return typeof value === "string" && value.length > 0 ? `…${value.slice(-4)}` : null;
  if (Array.isArray(value)) return value.map((v) => masked(v));
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, masked(v, k)]));
  return value;
}

/** What q searches: the row as shown (sentence, kind, record, entity, affected person) and its MASKED detail. */
export function searchTextOf(view: EventView, detail: Record<string, unknown>): string {
  const parts = [view.text, view.kind, view.record.id, view.entity?.name ?? "", view.affectedPerson?.name ?? "", JSON.stringify(masked(detail))];
  return parts.join(" ").toLowerCase();
}

/** The ids a page of rows needs named: actors, entities and affected people. */
export function idsToName(rows: readonly EventRow[], facts: ReadonlyMap<string, RecordFacts>): string[] {
  const ids: string[] = [];
  for (const r of rows) {
    if (r.person_id !== null) ids.push(r.person_id);
    const f = facts.get(r.record_id);
    if (f?.entityId) ids.push(f.entityId);
    if (f?.type === "person") ids.push(r.record_id);
    const affected = text(r.detail.affectedPersonId);
    if (affected !== null) ids.push(affected);
  }
  return ids;
}
