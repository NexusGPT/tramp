import { WORDS } from "./constants.js";

/**
 * The approval panel of APR-54: one structure and one wording for every subject (bill, pay-back, trip...): the steps,
 * who must act, who acted and when, and what the viewer may do. Pure.
 */
export interface PanelTask {
  position: number;
  state: string;
  eligibleIds: readonly string[];
  label: string | null;
}
export interface PanelAct {
  position: number;
  personId: string;
  verdict: string;
  at: string;
}
export interface PanelInput {
  mode: string;
  modeText: string | null;
  tasks: readonly PanelTask[];
  acts: readonly PanelAct[];
  nameOf: (personId: string) => string;
  you: { mayApprove: boolean; mayReject: boolean; mayAskChanges: boolean; whyNot: string | null };
}
export interface PanelStep {
  step: number;
  label: string;
  status: string;
  waitingOn: Array<{ id: string; name: string }>;
  actedBy: Array<{ id: string; name: string; verdict: string; at: string }>;
  line: string;
}
export interface Panel {
  mode: string;
  modeText: string | null;
  steps: PanelStep[];
  you: PanelInput["you"];
}

const VERB: Record<string, string> = { approved: "Approved by", rejected: "Rejected by", changes_requested: "Changes asked by", reset: "Reset after a change; was approved by" };

function lineOf(status: string, waitingOn: PanelStep["waitingOn"], acted: PanelStep["actedBy"]): string {
  if (status === "waiting") return waitingOn.length > 0 ? `Waiting on ${waitingOn.map((p) => p.name).join(", ")}` : `Waiting on nobody: ${WORDS.needsApprover}`;
  if (status === "skipped") return WORDS.waived;
  const last = acted[acted.length - 1];
  return last ? `${VERB[last.verdict] ?? "Decided by"} ${last.name} on ${last.at.slice(0, 10)}` : status === "reset" ? "Reset after a change" : status;
}

export function panelOf(input: PanelInput): Panel {
  const steps = [...input.tasks]
    .sort((a, b) => a.position - b.position)
    .map((t): PanelStep => {
      const waitingOn = t.state === "waiting" ? t.eligibleIds.map((id) => ({ id, name: input.nameOf(id) })) : [];
      const actedBy = input.acts.filter((a) => a.position === t.position).map((a) => ({ id: a.personId, name: input.nameOf(a.personId), verdict: a.verdict, at: a.at }));
      const label = t.label ?? (t.eligibleIds.length === 1 ? input.nameOf(t.eligibleIds[0]!) : `${t.eligibleIds.length} people`);
      return { step: t.position + 1, label, status: t.state, waitingOn, actedBy, line: lineOf(t.state, waitingOn, actedBy) };
    });
  return { mode: input.mode, modeText: input.modeText, steps, you: input.you };
}
