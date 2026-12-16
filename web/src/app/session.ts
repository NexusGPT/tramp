/**
 * The session token of the person signed in. The service reads it as `Authorization: Bearer <token>`
 * (server/src/core/session.ts). It is kept in this browser (localStorage), so a person stays signed in across tabs
 * and restarts until they sign out or the organisation's session length ends (ruled 15 Dec 2026, web-frame-session).
 * A sign-in or sign-out in one tab reaches the others through the `storage` event.
 * The sign-in screen calls `saveSessionToken` after POST /v1/auth/session; the frame reads it on every request.
 */
const KEY = "tramp.session";

type Listener = () => void;
const listeners = new Set<Listener>();

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function sessionToken(): string | null {
  try {
    return storage()?.getItem(KEY) ?? null;
  } catch {
    return null;
  }
}

export function saveSessionToken(token: string): void {
  try {
    storage()?.setItem(KEY, token);
  } finally {
    listeners.forEach((l) => l());
  }
}

/** Forgets the token here. The sign-out screen also calls DELETE /v1/auth/session so the service forgets it too. */
export function clearSessionToken(): void {
  try {
    storage()?.removeItem(KEY);
  } finally {
    listeners.forEach((l) => l());
  }
}

/** For useSyncExternalStore: re-render when the token changes. */
export function subscribeSession(listener: Listener): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === null) listener();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

/** The address of the sign-in screen. Its route folder (sec-w1-sign-in) declares this path with `public: true`. */
export const SIGN_IN_PATH = "/sign-in";
