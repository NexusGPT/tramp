import createClient, { type Middleware } from "openapi-fetch";
import { clearSessionToken, sessionToken } from "../app/session";
import type { paths } from "./schema";

/**
 * The one fetch client of the web app. Every request carries the session token, and a 401 answer
 * (`signed_out`: no session, or one the service no longer knows) forgets the token, so the frame sends the
 * person to sign-in on the next render. Requests go to relative paths: the dev server and a hosted copy both
 * serve the service under the same origin (vite.config.ts proxy).
 */
const auth: Middleware = {
  onRequest({ request }) {
    const token = sessionToken();
    if (token) request.headers.set("Authorization", `Bearer ${token}`);
    return request;
  },
  onResponse({ response }) {
    if (response.status === 401) clearSessionToken();
    return response;
  },
};

export const api = createClient<paths>({ baseUrl: "" });
api.use(auth);
