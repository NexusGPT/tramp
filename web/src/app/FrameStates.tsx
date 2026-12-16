import { isRouteErrorResponse, Link, useRouteError } from "react-router";

/** A page that does not exist. */
export function NotFound() {
  return (
    <section className="fr-state" aria-labelledby="fr-state-t">
      <h1 id="fr-state-t">This page does not exist</h1>
      <p>The address is wrong, or this screen is not part of tramp yet.</p>
      <Link className="fr-btn" to="/">
        Go to the first page
      </Link>
    </section>
  );
}

/** A screen that failed to open or to draw. */
export function FrameError() {
  const error = useRouteError();
  const detail = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : error instanceof Error ? error.message : "";
  return (
    <section className="fr-state" role="alert" aria-labelledby="fr-state-t">
      <h1 id="fr-state-t">This page could not open</h1>
      <p>Try again. If it keeps failing, the service may be down.</p>
      {import.meta.env.DEV && detail && <pre className="fr-detail">{detail}</pre>}
      <button type="button" className="fr-btn" onClick={() => window.location.reload()}>
        Try again
      </button>
    </section>
  );
}

/** No screen is installed yet: the frame runs alone. */
export function NoScreens() {
  return (
    <section className="fr-state" aria-labelledby="fr-state-t">
      <h1 id="fr-state-t">No screen yet</h1>
      <p>Each screen adds itself from its folder in web/src/routes.</p>
    </section>
  );
}

/** While the first page loads. */
export function FirstLoad() {
  return <div className="fr-firstload" aria-busy="true" />;
}
