import type { V2 } from "@tramp/contracts";
import { openDatabase } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { AreaPorts, ServerEnv } from "../../../ports/index.js";
import { activeConnectionOf } from "../adapters/connection-store.js";
import { insertItem, itemByKey } from "../adapters/item-store.js";
import { idempotencyKeyOf } from "../domain/rules.js";

/** The settings of the newest service built in this process (the area port has no request: it opens its own pool). */
let currentEnv: ServerEnv | null = null;
const pools = new Map<string, CoreDatabase | null>();

export function setQueueEnv(env: ServerEnv): void {
  currentEnv = env;
}

function database(): CoreDatabase {
  const url = currentEnv?.TRAMP_DATABASE_URL;
  if (currentEnv === null || !url) throw new ApiFailure("internal", "the sync port has no database: set TRAMP_DATABASE_URL");
  if (!pools.has(url)) pools.set(url, openDatabase(currentEnv, (m, e) => console.error(JSON.stringify({ level: "error", event: "sync.port.database", message: m, error: e.message }))));
  const db = pools.get(url);
  if (!db) throw new ApiFailure("internal", "the sync port could not open the database");
  return db;
}

export const QUEUE_SEAM =
  "the 'sync' port's queue input names no entity: add entityId to AreaPorts.sync.queue (core seam); and sync_item takes written_by_area sync or close only, with no 'invoice' subject type (schema seam; svc-sync handoff)";

/**
 * The `sync` area port (registry 4: "the one sync log of every push, by every area"; month-end close writes here).
 * Queues one push of another area's subject on the entity's linked connection, once per idempotency key. The input of
 * the seam names no entity: a caller passes `entityId` too, or the call answers 501 naming the seam. The run job
 * pushes queued items of another area once that area registers how its subject becomes an entry (handoff).
 */
export const queueSyncItem: AreaPorts["sync"]["queue"] = async (input) => {
  const entityId = (input as { entityId?: unknown }).entityId;
  if (typeof entityId !== "string") throw new ApiFailure("not_built", QUEUE_SEAM);
  const db = database();
  const org = await db.pool.query(`SELECT organisation_id FROM entity WHERE id = $1`, [entityId]);
  const organisationId = org.rows[0]?.organisation_id as string | undefined;
  if (!organisationId) throw new ApiFailure("not_found", "no such record");
  const conn = await activeConnectionOf(db.pool, entityId);
  if (!conn) throw new ApiFailure("invalid", `the entity ${entityId} has no accounting software linked`);
  const subjectType = input.subjectType as V2.SyncItem["subjectType"];
  const key = idempotencyKeyOf(subjectType, input.subjectId, input.operation, conn.id);
  const known = await itemByKey(db.pool, organisationId, key, false);
  if (known) return { syncItemId: known.id };
  const syncItemId = await insertItem(db.pool, {
    organisationId, entityId, subjectType, subjectId: input.subjectId, writtenByArea: input.writtenByArea as "sync" | "close", connectionId: conn.id, runId: null,
    operation: input.operation, state: "queued", idempotencyKey: key, accountingDate: input.accountingDate, movedFromDate: null, amount: input.amount, errorMessage: null, attempts: 0, by: null,
  });
  return { syncItemId };
};
