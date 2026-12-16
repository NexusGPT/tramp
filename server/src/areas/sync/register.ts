import type pg from "pg";
import type { ServerEnv } from "../../ports/index.js";
import { registerAreaPort, registerConnectionKind, registerScopeResolver } from "../../ports/v2/index.js";
import type { ScopeResolver } from "../../ports/v2/index.js";
import { setSecretEnv } from "./secrets.js";
import { connectAccounting } from "./usecases/connect.js";
import { queueSyncItem, setQueueEnv } from "./usecases/queue.js";

/**
 * The seams this part plugs into (docs/CONTRACT-V2.md "Seams"), registered ONCE per process (the module cache keeps
 * this single, whatever number of apps a process builds); the settings of the newest service are kept at every build.
 * Scope resolvers are keyed by path name AND id prefix (core seam, master): {itemId} is shared with v2-purchasing and
 * {exportId} with v2-reports, so each resolver answers only for this part's prefix.
 */
const poolOf = (db: unknown): pg.Pool => (db as { pool: pg.Pool }).pool;

/**
 * A row of `table` inside the caller's organisation AND entities. A PUT may create (layout, job): an id nobody holds
 * is allowed; an id another organisation holds is not.
 */
function rowInScope(table: string, createOnPut: boolean): ScopeResolver {
  return async ({ id, session, db }) => {
    const r = await poolOf(db).query(`SELECT organisation_id = $2 AND entity_id = ANY($3::text[]) AS mine FROM ${table} WHERE id = $1`, [id, session.organisationId, session.entityIds]);
    if (r.rows.length === 0) return createOnPut;
    return r.rows[0]?.mine === true;
  };
}

const runInScope: ScopeResolver = async ({ id, session, db }) => {
  const r = await poolOf(db).query(`SELECT 1 FROM sync_run WHERE id = $1 AND organisation_id = $2 AND entity_ids <@ $3::text[]`, [id, session.organisationId, session.entityIds]);
  return (r.rowCount ?? 0) > 0;
};

const RESOLVERS: ReadonlyArray<{ name: string; prefix: string; resolver: ScopeResolver }> = [
  { name: "itemId", prefix: "syi", resolver: rowInScope("sync_item", false) },
  { name: "runId", prefix: "syr", resolver: runInScope },
  { name: "exportId", prefix: "exf", resolver: rowInScope("export_file", false) },
  { name: "layoutId", prefix: "xly", resolver: rowInScope("export_layout", true) },
  { name: "jobId", prefix: "sftp", resolver: rowInScope("sftp_job", true) },
];

let registered = false;

export function ensureRegistered(env: ServerEnv): void {
  setQueueEnv(env);
  setSecretEnv(env);
  if (registered) return;
  registered = true;
  for (const { name, prefix, resolver } of RESOLVERS) registerScopeResolver(name, resolver, { prefixes: [prefix] });
  // {remoteId} is a software's own id (no tramp prefix), on the lists routes only: the use case finds it inside the
  // token's organisation, so the path check lets it through and an id of another organisation answers 404 there.
  registerScopeResolver("remoteId", async () => true);
  registerAreaPort("sync", { queue: queueSyncItem });
  registerConnectionKind("accounting", { start: connectAccounting });
}
