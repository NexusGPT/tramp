import { type ReactNode, useEffect } from "react";
import { Navigate, useLocation } from "react-router";
import { useSessionToken } from "../api/me";
import type { FoundRoute } from "./route-contract";
import { SIGN_IN_PATH } from "./session";

/** Wraps every screen: no session on a private page sends the person to sign-in, then back; it sets the tab title. */
export function Page({ route, children }: { route: FoundRoute; children: ReactNode }) {
  const token = useSessionToken();
  const location = useLocation();
  const title = route.title ?? route.menu?.label;

  useEffect(() => {
    document.title = title ? `${title} · tramp` : "tramp";
  }, [title]);

  if (!route.public && token === null) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`${SIGN_IN_PATH}?next=${next}`} replace />;
  }
  return <>{children}</>;
}
