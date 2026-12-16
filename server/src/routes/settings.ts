import { EntitiesApi, SettingsApi } from "@tramp/contracts";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { invitePerson, listPeople } from "../usecases/invite-person.js";
import { listConnections } from "../usecases/list-connections.js";
import { removePerson } from "../usecases/remove-person.js";
import { renewConnection, startConnection } from "../usecases/renew-connection.js";
import { getRules, updateRules } from "../usecases/update-rules.js";

/**
 * Rules, people and connections (lane api-settings). Thin: each handler hands the request's inputs, re-parsed by
 * the contract's own schema (the registrar validated them already; parsing again types them without a cast), to
 * its use case. Rights and scope are server-core's, before the handler runs.
 */
export default function routes(r: RouteRegistrar): void {
  const none = { query: undefined, body: undefined } as const;
  r.serve("GET /v1/entities/{entityId}/rules", async (q) => getRules(ctxOf(q), { ...none, params: EntitiesApi.EntityParams.parse(q.params) }));
  r.serve("PUT /v1/entities/{entityId}/rules", async (q) =>
    updateRules(ctxOf(q), { query: undefined, params: EntitiesApi.EntityParams.parse(q.params), body: SettingsApi.UpdateRulesBody.parse(q.body) }),
  );
  r.serve("GET /v1/people", async (q) => listPeople(ctxOf(q), { ...none, params: undefined }));
  r.serve("POST /v1/people", async (q) => invitePerson(ctxOf(q), { params: undefined, query: undefined, body: SettingsApi.InvitePersonBody.parse(q.body) }));
  r.serve("DELETE /v1/people/{personId}", async (q) => removePerson(ctxOf(q), { ...none, params: SettingsApi.PersonParams.parse(q.params) }));
  r.serve("GET /v1/connections", async (q) => listConnections(ctxOf(q), { ...none, params: undefined }));
  r.serve("POST /v1/connections", async (q) =>
    startConnection(ctxOf(q), { params: undefined, query: undefined, body: SettingsApi.StartConnectionBody.parse(q.body) }),
  );
  r.serve("POST /v1/connections/{connectionId}/renew", async (q) => renewConnection(ctxOf(q), { ...none, params: SettingsApi.ConnectionParams.parse(q.params) }));
}
