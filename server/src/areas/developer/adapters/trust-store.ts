import type pg from "pg";
import { brusselsDateTime } from "../../../ports/clock.js";

/** `trusted_issuer` and `verified_domain` (developer-platform.md 5.8), tables of 0003. Every statement names the organisation. */
type Db = Pick<pg.Pool | pg.PoolClient, "query">;
const at = (d: Date | null): string | null => (d === null ? null : brusselsDateTime(d));

export interface Issuer { id: string; organisationId: string; issuerUrl: string; kind: "claude" | "okta" | "other"; audience: string | null; addedBy: string; state: "enabled" | "disabled"; addedAt: string }
export interface Domain { id: string; organisationId: string; domain: string; txtValue: string; state: "waiting" | "verified"; verifiedAt: string | null; checkedAt: string | null }

const ISSUER = "id, organisation_id, issuer_url, kind, audience, added_by, state, added_at";
const DOMAIN = "id, organisation_id, domain, txt_value, state, verified_at, checked_at";
type IssuerRaw = { id: string; organisation_id: string; issuer_url: string; kind: Issuer["kind"]; audience: string | null; added_by: string; state: Issuer["state"]; added_at: Date };
type DomainRaw = { id: string; organisation_id: string; domain: string; txt_value: string; state: Domain["state"]; verified_at: Date | null; checked_at: Date | null };

const issuerOf = (r: IssuerRaw): Issuer => ({ id: r.id, organisationId: r.organisation_id, issuerUrl: r.issuer_url, kind: r.kind, audience: r.audience, addedBy: r.added_by, state: r.state, addedAt: brusselsDateTime(r.added_at) });
const domainOf = (r: DomainRaw): Domain => ({ id: r.id, organisationId: r.organisation_id, domain: r.domain, txtValue: r.txt_value, state: r.state, verifiedAt: at(r.verified_at), checkedAt: at(r.checked_at) });

export async function listIssuers(db: Db, organisationId: string): Promise<Issuer[]> {
  return (await db.query<IssuerRaw>(`SELECT ${ISSUER} FROM trusted_issuer WHERE organisation_id = $1 ORDER BY added_at, id`, [organisationId])).rows.map(issuerOf);
}

export async function insertIssuer(db: Db, i: Issuer): Promise<Issuer> {
  const res = await db.query<IssuerRaw>(`INSERT INTO trusted_issuer (${ISSUER}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${ISSUER}`, [
    i.id, i.organisationId, i.issuerUrl, i.kind, i.audience, i.addedBy, i.state, i.addedAt,
  ]);
  return issuerOf(res.rows[0] as IssuerRaw);
}

export async function deleteIssuer(db: Db, organisationId: string, id: string): Promise<boolean> {
  return ((await db.query(`DELETE FROM trusted_issuer WHERE organisation_id = $1 AND id = $2`, [organisationId, id])).rowCount ?? 0) === 1;
}

export async function issuerInOrganisation(db: Db, organisationId: string, id: string): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM trusted_issuer WHERE organisation_id = $1 AND id = $2`, [organisationId, id])).rowCount === 1;
}

export async function insertDomain(db: Db, d: Domain): Promise<Domain> {
  const res = await db.query<DomainRaw>(`INSERT INTO verified_domain (${DOMAIN}) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${DOMAIN}`, [
    d.id, d.organisationId, d.domain, d.txtValue, d.state, d.verifiedAt, d.checkedAt,
  ]);
  return domainOf(res.rows[0] as DomainRaw);
}

export async function getDomain(db: Db, organisationId: string, id: string): Promise<Domain | null> {
  const r = (await db.query<DomainRaw>(`SELECT ${DOMAIN} FROM verified_domain WHERE organisation_id = $1 AND id = $2`, [organisationId, id])).rows[0];
  return r ? domainOf(r) : null;
}

export async function domainByName(db: Db, organisationId: string, domain: string): Promise<Domain | null> {
  const r = (await db.query<DomainRaw>(`SELECT ${DOMAIN} FROM verified_domain WHERE organisation_id = $1 AND domain = $2`, [organisationId, domain])).rows[0];
  return r ? domainOf(r) : null;
}

export async function saveDomainCheck(db: Db, d: Pick<Domain, "organisationId" | "id" | "state" | "verifiedAt" | "checkedAt">): Promise<Domain> {
  const res = await db.query<DomainRaw>(
    `UPDATE verified_domain SET state = $3, verified_at = $4, checked_at = $5 WHERE organisation_id = $1 AND id = $2 RETURNING ${DOMAIN}`,
    [d.organisationId, d.id, d.state, d.verifiedAt, d.checkedAt],
  );
  return domainOf(res.rows[0] as DomainRaw);
}

/** True when the organisation has verified at least one domain (section 4.5: Enable is off until then). */
export async function hasVerifiedDomain(db: Db, organisationId: string): Promise<boolean> {
  return (await db.query(`SELECT 1 FROM verified_domain WHERE organisation_id = $1 AND state = 'verified' LIMIT 1`, [organisationId])).rowCount === 1;
}
