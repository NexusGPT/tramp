import { isIconName } from "../shell/icon-names";
import { menuGroup } from "./menu-groups";
import type { FoundRoute, RouteDef } from "./route-contract";

/**
 * Turns the route.tsx modules found under web/src/routes into the frame's route list. Pure, so a test can hand it
 * any folder set. A folder that breaks the contract is left out and named in `problems`, never silently dropped:
 * the frame shows the problems on screen in development (app/RouteProblems.tsx) and logs them in a build.
 */
export interface Collected {
  routes: FoundRoute[];
  problems: string[];
}

/** "../routes/bill-4-1-bills/route.tsx" -> "bill-4-1-bills". */
export function folderOf(modulePath: string): string {
  const parts = modulePath.split("/");
  return parts[parts.length - 2] ?? modulePath;
}

function isRouteDef(value: unknown): value is RouteDef {
  if (typeof value !== "object" || value === null) return false;
  return "path" in value && typeof value.path === "string" && "screen" in value && typeof value.screen === "function";
}

export function collectRoutes(modules: Record<string, unknown>): Collected {
  const routes: FoundRoute[] = [];
  const problems: string[] = [];
  const seen = new Map<string, string>();

  for (const modulePath of Object.keys(modules).sort()) {
    const id = folderOf(modulePath);
    const def = modules[modulePath];
    if (!isRouteDef(def)) {
      problems.push(`${id}: route.tsx must default-export defineRoute({ path, screen })`);
      continue;
    }
    if (!def.path.startsWith("/")) {
      problems.push(`${id}: path "${def.path}" must start with "/"`);
      continue;
    }
    const owner = seen.get(def.path);
    if (owner) {
      problems.push(`${id}: path "${def.path}" is already taken by ${owner}`);
      continue;
    }
    const menu = def.menu;
    if (menu) {
      if (def.path.includes(":")) problems.push(`${id}: a menu line cannot open "${def.path}" (it needs a value)`);
      if (menu.group && !menuGroup(menu.group)) problems.push(`${id}: menu group "${menu.group}" does not exist`);
      if (menu.icon !== undefined && !isIconName(menu.icon)) problems.push(`${id}: menu icon "${String(menu.icon)}" does not exist`);
      if (!menu.group && menu.icon === undefined) problems.push(`${id}: a top-level menu line needs an icon`);
    }
    seen.set(def.path, id);
    routes.push({ ...def, id });
  }
  return { routes, problems };
}
