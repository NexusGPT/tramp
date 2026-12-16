/**
 * One entry per record a "needs first" cell of docs/JOURNEYS.md version 2 names, with where it comes from:
 *   seed     a row of version 2's base seed (table + id), read back by `seed:v2`
 *   v1       a row of version 1's seed (table + id), read back by `seed:v2`
 *   step     a row only one journey needs: `seed/v2/step.ts <journey>` loads it at that journey's start and reads it back
 *   missing  a store with no table yet: its demo value waits in missing-stores.ts (store + id)
 *   walk     made by an earlier step while the journeys are walked (a job, a tap): nothing to seed
 * A row a needs-first cell does not name but its step reads (an attendee book, the second supplier account) is
 * tagged seed too, so the check reads it.
 */
export type Need =
  | { step: string; need: string; from: "seed" | "v1" | "step"; table: string; id: string; key?: string }
  | { step: string; need: string; from: "missing"; store: string; id: string }
  | { step: string; need: string; from: "walk"; by: string };

export const seed = (step: string, need: string, table: string, id: string, key?: string): Need => ({ step, need, from: "seed", table, id, ...(key ? { key } : {}) });
export const v1 = (step: string, need: string, table: string, id: string): Need => ({ step, need, from: "v1", table, id });
export const atStep = (step: string, need: string, table: string, id: string): Need => ({ step, need, from: "step", table, id });
export const missing = (step: string, need: string, store: string, id: string): Need => ({ step, need, from: "missing", store, id });
export const walk = (step: string, need: string, by: string): Need => ({ step, need, from: "walk", by });

/** The journey of a step id: "ENT-2.1" and "ENT-2.1:needs" both name ENT-2. */
export const journeyOf = (stepId: string): string => stepId.split(":")[0]!.split(".")[0]!.toUpperCase();
