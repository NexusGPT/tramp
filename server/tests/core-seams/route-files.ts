import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROUTES, ROUTE_FILES, V2, routeKey } from "@tramp/contracts";
import type { OpenApiDoc } from "../fixtures/contract/route-drift.js";

/** Helpers of server/tests/contract.spec.ts and contract-route-files.spec.ts (split there to stay under 120 lines). */
/**
 * The route files of a routes folder against the two tables. Version 1 files (no `v2-` prefix) are exactly the
 * version 1 table's, each naming its routes. A version 2 file (`v2-<part>.ts`, landed by its area lane) is one of
 * contracts/src/v2/routes.ts V2_ROUTE_FILES and names EVERY route the table gives it; until it lands, the core
 * serves those routes as 501 stubs. `served` (the app's "METHOD /path" list, built WITHOUT stubs for a landed file)
 * proves a v2 file's routes; without it its text must name them. Returns what is wrong, empty when the folder is right.
 */
export function routeFileProblems(files: readonly string[], textOf: (file: string) => string, served?: ReadonlySet<string>): string[] {
  const problems: string[] = [];
  const v1 = files.filter((f) => !f.startsWith("v2-"));
  if (v1.join() !== [...ROUTE_FILES].sort().join()) problems.push(`version 1 route files [${v1.join(", ")}] are not the table's [${[...ROUTE_FILES].sort().join(", ")}]`);
  for (const file of ROUTE_FILES) for (const r of ROUTES.filter((x) => x.file === file)) if (!textOf(file).includes(`"${routeKey(r)}"`)) problems.push(`${file}.ts must serve ${routeKey(r)}`);
  for (const file of files.filter((f) => f.startsWith("v2-"))) {
    const part = V2.V2_ROUTE_FILES.find((f) => f === file);
    if (part === undefined) {
      problems.push(`${file}.ts is not a route file of contracts/src/v2/routes.ts`);
      continue;
    }
    // a landed area file may serve its routes from its area's own files: the app's served list is the proof when given
    for (const r of V2.v2RoutesOfFile(part)) if (!(served?.has(V2.v2RouteKey(r)) ?? textOf(file).includes(`"${V2.v2RouteKey(r)}"`))) problems.push(`${file}.ts must serve ${V2.v2RouteKey(r)}`);
  }
  return problems;
}
export const describedTags = (d: OpenApiDoc): string[] => {
  const tags = new Set<string>();
  for (const item of Object.values(d.paths)) for (const op of Object.values(item)) for (const t of op.tags ?? []) tags.add(t);
  return [...tags].sort();
};
export const textIn = (dir: string) => (file: string) => readFileSync(join(dir, `${file}.ts`), "utf8");
