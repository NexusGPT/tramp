import { useSyncExternalStore } from "react";
import { sessionToken, subscribeSession } from "../app/session";
import { $api } from "./query";

/** The session token, re-read when it changes (sign-in, sign-out, a 401). */
export function useSessionToken(): string | null {
  return useSyncExternalStore(subscribeSession, sessionToken, () => null);
}

/** GET /v1/me for the person signed in: role, scope, rights, the organisation and its companies. */
export function useMe() {
  const token = useSessionToken();
  return $api.useQuery("get", "/v1/me", {}, { enabled: token !== null, staleTime: 60_000 });
}
