import type { Viewer } from "../app/route-contract";

/** What the side menu knows of GET /v1/me. */
export interface MeState {
  data: Viewer | undefined;
  isError: boolean;
  retry: () => void;
}

const ROLE_WORD: Record<string, string> = { finance_lead: "Finance lead", member: "Member", accountant: "Accountant" };

/** The person at the foot of the side menu (drawing: `.side2 .me`): initials, name, role. */
export function MeBlock({ me }: { me: MeState }) {
  if (me.isError) {
    return (
      <div className="fr-me" data-state="error">
        <span className="fr-me-t">Your profile did not load</span>
        <button type="button" className="fr-retry" onClick={me.retry}>
          Retry
        </button>
      </div>
    );
  }
  if (!me.data) {
    return (
      <div className="fr-me" data-state="loading" aria-hidden="true">
        <i className="fr-ini" />
        <span className="fr-skel" />
      </div>
    );
  }
  const { person, access } = me.data;
  return (
    <div className="fr-me" data-state="ready" title={person.name}>
      <i className="fr-ini" aria-hidden="true">
        {person.initials}
      </i>
      <span className="fr-me-t">
        <b>{person.name}</b>
        <small>{ROLE_WORD[access.role] ?? access.role}</small>
      </span>
    </div>
  );
}
