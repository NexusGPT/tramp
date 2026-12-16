/**
 * The portal session behind a call (audience `portal`). The core leaves portal routes to their handler
 * (server/src/core/hooks.ts: "checks its own token in its handler"), so every portal route starts here: no token, a
 * person's token, a revoked, expired or unknown one → 401 signed_out. A session reaches the suppliers it was opened
 * for (portal_session.supplier_ids) AND that its portal people still hold now: a supplier taken off a portal person
 * stops at once, and one added later waits for the next sign-in.
 */
import type { FastifyRequest } from "fastify";
import { dbOf, notFound } from "../../../core/index.js";
import { bearerToken } from "../../../core/session.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { portalPeopleOf } from "../adapters/portal-people.js";
import type { PortalPerson } from "../adapters/portal-people.js";
import { sessionOfToken } from "../adapters/portal-tokens.js";

export interface PortalAccess {
  email: string;
  people: PortalPerson[];
}

/** The supplier a call acts for, with the portal person and organisation it belongs to. */
export interface ActingSupplier {
  supplierId: string;
  portalPersonId: string;
  organisationId: string;
}

export async function portalAccessOf(ctx: UseCaseContext, request: FastifyRequest): Promise<PortalAccess> {
  const token = bearerToken(request.headers.authorization);
  if (token === null) throw new ApiFailure("signed_out", "no portal session: send Authorization: Bearer <portal token>");
  const db = dbOf(ctx);
  const session = await sessionOfToken(db.pool, token, new Date(ctx.ports.clock.now()));
  if (session === null) throw new ApiFailure("signed_out", "the portal session is unknown, revoked or expired");
  const people = (await portalPeopleOf(db.pool, session.email))
    .filter((p) => session.portalPersonIds.includes(p.id))
    .map((p) => ({ ...p, supplierIds: p.supplierIds.filter((id) => session.supplierIds.includes(id)) }));
  if (people.every((p) => p.supplierIds.length === 0)) throw new ApiFailure("signed_out", "this portal session speaks for no supplier any more");
  return { email: session.email, people };
}

/** The supplier `supplierId` when this session speaks for it; any other id answers 404 as a missing record would. */
export function actingFor(access: PortalAccess, supplierId: string): ActingSupplier {
  for (const p of access.people) {
    if (p.supplierIds.includes(supplierId)) return { supplierId, portalPersonId: p.id, organisationId: p.organisationId };
  }
  throw notFound();
}

/** The supplier named, or the session's only supplier when none is named; two or more and none named → invalid. */
export function actingForNamedOrOnly(access: PortalAccess, supplierId: string | undefined): ActingSupplier {
  if (supplierId !== undefined) return actingFor(access, supplierId);
  const all = access.people.flatMap((p) => p.supplierIds);
  if (all.length !== 1) throw new ApiFailure("invalid", "this portal session speaks for several suppliers: name the supplierId", { fields: [{ path: "/supplierId", problem: "required" }] });
  return actingFor(access, all[0]!);
}

/** Every supplier id this session speaks for. */
export function supplierIdsOf(access: PortalAccess): string[] {
  return access.people.flatMap((p) => p.supplierIds);
}
