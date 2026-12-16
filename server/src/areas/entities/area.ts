import { openDatabase } from "../../core/index.js";
import type { CoreDatabase } from "../../core/index.js";
import { ApiFailure } from "../../ports/index.js";
import type { Ports, ServerEnv } from "../../ports/index.js";
import { registerAreaPort, registerTodoProvider } from "../../ports/v2/index.js";
import { ratesAround } from "./fx/rates.js";
import { registerEntityScopes } from "./scope.js";
import { ROUTED_DOCUMENT_KIND, routedDocumentRows } from "./todo.js";

/**
 * The seams this part plugs into (server/src/ports/v2): the `fx` area port every area converts with, the To do
 * provider of routed documents, and the scope resolvers of {importId}, {identityId} and {vatCheckId}. Registered once
 * per process; the latest route-file load sets the service's env, ports and database. The registrar's database is
 * used when it hands one; else the area opens its own pool on first use.
 */
let current: { env: ServerEnv; ports: Ports; db: CoreDatabase | null } | null = null;
let pool: { url: string | undefined; db: CoreDatabase | null } | null = null;
let registered = false;

export function areaDatabase(): CoreDatabase {
  if (current === null) throw new ApiFailure("internal", "the entities area is not loaded");
  if (current.db !== null) return current.db;
  if (pool === null || pool.url !== current.env.TRAMP_DATABASE_URL) {
    void pool?.db?.close();
    pool = { url: current.env.TRAMP_DATABASE_URL, db: openDatabase(current.env, (m, e) => console.error(m, e)) };
  }
  if (pool.db === null) throw new ApiFailure("internal", "this copy of tramp has no database: set TRAMP_DATABASE_URL");
  return pool.db;
}

export function registerEntitiesArea(deps: { env: ServerEnv; ports: Ports; db?: CoreDatabase | null | undefined }): void {
  current = { env: deps.env, ports: deps.ports, db: deps.db ?? null };
  if (registered) return;
  registered = true;
  registerAreaPort("fx", { ratesAround: (input) => ratesAround(areaDatabase().pool, input.currencies, input.date) });
  registerTodoProvider("entities", {
    rowsFor: async ({ session, kinds }) => {
      if (kinds !== undefined && !kinds.includes(ROUTED_DOCUMENT_KIND)) return [];
      if (current === null) throw new ApiFailure("internal", "the entities area is not loaded");
      return routedDocumentRows(areaDatabase(), session, current.ports.clock.today());
    },
  });
  registerEntityScopes();
}
