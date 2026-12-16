import type { CoreDatabase } from "../../core/index.js";
import { registerScopeResolver, registerTokenAuthenticator } from "../../ports/v2/index.js";
import type { ScopeResolver } from "../../ports/v2/index.js";
import { rowInOrganisation } from "./adapters/custom-row-store.js";
import { appInOrganisation } from "./adapters/dev-app-store.js";
import { getWebhook } from "./adapters/webhook-store.js";
import { getTask } from "./adapters/directory-store.js";
import { getDomain, issuerInOrganisation } from "./adapters/trust-store.js";
import { developerTokenAuthenticator } from "./token-authenticator.js";

/**
 * The scope resolvers of this part's path ids (server/src/ports/v2 seam 2), registered ONCE per process (ensureScopeResolvers).
 * A record of another organisation, or one that does not exist, answers false: the core answers 404 either way.
 * A store with no table yet answers true, so the route's own 501 not_built names the missing store (lead's rule).
 * Each is registered for this part's id prefixes only (the registry is keyed by name AND prefix, so {appId}, {taskId}
 * and {domainId}, shared with other parts, resolve each part's own records). The developer-token authenticator is
 * registered here too, once per process.
 */
const poolOf = (db: unknown) => (db as CoreDatabase).pool;

const RESOLVERS: Array<[param: string, prefix: string, resolver: ScopeResolver]> = [
  ["appId", "dap", async ({ id, session, db }) => appInOrganisation(poolOf(db), session.organisationId, id)],
  ["webhookId", "whk", async ({ id, session, db }) => (await getWebhook(poolOf(db), session.organisationId, id)) !== null],
  ["issuerId", "iss", async ({ id, session, db }) => issuerInOrganisation(poolOf(db), session.organisationId, id)],
  ["rowId", "crw", async ({ id, session, db }) => rowInOrganisation(poolOf(db), session.organisationId, id)],
  ["taskId", "tsk", async ({ id, session, db }) => (await getTask(poolOf(db), session.organisationId, id)) !== null],
  ["domainId", "vdm", async ({ id, session, db }) => (await getDomain(poolOf(db), session.organisationId, id)) !== null],
];

let registered = false;

/** Registers this part's resolvers once per process (the route file calls it at every app build; the registry is global). */
export function ensureScopeResolvers(): void {
  if (registered) return;
  registered = true;
  try {
    registerTokenAuthenticator(developerTokenAuthenticator);
  } catch (error) {
    console.error(`[svc-developer] developer token authenticator not registered: ${error instanceof Error ? error.message : String(error)}`);
  }
  for (const [param, prefix, resolver] of RESOLVERS) {
    try {
      registerScopeResolver(param, resolver, { prefixes: [prefix] });
    } catch (error) {
      // A second part registered the same name first: its resolver decides (logged, never silent; see the handoff).
      console.error(`[svc-developer] scope resolver {${param}} not registered: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
