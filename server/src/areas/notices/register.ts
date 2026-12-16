import { openDatabase, type CoreDatabase } from "../../core/index.js";
import { ApiFailure, type Ports, type ServerEnv } from "../../ports/index.js";
import { registerAreaPort, registerScopeResolver, type ScopeResolver } from "../../ports/v2/index.js";
import { sendNotice } from "./usecases/send-notice.js";

/**
 * The seams this part plugs into (server/src/ports/v2): the `notices` area port every other area calls, and the
 * scope resolvers of its path ids. Registered once per process; the latest route-file load sets the service's
 * env and ports. The route registrar hands no database to a route file, so the port opens the area's own pool on
 * first use (core seam: a `db` on the registrar would let it share the service's pool).
 */
let current: { env: ServerEnv; ports: Ports; db?: CoreDatabase | null } | null = null;
let pool: { url: string | undefined; db: CoreDatabase | null } | null = null;
let registered = false;

export function areaDatabase(): CoreDatabase {
  if (current === null) throw new ApiFailure("internal", "the notices area is not loaded");
  // The service's own pool when the registrar hands it (core seam, 16 Dec); else the area opens one.
  if (current.db) return current.db;
  if (pool === null || pool.url !== current.env.TRAMP_DATABASE_URL) {
    void pool?.db?.close();
    pool = { url: current.env.TRAMP_DATABASE_URL, db: openDatabase(current.env, (m, e) => console.error(m, e)) };
  }
  if (pool.db === null) throw new ApiFailure("internal", "this copy of tramp has no database: set TRAMP_DATABASE_URL");
  return pool.db;
}
/** The link settings of the loaded service, for the jobs (a job context carries no env). */
export function areaLinkEnv(): Pick<ServerEnv, "TRAMP_FILES_LINK_SECRET" | "TRAMP_PUBLIC_URL"> {
  return current === null ? {} : { TRAMP_FILES_LINK_SECRET: current.env.TRAMP_FILES_LINK_SECRET, TRAMP_PUBLIC_URL: current.env.TRAMP_PUBLIC_URL };
}
export async function closeAreaDatabase(): Promise<void> {
  await pool?.db?.close();
  pool = null;
}

/** notice_delivery ids: in scope when the delivery's notice is the organisation's and its entity in the session's scope. */
const isDatabase = (d: unknown): d is CoreDatabase => typeof d === "object" && d !== null && "pool" in d;
const deliveryInScope: ScopeResolver = async ({ id, session, db }) => {
  if (!isDatabase(db)) return false;
  const r = await db.pool.query<{ entity_id: string | null }>(
    `SELECT n.entity_id FROM notice_delivery d JOIN notice n ON n.id = d.notice_id AND n.organisation_id = d.organisation_id WHERE d.id = $1 AND d.organisation_id = $2`,
    [id, session.organisationId],
  );
  const row = r.rows[0];
  return row !== undefined && (row.entity_id === null || session.entityIds.includes(row.entity_id));
};
/** A path id of a row the session's own person holds (sender_address, pending_confirmation): anyone else gets 404. */
const ownRow = (table: "sender_address" | "pending_confirmation"): ScopeResolver => async ({ id, session, db }) => {
  if (!isDatabase(db)) return false;
  const r = await db.pool.query(`SELECT 1 FROM ${table} WHERE id = $1 AND organisation_id = $2 AND person_id = $3`, [id, session.organisationId, session.personId]);
  return (r.rowCount ?? 0) > 0;
};

/** The area's own log lines (out_of_scope, a failed channel...): written to stderr as JSON, the latest 200 kept for reading. */
const events: Array<{ event: string } & Record<string, unknown>> = [];
export function noticeLog(event: string, fields: Record<string, unknown>): void {
  events.push({ event, ...fields });
  if (events.length > 200) events.splice(0, events.length - 200);
  console.warn(JSON.stringify({ area: "notices", event, ...fields }));
}
export const noticeEvents = () => events.map((e) => ({ ...e }));

export function registerNoticesArea(deps: { env: ServerEnv; ports: Ports; db?: CoreDatabase | null }): void {
  current = deps;
  if (registered) return;
  registered = true;
  registerAreaPort("notices", {
    send: (input) => {
      if (current === null) throw new ApiFailure("internal", "the notices area is not loaded");
      return sendNotice({ db: areaDatabase(), ports: current.ports, env: current.env, sentByArea: "PORT", log: noticeLog }, input);
    },
  });
  registerScopeResolver("deliveryId", deliveryInScope, { prefixes: ["ndl"] });
  registerScopeResolver("senderAddressId", ownRow("sender_address"), { prefixes: ["sad"] });
  registerScopeResolver("confirmationId", ownRow("pending_confirmation"), { prefixes: ["pcf"] });
}
