import type { FastifyReply, FastifyRequest } from "fastify";
import { registerRolePolicy, rolePolicies } from "../core/access.js";
import { ctxOf, dbOf } from "../core/index.js";
import type { CoreDatabase } from "../core/index.js";
import { bearerToken } from "../core/session.js";
import type { RouteRegistrar } from "../ports/index.js";
import { registerScopeResolver, registerSignInStep, scopeResolverOf, signInStep } from "../ports/v2/index.js";
import { signInDeps } from "../areas/security-sign-in/deps.js";
import { deviceTokenOf, originOf, requestFactsOf } from "../areas/security-sign-in/device.js";
import { ScimError, scimOrganisationOf } from "../areas/security-sign-in/scim.js";
import { requireFreshStepUp } from "../areas/security-sign-in/step-up.js";
import { domainRow } from "../areas/security-sign-in/stores/domain-store.js";
import { listProviderViews } from "../areas/security-sign-in/stores/provider-store.js";
import * as U from "../areas/security-sign-in/usecases/index.js";

const bodyOf = (q: FastifyRequest): Record<string, unknown> => (typeof q.body === "object" && q.body !== null ? (q.body as Record<string, unknown>) : {});
const param = (q: FastifyRequest, name: string): string => String((q.params as Record<string, unknown>)[name] ?? "");
const query = (q: FastifyRequest): Record<string, unknown> => (q.query ?? {}) as Record<string, unknown>;
/** The pending sign-in token: the body's pendingToken, else the Authorization header (auth kind "pending"). */
const pendingOf = (q: FastifyRequest): unknown => bodyOf(q)["pendingToken"] ?? bearerToken(q.headers.authorization);
const origin = (q: FastifyRequest) => originOf({ facts: requestFactsOf(q), deviceToken: deviceTokenOf({ bodyToken: bodyOf(q)["deviceToken"], cookieHeader: q.headers.cookie }) });
/** SEC-17: a "session + step-up" route first asks this session's fresh proof (the same check other areas call). */
const stepUp = (q: FastifyRequest): Promise<void> => requireFreshStepUp(ctxOf(q), q.headers.authorization);
/** The session token of a call (step-up binds its proof to it, SEC-17). */
const sessionTokenOf = (q: FastifyRequest): string | null => bearerToken(q.headers.authorization);
const isDb = (d: unknown): d is CoreDatabase => typeof d === "object" && d !== null && "pool" in d;

/** A SCIM call: the token's organisation, then the request; SCIM's own error body (RFC 7644 3.12) on a refusal. */
function scim(run: (db: CoreDatabase, org: string, q: FastifyRequest) => Promise<Record<string, unknown>>, created = false) {
  return async (q: FastifyRequest, reply: FastifyReply) => {
    reply.type("application/scim+json");
    try {
      const ctx = ctxOf(q);
      const db = dbOf(ctx);
      const out = await run(db, await scimOrganisationOf(db, signInDeps().secretKey(ctx.env), q.headers.authorization), q);
      reply.code(created ? 201 : 200);
      return out;
    } catch (error) {
      if (!(error instanceof ScimError)) throw error;
      reply.code(error.status);
      return error.body();
    }
  };
}

/**
 * Sign-in and own security (docs/spec/security-roles.md section 6, file "v2-security-sign-in"; part
 * svc-security-sign-in). Thin: each handler reads its inputs and calls one use case of
 * server/src/areas/security-sign-in/usecases/.
 */
