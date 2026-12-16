import { ApiFailure, type Session } from "../../../ports/index.js";

export type WidgetKind = "spend_limit" | "budget_line" | "waiting";
export interface WidgetDeps {
  /** Shared number 1 of version 1 (GET /v1/todo) for this person: the count "Waiting on you". */
  waitingCount: () => Promise<number>;
  /** The label of a budget line the person may read, else null (out of scope or absent). */
  budgetLineLabel: (id: string) => Promise<string | null>;
  /** The purpose of a spending limit the person may read (its owner, or a finance lead), else null. */
  spendLimitLabel: (id: string) => Promise<string | null>;
  now: string;
}

/**
 * GET /v1/widget (getWidget, APP-22): one chosen figure for the iOS and macOS widget. A line the person may not read
 * answers not_found, so the widget shows "Not available" and never its amount (high-risk row 12). The amount left
 * on a line or a limit is budgets.md's number: until svc-budgets gives it, the widget shows the label with no amount.
 */
export async function getWidget(_session: Session, q: { kind: WidgetKind; id: string | null }, deps: WidgetDeps): Promise<{ label: string; count?: number; readAt: string }> {
  if (q.kind === "waiting") return { label: "Waiting on you", count: await deps.waitingCount(), readAt: deps.now };
  if (q.id === null) throw new ApiFailure("invalid", `a ${q.kind} widget needs id`, { fields: [{ path: "/id", problem: "required" }] });
  const label = await (q.kind === "spend_limit" ? deps.spendLimitLabel(q.id) : deps.budgetLineLabel(q.id));
  if (label === null) throw new ApiFailure("not_found", "We could not find this.");
  return { label, readAt: deps.now };
}
