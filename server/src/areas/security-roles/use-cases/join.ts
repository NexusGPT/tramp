import { dbOf } from "../../../core/context.js";
import { withTransaction } from "../../../core/database.js";
import { appendEvent } from "../../../core/event-log.js";
import { newId } from "../../../core/ids.js";
import { notFound } from "../../../core/scope.js";
import type { UseCaseContext } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { connectionReturnOf } from "../../../ports/v2/connection-returns.js";
import { bodyOf, email, text } from "../input.js";
import { writePersonColumns, writeScope } from "../stores/people.js";
import { getRole } from "../stores/roles.js";
import { INVITE_EXPIRY_DAYS, sendInviteMail } from "./invite-mail.js";
import { TOKEN, sha256 } from "./invite-links.js";

/**
 * GET and POST /v1/join/{token} (open routes: no session; the token is the right). An unknown, rotated or deleted
 * token answers 404 exactly like a missing one. Joining makes an INVITED person with the link's presets and sends the
 * sign-in code (local mail sink in every build and test); the person is active at their first sign-in (R8).
 */
interface Link { id: string; organisation_id: string; role_id: string | null; department_id: string | null; location_id: string | null; reports_to: string | null; entity_ids: string[]; organisation_name: string }

async function linkOf(ctx: UseCaseContext, token: string): Promise<Link> {
  if (!TOKEN.test(token)) throw notFound();
  const row = (await dbOf(ctx).pool.query<Link>(
    `SELECT l.id, l.organisation_id, l.role_id, l.department_id, l.location_id, l.reports_to, l.entity_ids, o.name AS organisation_name
     FROM invite_link l JOIN organisation o ON o.id = l.organisation_id WHERE l.token_sha256 = $1 AND l.state = 'active'`,
    [sha256(token)],
  )).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

export async function getJoin(ctx: UseCaseContext, token: string): Promise<{ organisationName: string; roleName: string | null }> {
  const link = await linkOf(ctx, token);
  const role = link.role_id === null ? null : await getRole(dbOf(ctx).pool, link.organisation_id, link.role_id);
  return { organisationName: link.organisation_name, roleName: role?.name ?? null };
}

/** POST /v1/join/{token}: `{ email, name }`. An email already in the organisation answers conflict (SEC-41). */
export async function join(ctx: UseCaseContext, token: string, raw: unknown): Promise<{ personId: string; state: "invited" }> {
  const link = await linkOf(ctx, token);
  const b = bodyOf(raw);
  const [address, name] = [email(b, "email"), text(b, "name", { max: 120 })];
  const db = dbOf(ctx);
  const cols: Record<string, unknown> = {};
  if (link.role_id !== null) cols.base_role_id = link.role_id;
  if (link.department_id !== null) cols.department_id = link.department_id;
  if (link.location_id !== null) cols.location_id = link.location_id;
  if (link.reports_to !== null) cols.reports_to = link.reports_to;
  const personId = await withTransaction(db, async (client) => {
    const taken = await client.query(`SELECT 1 FROM person WHERE organisation_id = $1 AND lower(email) = lower($2) AND status <> 'removed'`, [link.organisation_id, address]);
    if ((taken.rowCount ?? 0) > 0) throw new ApiFailure("conflict", "this email is already in the organisation");
    const id = newId("person");
    await client.query(
      `INSERT INTO person (id, organisation_id, name, role, whole_organisation, email, status, created_at, invite_expires_at)
       VALUES ($1, $2, $3, 'member', true, $4, 'invited', $5, $5::timestamptz + make_interval(days => $6))`,
      [id, link.organisation_id, name, address, ctx.ports.clock.now(), INVITE_EXPIRY_DAYS],
    );
    await writeScope(client, link.organisation_id, id, link.entity_ids.length === 0 ? null : link.entity_ids);
    await writePersonColumns(client, link.organisation_id, id, cols);
    return id;
  });
  await sendInviteMail(db, ctx.ports, link.organisation_id, address);
  // An open write: the core files no row without a session, so the join files its own (the joining person acts).
  await appendEvent(db, { organisationId: link.organisation_id, personId, action: "join", recordId: personId, at: ctx.ports.clock.now() });
  return { personId, state: "invited" };
}

/**
 * GET /v1/connections/return/{provider} (open): the return of a provider's consent screen "finishes the link"
 * (security-roles.md:552). The part that started the consent registered the provider's handler
 * (ports/v2 registerConnectionReturn; svc-sync: quickbooks_online); it gets the four query fields as given and checks
 * its own signed state. No handler: 404 like any unknown request.
 */
export async function connectionReturn(ctx: UseCaseContext, provider: string, query: unknown): Promise<unknown> {
  const handler = connectionReturnOf(provider);
  if (handler === undefined) throw notFound();
  const q = (query ?? {}) as Record<string, unknown>;
  const field = (k: string): string | null => (typeof q[k] === "string" ? (q[k] as string) : null);
  return handler({ provider, code: field("code"), state: field("state"), realmId: field("realmId"), ctx });
}