export default function routes(r: RouteRegistrar): void {
  if (signInStep() === undefined) registerSignInStep(U.emailCodeStep);
  // answer_sign_in: every active person answers the iPhone requests of their OWN sign-ins (the use case checks whose).
  if (!rolePolicies().some((p) => p.name === "security-sign-in")) {
    registerRolePolicy({ name: "security-sign-in", decide: ({ action }) => (action === "answer_sign_in" ? "allow" : "abstain") });
  }
  if (scopeResolverOf("providerId", "idp_x") === undefined) {
    registerScopeResolver("providerId", async ({ id, session, db }) => isDb(db) && (await listProviderViews(db, session.organisationId, id)).length > 0, { prefixes: ["idp"] });
  }
  if (scopeResolverOf("domainId", "dom_x") === undefined) {
    registerScopeResolver("domainId", async ({ id, session, db }) => isDb(db) && (await domainRow(db, session.organisationId, id)) !== null, { prefixes: ["dom"] });
  }
  r.serve("POST /v1/auth/start", async (q) => U.startSignIn(ctxOf(q), { email: bodyOf(q)["email"], provider: bodyOf(q)["provider"], deviceToken: deviceTokenOf({ bodyToken: bodyOf(q)["deviceToken"], cookieHeader: q.headers.cookie }) }));
  r.serve("GET /v1/auth/oauth/{provider}/callback", async (q) => U.finishOAuth(ctxOf(q), { provider: param(q, "provider"), code: query(q)["code"], state: query(q)["state"], origin: origin(q) }));
  r.serve("POST /v1/auth/saml/{providerId}/acs", async (q) => U.finishSaml(ctxOf(q), { providerId: param(q, "providerId"), samlResponse: bodyOf(q)["SAMLResponse"], relayState: bodyOf(q)["RelayState"], origin: origin(q) }));
  r.serve("GET /v1/auth/saml/{providerId}/metadata", async (q, reply) => {
    const xml = await U.getSamlMetadata(ctxOf(q), param(q, "providerId"));
    reply.type("application/samlmetadata+xml");
    return xml;
  });
  r.serve("POST /v1/auth/second-step", async (q) => U.secondStep(ctxOf(q), { pendingToken: pendingOf(q), kind: bodyOf(q)["kind"], code: bodyOf(q)["code"], trustDevice: bodyOf(q)["trustDevice"] }));
  r.serve("POST /v1/auth/second-step/email", async (q) => U.sendSecondStepCode(ctxOf(q), { pendingToken: pendingOf(q) }));
  r.serve("DELETE /v1/auth/sessions", async (q) => U.signOutEverywhere(ctxOf(q)));
  r.serve("POST /v1/auth/step-up", async (q) =>
    U.stepUp(ctxOf(q), { kind: bodyOf(q)["kind"], code: bodyOf(q)["code"], response: bodyOf(q)["response"], sessionToken: sessionTokenOf(q), origin: origin(q) }),
  );
  r.serve("GET /v1/auth/protect/{token}", async (q) => U.getProtect(ctxOf(q), param(q, "token")));
  r.serve("POST /v1/auth/protect/{token}", async (q) => U.useProtect(ctxOf(q), param(q, "token"), bodyOf(q)["choice"]));
  r.serve("GET /v1/auth/sign-in-approvals/{id}", async (q) => U.getSignInApprovalState(ctxOf(q), { id: param(q, "id"), pendingToken: bearerToken(q.headers.authorization) }));
  r.serve("GET /v1/me/sign-in-approvals", async (q) => U.listMySignInApprovals(ctxOf(q)));
  r.serve("POST /v1/me/sign-in-approvals/{id}/answer", async (q) => U.answerPhoneApproval(ctxOf(q), { id: param(q, "id"), number: bodyOf(q)["number"], notMe: bodyOf(q)["notMe"] }));
  r.serve("POST /v1/me/authenticators", async (q) => U.createAuthenticator(ctxOf(q), { name: bodyOf(q)["name"], sessionToken: sessionTokenOf(q) }));
  r.serve("POST /v1/me/authenticators/confirm", async (q) => U.confirmAuthenticator(ctxOf(q), { id: bodyOf(q)["id"], code: bodyOf(q)["code"] }));
  r.serve("PATCH /v1/me/authenticators/{id}", async (q) => U.renameAuthenticator(ctxOf(q), { id: param(q, "id"), name: bodyOf(q)["name"], sessionToken: sessionTokenOf(q) }));
  r.serve("DELETE /v1/me/authenticators/{id}", async (q) => U.removeAuthenticator(ctxOf(q), { id: param(q, "id"), sessionToken: sessionTokenOf(q) }));
  r.serve("DELETE /v1/me/devices/{id}", async (q) => U.forgetDevice(ctxOf(q), { id: param(q, "id") }));
  r.serve("GET /v1/security/settings", async (q) => U.getSecurity(ctxOf(q)));
  r.serve("PUT /v1/security/settings", async (q) => {
    await stepUp(q);
    return U.updateSecurity(ctxOf(q), bodyOf(q));
  });
  r.serve("GET /v1/security/providers", async (q) => U.listProviders(ctxOf(q)));
  r.serve("POST /v1/security/providers", async (q) => {
    await stepUp(q);
    return U.addProvider(ctxOf(q), bodyOf(q));
  });
  r.serve("PATCH /v1/security/providers/{providerId}", async (q) => {
    await stepUp(q);
    return U.updateProvider(ctxOf(q), param(q, "providerId"), bodyOf(q));
  });
  r.serve("DELETE /v1/security/providers/{providerId}", async (q) => {
    await stepUp(q);
    return U.removeProvider(ctxOf(q), param(q, "providerId"));
  });
  r.serve("POST /v1/security/domains/{domainId}/check", async (q) => U.checkSecurityDomain(ctxOf(q), param(q, "domainId")));
  r.serve("GET /scim/v2/ServiceProviderConfig", scim(async () => U.serviceProviderConfig()));
  r.serve("GET /scim/v2/Schemas", scim(async () => U.schemas()));
  r.serve("GET /scim/v2/ResourceTypes", scim(async () => U.resourceTypes()));
  r.serve("GET /scim/v2/Users", scim((db, org, q) => U.listUsers(db, org, query(q))));
  r.serve("POST /scim/v2/Users", scim((db, org, q) => U.createUser(db, org, bodyOf(q), ctxOf(q).ports.clock.now()), true));
  r.serve("GET /scim/v2/Users/{id}", scim((db, org, q) => U.getUser(db, org, param(q, "id"))));
  r.serve("PUT /scim/v2/Users/{id}", scim((db, org, q) => U.changeUser(db, org, param(q, "id"), bodyOf(q))));
  r.serve("PATCH /scim/v2/Users/{id}", scim((db, org, q) => U.changeUser(db, org, param(q, "id"), bodyOf(q))));
  r.serve("DELETE /scim/v2/Users/{id}", scim((db, org, q) => U.deleteUser(db, org, param(q, "id"))));
  r.serve("POST /v1/auth/passkey/options", async (q) => U.passkeyOptions(ctxOf(q), { email: bodyOf(q)["email"], pendingToken: bodyOf(q)["pendingToken"], origin: origin(q) }));
  r.serve("POST /v1/auth/passkey/verify", async (q) => U.passkeyVerify(ctxOf(q), { pendingToken: pendingOf(q), response: bodyOf(q)["response"], origin: origin(q) }));
  r.serve("POST /v1/me/passkeys", async (q) => U.addPasskey(ctxOf(q), bodyOf(q), origin(q), sessionTokenOf(q)));
  r.serve("DELETE /v1/me/passkeys/{id}", async (q) => U.removePasskey(ctxOf(q), { id: param(q, "id"), sessionToken: sessionTokenOf(q) }));
}
