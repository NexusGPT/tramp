import { useMemo } from "react";
import { Outlet } from "react-router";
import { useMe } from "../api/me";
import { foundRoutes } from "../app/found-routes";
import { buildMenu } from "../app/menu";
import { SideMenu } from "./SideMenu";
import { TopBar } from "./TopBar";
import { useFold } from "./use-fold";
import "./shell.css";

/** The frame around every signed-in page: the side menu, the top bar, and the page itself. */
export function Shell() {
  const me = useMe();
  const [folded, setFolded] = useFold();
  const nodes = useMemo(() => buildMenu(foundRoutes, me.data ?? null), [me.data]);
  return (
    <div className="fr-app">
      <SideMenu nodes={nodes} me={{ data: me.data, isError: me.isError, retry: () => void me.refetch() }} folded={folded} setFolded={setFolded} />
      <div className="fr-main">
        <TopBar />
        <main className="fr-page" id="page">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
