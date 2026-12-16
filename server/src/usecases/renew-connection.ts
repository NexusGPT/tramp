import { BankAccount } from "@tramp/contracts";
import type { SettingsApi } from "@tramp/contracts";
import type pg from "pg";
import type { z } from "zod";
import { dbOf, newId, notFound, sessionOf, withTransaction } from "../core/index.js";
import { ApiFailure, connectionKindOf } from "../ports/index.js";
import type { RouteInput, ServerEnv, Session, UseCaseContext } from "../ports/index.js";
import { BANK_CONSENT_DAYS, linksOf } from "./list-connections.js";

type ConnectionResponse = z.infer<typeof SettingsApi.ConnectionResponse>;
type StartBody = z.infer<typeof SettingsApi.V1StartConnectionBody>;

const BANK_PROVIDERS = new Set(["belfius", "bnp_paribas_fortis", "kbc", "ing"]);

/**
 * Opening a bank's or a mailbox's consent page needs a platform call no port offers yet (server/src/ports has no
 * consent method; the MyBanx file holds no renew call). With the FAKE bank (TRAMP_BANK_MODE=fake, every demo and
 * test copy) a link is simulated: it connects at once, no consent page, and no platform credential (so a live
 * call on it still refuses). Any other copy is refused with not_built until that port exists.
 */
function requireSimulatedLinks(env: ServerEnv, what: string): void {
  if (env.TRAMP_BANK_MODE !== "fake") throw new ApiFailure("not_built", `${what}: no platform call opens a consent page yet (bank mode ${env.TRAMP_BANK_MODE})`);
}

/** 'BE68 7700 0000 5530' → 'BE68 •••• 5530', the label the drawn Connections screen shows. */
export function maskIban(iban: string): string {
  const compact = iban.replace(/\s+/g, "");
  return `${compact.slice(0, 4)} •••• ${compact.slice(-4)}`;
}

async function answer(client: pg.PoolClient, session: Session, today: string, connectionId: string): Promise<ConnectionResponse> {
  const link = (await linksOf(client, session, today, connectionId))[0];
  if (!link) throw notFound();
  return { connection: link.view, authorise: null };
}

/** The link this start fills: the bank account of that bank, or the entity's mailbox. */
async function targetOf(client: pg.PoolClient, session: Session, b: StartBody): Promise<{ iban: string | null; label: string }> {
  const entity = (
    await client.query<{ mailbox: string | null; bank_accounts: unknown }>(`SELECT mailbox, bank_accounts FROM entity WHERE id = $1 AND organisation_id = $2 AND id = ANY($3::text[])`, [
      b.entityId,
      session.organisationId,
      session.entityIds,
    ])
  ).rows[0];
  if (!entity) throw notFound();
  if (b.kind === "mailbox") {
    if (BANK_PROVIDERS.has(b.provider)) throw new ApiFailure("invalid", "a mailbox link needs gmail or outlook", { fields: [{ path: "provider", problem: "not a mailbox provider" }] });
    if (entity.mailbox === null) throw new ApiFailure("invalid", "this entity has no mailbox address", { fields: [{ path: "entityId", problem: "no mailbox" }] });
    return { iban: null, label: `${entity.mailbox.split("@")[0] ?? ""}@` };
  }
  if (!BANK_PROVIDERS.has(b.provider)) throw new ApiFailure("invalid", "a bank link needs a bank", { fields: [{ path: "provider", problem: "not a bank" }] });
  const account = BankAccount.array().parse(entity.bank_accounts).find((a) => a.bank === b.provider);
  if (!account) throw new ApiFailure("invalid", `this entity has no ${b.provider} account`, { fields: [{ path: "provider", problem: "no account at this bank" }] });
  return { iban: account.iban, label: maskIban(account.iban) };
}

/** POST /v1/connections: Start a bank or mailbox link for an entity. A link that exists already is connected again. */
export async function startConnection(ctx: UseCaseContext, input: RouteInput<undefined, undefined, AnyStart>): Promise<ConnectionResponse> {
  const b = input.body;
  // a version 2 kind goes to the part that owns it (ports/v2 registerConnectionKind); 501 until one is registered
  if (!isV1Start(b)) return startOwnedKind(ctx, b);
  requireSimulatedLinks(ctx.env, "startConnection");
  const session = sessionOf(ctx);
  const today = ctx.ports.clock.today();
  return withTransaction(dbOf(ctx), async (client) => {
    const target = await targetOf(client, session, b);
    const endsOn = b.kind === "bank" ? today : null;
    const days = b.kind === "bank" ? BANK_CONSENT_DAYS : null;
    const found = await client.query<{ id: string }>(
      `SELECT id FROM connection WHERE entity_id = $1 AND entity_id = ANY($5::text[]) AND kind = $2 AND provider = $3 AND bank_account_iban IS NOT DISTINCT FROM $4
       ORDER BY id LIMIT 1 FOR UPDATE`,
      [b.entityId, b.kind, b.provider, target.iban, session.entityIds],
    );
    const id = found.rows[0]?.id ?? newId("connection");
    await client.query(
      `INSERT INTO connection (id, entity_id, kind, provider, state, access_ends_on, label, bank_account_iban)
       VALUES ($1, $2, $3, $4, 'connected', $5::date + $6::int, $7, $8)
       ON CONFLICT (id) DO UPDATE SET state = 'connected', access_ends_on = EXCLUDED.access_ends_on, label = EXCLUDED.label`,
      [id, b.entityId, b.kind, b.provider, endsOn, days, target.label, target.iban],
    );
    return answer(client, session, today, id);
  });
}

type AnyStart = z.infer<typeof SettingsApi.StartConnectionBody>;
const isV1Start = (b: AnyStart): b is StartBody => b.kind === "bank" || b.kind === "mailbox";

async function startOwnedKind(ctx: UseCaseContext, b: Exclude<AnyStart, StartBody>): Promise<ConnectionResponse> {
  const handler = connectionKindOf(b.kind);
  if (handler === undefined) throw new ApiFailure("not_built", `starting a ${b.kind} connection is not built yet (no part registered the kind)`);
  return handler.start(ctx, b);
}

/** POST /v1/connections/{connectionId}/renew: Renew a link before its consent ends (bank links: 90 days from today). */
export async function renewConnection(ctx: UseCaseContext, input: RouteInput<z.infer<typeof SettingsApi.ConnectionParams>, undefined, undefined>): Promise<ConnectionResponse> {
  requireSimulatedLinks(ctx.env, "renewConnection");
  const session = sessionOf(ctx);
  const today = ctx.ports.clock.today();
  return withTransaction(dbOf(ctx), async (client) => {
    const kind = (await client.query<{ kind: string }>(`SELECT kind FROM connection WHERE id = $1 AND entity_id = ANY($2::text[]) FOR UPDATE`, [input.params.connectionId, session.entityIds]))
      .rows[0]?.kind;
    if (kind === undefined) throw notFound();
    if (kind !== "bank") throw new ApiFailure("invalid", "a mailbox link has no consent end to renew; start it again", { fields: [{ path: "connectionId", problem: "not a bank link" }] });
    await client.query(`UPDATE connection SET state = 'connected', access_ends_on = $3::date + $4::int WHERE id = $1 AND entity_id = ANY($2::text[])`, [
      input.params.connectionId,
      session.entityIds,
      today,
      BANK_CONSENT_DAYS,
    ]);
    return answer(client, session, today, input.params.connectionId);
  });
}
