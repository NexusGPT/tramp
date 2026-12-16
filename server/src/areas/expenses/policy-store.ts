import type { Db } from "./db.js";
import { instant } from "./load.js";
import type { StoredRule } from "./rules.js";

/** One version of an entity's expense policy with its rules and passages (expenses.md section 5). */
export interface PolicyVersion {
  id: string;
  number: number;
  state: "draft" | "published" | "retired";
  publishedBy: string | null;
  publishedAt: string | null;
  rules: StoredRule[];
  passages: Passage[];
}
export interface Passage {
  id: string;
  number: string;
  text: string;
  audience: "employees" | "reviewers";
  position: number;
}

type Which = "published" | "draft" | number;

/** The published version, the open draft, or one version by number; null when there is none. */
export async function loadVersion(db: Db, organisationId: string, entityId: string, which: Which): Promise<PolicyVersion | null> {
  const where = typeof which === "number" ? "number = $3" : "state = $3";
  const v = await db.query<Omit<PolicyVersion, "rules" | "passages">>(
    `SELECT id, number::int AS number, state, published_by AS "publishedBy", ${instant("published_at")} AS "publishedAt"
     FROM policy_version WHERE organisation_id = $1 AND entity_id = $2 AND ${where} ORDER BY number DESC LIMIT 1`,
    [organisationId, entityId, which],
  );
  const head = v.rows[0];
  if (head === undefined) return null;
  const rules = await db.query<StoredRule>(
    `SELECT id, kind, applies_to AS "appliesTo", sentence, conditions, effect, outcome, notify_person_id AS "notifyPersonId"
     FROM policy_rule WHERE policy_version_id = $1 AND organisation_id = $2 ORDER BY id`,
    [head.id, organisationId],
  );
  const passages = await db.query<Passage>(
    `SELECT id, number, text, audience, position::int AS position FROM policy_passage WHERE policy_version_id = $1 AND organisation_id = $2 ORDER BY position, id`,
    [head.id, organisationId],
  );
  return { ...head, rules: rules.rows, passages: passages.rows };
}

/**
 * The policy text as passages: each non-empty line is one passage; a line that starts with a number ("3.2 hotel: at
 * most €180 a night") keeps that number, any other takes its position. Hidden notes are passages for reviewers.
 */
export function passagesOf(text: string | null, audience: Passage["audience"], start: number): Array<Omit<Passage, "id">> {
  if (text === null) return [];
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line, i) => {
      const m = /^(\d+(?:\.\d+)*)\s+(.+)$/.exec(line);
      return { number: m?.[1] ?? String(start + i + 1), text: m?.[2] ?? line, audience, position: start + i };
    });
}

/** The version a reader is shown: reviewers' notes only to a person who may manage the policy or review. */
export function versionView(v: PolicyVersion | null, withNotes: boolean): unknown {
  if (v === null) return null;
  return { ...v, passages: v.passages.filter((p) => withNotes || p.audience === "employees") };
}
