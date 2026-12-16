import { useMemo } from "react";
import { Navigate } from "react-router";
import { useMe } from "../api/me";
import { foundRoutes } from "./found-routes";
import { FirstLoad, NoScreens } from "./FrameStates";
import { buildMenu, type MenuItemNode } from "./menu";

/** The address "/" when no screen claims it: the first line of this person's menu. */
export function FirstPage() {
  const me = useMe();
  const first = useMemo((): MenuItemNode | null => {
    const nodes = buildMenu(foundRoutes, me.data ?? null);
    for (const n of nodes) {
      if (n.kind === "item") return n;
      if (n.kind === "group" && n.items[0]) return n.items[0];
    }
    return null;
  }, [me.data]);
  if (first) return <Navigate to={first.path} replace />;
  if (me.isPending && me.fetchStatus !== "idle") return <FirstLoad />;
  return <NoScreens />;
}
