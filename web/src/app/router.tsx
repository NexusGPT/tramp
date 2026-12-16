import { createBrowserRouter, Outlet, type RouteObject } from "react-router";
import { EntityScopeProvider } from "../shell/entity-scope";
import { Shell } from "../shell/Shell";
import { FirstPage } from "./FirstPage";
import { foundRoutes } from "./found-routes";
import { FirstLoad, FrameError, NotFound } from "./FrameStates";
import { Page } from "./Page";
import type { FoundRoute } from "./route-contract";
import { RouteProblems } from "./RouteProblems";

/** One router entry per screen folder; its code loads when the page opens. */
function entryOf(route: FoundRoute): RouteObject {
  return {
    id: route.id,
    path: route.path,
    errorElement: <FrameError />,
    lazy: async () => {
      const { default: Screen } = await route.screen();
      return {
        Component: () => (
          <Page route={route}>
            <Screen />
          </Page>
        ),
      };
    },
  };
}

function Root() {
  return (
    <EntityScopeProvider>
      <Outlet />
      <RouteProblems />
    </EntityScopeProvider>
  );
}

export function routerEntries(routes: readonly FoundRoute[]): RouteObject[] {
  const inShell = routes.filter((r) => (r.shell ?? "app") === "app");
  const bare = routes.filter((r) => r.shell === "none");
  const claimsRoot = inShell.some((r) => r.path === "/");
  return [
    {
      id: "root",
      element: <Root />,
      HydrateFallback: FirstLoad,
      errorElement: <FrameError />,
      children: [
        ...bare.map(entryOf),
        {
          id: "shell",
          element: <Shell />,
          children: [...(claimsRoot ? [] : [{ index: true, element: <FirstPage /> }]), ...inShell.map(entryOf), { path: "*", element: <NotFound /> }],
        },
      ],
    },
  ];
}

export const router = createBrowserRouter(routerEntries(foundRoutes));
