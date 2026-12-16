import { routeProblems } from "./found-routes";

/** Screen folders that break the route contract (app/collect-routes.ts): shown on screen in development. */
export function RouteProblems() {
  if (routeProblems.length === 0) return null;
  if (!import.meta.env.DEV) {
    console.error("tramp: screen folders left out", routeProblems);
    return null;
  }
  return (
    <aside className="fr-problems" role="alert" aria-label="Screen folders left out">
      <b>{routeProblems.length === 1 ? "1 screen folder was left out" : `${routeProblems.length} screen folders were left out`}</b>
      <ul>
        {routeProblems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </aside>
  );
}
