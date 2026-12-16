import { z } from "zod";
import type { RemoteCompany } from "../../../adapters/accounting/port.js";
import { dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { companyTakenBy, connectionIn, connectionsOf, disconnect, linkOf, setCompany } from "../adapters/connection-store.js";
import type { AccountingConnection } from "../adapters/connection-store.js";
import { DIRECT_PROVIDERS } from "../domain/providers.js";
import { accountingPortOf } from "../port-of.js";
import { foundOr404 } from "./items.js";
import { parse } from "./parse.js";
import { refreshConnection } from "./refresh-connection.js";
import type { ListsRead } from "./refresh-connection.js";

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Rows of 4.1, never a secret (SYNC-HR-07). A linked direct connection with no company yet carries the companies the
 * software offers (SYNC-01: "lists 3 companies to pick from"); a software that does not answer gives `companiesError`.
 */
export async function listAccountingConnections(ctx: UseCaseContext, rawQuery: unknown): Promise<{ items: Array<AccountingConnection & { companies?: RemoteCompany[]; companiesError?: string }> }> {
  const session = sessionOf(ctx);
  const q = parse(z.object({ entityId: z.string().optional() }).strict(), rawQuery ?? {});
  const db = dbOf(ctx).pool;
  const items = [];
  for (const c of await connectionsOf(db, session.organisationId, q.entityId ? [q.entityId] : session.entityIds)) {
    if (c.remoteCompanyId !== null || c.state !== "linked" || !DIRECT_PROVIDERS.has(c.provider)) {
      items.push(c);
      continue;
    }
    try {
      items.push({ ...c, companies: await accountingPortOf(ctx.ports).listCompanies(await linkOf(db, c)) });
    } catch (error) {
      items.push({ ...c, companiesError: messageOf(error) });
    }
  }
  return { items };
}

export const PickCompanyBody = z.object({ remoteCompanyId: z.string().trim().min(1).max(100) }).strict();

/** Links the entity to one company of the software (SYNC-13), then reads its chart: "412 accounts read" (SYNC-01). */
export async function pickAccountingCompany(ctx: UseCaseContext, connectionId: string, rawBody: unknown): Promise<{ id: string; connection: AccountingConnection; lists: ListsRead }> {
  const session = sessionOf(ctx);
  const body = parse(PickCompanyBody, rawBody);
  const db = dbOf(ctx);
  const conn = foundOr404(await connectionIn(db.pool, session.organisationId, session.entityIds, connectionId));
  if (!DIRECT_PROVIDERS.has(conn.provider) || conn.state !== "linked") throw new ApiFailure("invalid", `a ${conn.provider} connection in state ${conn.state} has no company to pick`);
  const port = accountingPortOf(ctx.ports);
  const companies = await port.listCompanies(await linkOf(db.pool, conn)).catch((e: unknown) => {
    throw new ApiFailure("upstream_down", `the software did not answer: ${messageOf(e)}`);
  });
  if (!companies.some((c) => c.remoteId === body.remoteCompanyId)) {
    throw new ApiFailure("invalid", `the software has no company ${body.remoteCompanyId}`, { fields: [{ path: "remoteCompanyId", problem: "not a company of this software" }] });
  }
  const other = await companyTakenBy(db.pool, conn, body.remoteCompanyId);
  if (other !== null) throw new ApiFailure("conflict", "another entity already books into this company");
  await setCompany(db.pool, conn.id, body.remoteCompanyId);
  const picked = { ...conn, remoteCompanyId: body.remoteCompanyId };
  const lists = await refreshConnection(db, port, picked, ctx.ports.clock.now(), session.organisationId);
  return { id: conn.id, connection: foundOr404(await connectionIn(db.pool, session.organisationId, session.entityIds, conn.id)), lists };
}

/** Refresh fields (SYNC-03): chart and supplier edits now, as the hourly job does. */
export async function refreshAccountingFields(ctx: UseCaseContext, connectionId: string): Promise<{ id: string; lists: ListsRead }> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const conn = foundOr404(await connectionIn(db.pool, session.organisationId, session.entityIds, connectionId));
  if (!DIRECT_PROVIDERS.has(conn.provider) || conn.state !== "linked") throw new ApiFailure("invalid", `a ${conn.provider} connection in state ${conn.state} cannot be refreshed`);
  return { id: conn.id, lists: await refreshConnection(db, accountingPortOf(ctx.ports), conn, ctx.ports.clock.now(), session.organisationId) };
}

export const DisconnectBody = z.object({ confirmName: z.string() }).strict();

/** Disconnect (the shared request, kind accounting): asks for the entity's name; erases the secret; history stays. */
export async function disconnectConnection(ctx: UseCaseContext, connectionId: string, rawBody: unknown): Promise<AccountingConnection> {
  const session = sessionOf(ctx);
  const body = parse(DisconnectBody, rawBody ?? {});
  const db = dbOf(ctx).pool;
  const conn = foundOr404(await connectionIn(db, session.organisationId, session.entityIds, connectionId));
  const entity = await db.query(`SELECT name FROM entity WHERE id = $1`, [conn.entityId]);
  if (body.confirmName.trim() !== String(entity.rows[0]?.name ?? "")) {
    throw new ApiFailure("invalid", "type the entity's name to disconnect", { fields: [{ path: "confirmName", problem: "differs from the entity's name" }] });
  }
  await disconnect(db, conn.id, session.personId, ctx.ports.clock.now());
  return foundOr404(await connectionIn(db, session.organisationId, session.entityIds, conn.id));
}
