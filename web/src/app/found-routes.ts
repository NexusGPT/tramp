import { collectRoutes } from "./collect-routes";

/**
 * Every screen folder of web/src/routes. Adding `web/src/routes/<id>/route.tsx` adds the page (and its menu line)
 * with no edit here: Vite re-runs this glob when a folder appears.
 */
const modules = import.meta.glob("../routes/*/route.tsx", { eager: true, import: "default" });

export const { routes: foundRoutes, problems: routeProblems } = collectRoutes(modules);
