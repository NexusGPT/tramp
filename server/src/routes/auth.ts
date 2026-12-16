import { AuthApi } from "@tramp/contracts";
import { requestFactsOf } from "../areas/security-sign-in/device.js";
import { ctxOf } from "../core/index.js";
import { bearerToken } from "../core/session.js";
import type { RouteRegistrar } from "../ports/index.js";
import { getMe, openSession, signOut } from "../usecases/open-session.js";
import { requestCode } from "../usecases/request-code.js";

/**
 * Sign-in (contracts/src/routes.ts, file "auth"). Thin: each handler re-reads its body with the contract's schema
 * (the registrar validated it already; parsing again keeps the type without a cast) and calls its use case.
 */
export default function routes(r: RouteRegistrar): void {
  r.serve("POST /v1/auth/code", async (request) =>
    requestCode(ctxOf(request), { params: undefined, query: undefined, body: AuthApi.RequestCodeBody.parse(request.body) }),
  );
  r.serve("POST /v1/auth/session", async (request) =>
    openSession(ctxOf(request), { params: undefined, query: undefined, body: AuthApi.OpenSessionBody.parse(request.body) }, requestFactsOf(request)),
  );
  r.serve("DELETE /v1/auth/session", async (request) =>
    signOut(ctxOf(request), { params: undefined, query: undefined, body: undefined }, bearerToken(request.headers.authorization)),
  );
  r.serve("GET /v1/me", async (request) => getMe(ctxOf(request), { params: undefined, query: undefined, body: undefined }));
}
