import type pg from "pg";
import { brusselsDateTime } from "../../../ports/clock.js";

/**
 * `dev_task` (5.10), `app_listing` and `app_suggestion` (5.11), tables of 0003.
 */
type Db = Pick<pg.Pool | pg.PoolClient, "query">;

export interface DevTask { id: string; organisationId: string; kind: string; state: "queued" | "running" | "succeeded" | "failed"; rows: unknown; createdAt: string | null; endedAt: string | null }

export async function getTask(db: Db, organisationId: string, id: string): Promise<DevTask | null> {
  const r = (
    await db.query<{ id: string; organisation_id: string; kind: string; state: DevTask["state"]; rows: unknown; created_at: Date | null; ended_at: Date | null }>(
      `SELECT id, organisation_id, kind, state, rows, created_at, ended_at FROM dev_task WHERE organisation_id = $1 AND id = $2`,
      [organisationId, id],
    )
  ).rows[0];
  if (!r) return null;
  return { id: r.id, organisationId: r.organisation_id, kind: r.kind, state: r.state, rows: r.rows, createdAt: r.created_at && brusselsDateTime(r.created_at), endedAt: r.ended_at && brusselsDateTime(r.ended_at) };
}

export interface Listing {
  id: string; organisationId: string; appId: string; stage: "build" | "production" | "beta" | "listing" | "listed"; category: string | null;
  description: string | null; priceText: string | null; securityProof: string[]; securityPolicyUrl: string | null; securityContactEmail: string | null;
}

/** One listing per app: replaced whole on each save (the screen sends the whole application). */
export async function saveListing(db: Db, l: Listing): Promise<Listing> {
  await db.query(`DELETE FROM app_listing WHERE organisation_id = $1 AND app_id = $2`, [l.organisationId, l.appId]);
  await db.query(
    `INSERT INTO app_listing (id, organisation_id, app_id, stage, category, description, price_text, security_proof, security_policy_url, security_contact_email)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [l.id, l.organisationId, l.appId, l.stage, l.category, l.description, l.priceText, l.securityProof, l.securityPolicyUrl, l.securityContactEmail],
  );
  return l;
}

export interface Suggestion { id: string; organisationId: string; personId: string; name: string; url: string | null; why: string | null; createdAt: string }

export async function insertSuggestion(db: Db, s: Suggestion): Promise<Suggestion> {
  await db.query(`INSERT INTO app_suggestion (id, organisation_id, person_id, name, url, why, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [
    s.id, s.organisationId, s.personId, s.name, s.url, s.why, s.createdAt,
  ]);
  return s;
}
