/**
 * Fixture builders of the budget rows (docs/spec/budgets.md section 6: createBudgetDraft "name, currency, firstMonth,
 * lastMonth, interval, levels"; editBudgetLines "add [{path, plan}]"; createLimit "the W6 fields"; createProgram "W10
 * fields, publish"). The one place a frozen body of the budgets part may need a change.
 */
import { expect } from "vitest";
import { ok } from "./kit.js";
import type { Rig, SignedIn } from "./kit.js";

export interface LineInput {
  key: string;
  path: string[];
  novemberCents: number;
}

/** An active 2026 budget with one plan per line for November 2026. Answers its id and the line id of each key. */
export async function makeBudget(rig: Rig, lead: SignedIn, lines: LineInput[]): Promise<{ budgetId: string; line: Record<string, string> }> {
  const b = await ok<{ id: string }>(rig, lead, "createBudgetDraft", { body: { name: "2026 operations", currency: "EUR", firstMonth: "2026-01", lastMonth: "2026-12", interval: "month", levels: ["entity", "account"] } }, "Marc drafts the 2026 budget");
  await ok(rig, lead, "editBudgetLines", { params: { budgetId: b.id }, body: { add: lines.map((l) => ({ path: l.path, plan: [{ period: "2026-11", amount: { cents: l.novemberCents, currency: "EUR" } }] })), change: [], remove: [] } }, "Marc adds the lines");
  await ok(rig, lead, "activateBudget", { params: { budgetId: b.id }, body: {} }, "Marc activates the budget");
  const listed = await ok<{ items: Array<{ id: string; path: string[] }> }>(rig, lead, "listBudgetLines", { params: { budgetId: b.id }, query: { period: "2026-11" } }, "list the lines");
  const line: Record<string, string> = {};
  for (const l of lines) {
    const found = listed.items.find((x) => JSON.stringify(x.path) === JSON.stringify(l.path));
    expect(found, `the line ${l.path.join(" / ")} exists`).toBeDefined();
    line[l.key] = found!.id;
  }
  return { budgetId: b.id, line };
}

/** A spend limit (W6 fields) for one entity, with members. */
export async function makeLimit(rig: Rig, lead: SignedIn, input: { name: string; entityId: string; cents: number; memberIds: string[]; ownerId: string }): Promise<string> {
  const l = await ok<{ id: string }>(rig, lead, "createLimit", { body: { name: input.name, entityId: input.entityId, amount: { cents: input.cents, currency: "EUR" }, period: "month", ownerId: input.ownerId, memberIds: input.memberIds, programId: null } }, `create the limit ${input.name}`);
  expect(l.id, "a limit id").toMatch(/^lim_/);
  return l.id;
}

/** A published spend program (W10 fields) with its per-person amount. */
export async function makeProgram(rig: Rig, lead: SignedIn, input: { name: string; entityId: string; cents: number }): Promise<string> {
  const p = await ok<{ id: string }>(rig, lead, "createProgram", { body: { name: input.name, entityId: input.entityId, amount: { cents: input.cents, currency: "EUR" }, period: "day", publish: true } }, `create the program ${input.name}`);
  expect(p.id, "a program id").toMatch(/^prg_/);
  return p.id;
}

/** The euro amount of a program as its answer gives it (`amount.cents`). */
export function programCents(p: unknown): number | undefined {
  return (p as { amount?: { cents?: number } }).amount?.cents;
}
