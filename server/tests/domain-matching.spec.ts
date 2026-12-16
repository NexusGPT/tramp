/**
 * The matching rules keep their own test (test plan). Port of prototype/matching/test.js:
 * every one of the 73 invented movements is compared with its known answer (list, link, reason, candidates),
 * and a sure result that is wrong is counted separately as a false sure pair.
 * server/tools/breaks.ts proves each rule is guarded: it breaks one rule on a scratch copy and this file goes red.
 */
import { describe, expect, it } from "vitest";
import { matchMovements } from "../src/domain/matching/index.js";
import type { MatchItem, MatchList } from "../src/domain/matching/index.js";
import { loadMatchingFixture } from "./fixtures/matching/load.js";

const fixture = loadMatchingFixture();
const result = matchMovements(fixture.input);

const got = new Map<string, MatchItem & { list: MatchList }>();
for (const [list, items] of Object.entries(result.lists) as [MatchList, MatchItem[]][]) {
  for (const i of items) got.set(i.movementId, { ...i, list });
}

function compare(): { diffs: string[]; falseSure: number; checked: number } {
  const diffs: string[] = [];
  let falseSure = 0;
  let checked = 0;
  for (const id of fixture.movementIds) {
    checked++;
    const e = fixture.expected[id];
    const g = got.get(id);
    if (!e) { diffs.push(`DIFF ${id}: no expected answer`); continue; }
    if (!g) { diffs.push(`DIFF ${id}: no result`); continue; }
    const bad: string[] = [];
    if (g.list !== e.list) bad.push(`list expected ${e.list} got ${g.list}`);
    if ((g.link ?? null) !== (e.link ?? null)) bad.push(`link expected ${e.link} got ${g.link}`);
    if ((g.reason ?? null) !== (e.reason ?? null)) bad.push(`reason expected ${e.reason} got ${g.reason}`);
    if (JSON.stringify(g.candidates) !== JSON.stringify(e.candidates ?? [])) {
      bad.push(`candidates expected ${JSON.stringify(e.candidates)} got ${JSON.stringify(g.candidates)}`);
    }
    if (g.list === "sure" && (e.list !== "sure" || g.link !== e.link)) { falseSure++; bad.push("FALSE SURE PAIR"); }
    if (bad.length) diffs.push(`DIFF ${id}: ${bad.join("; ")}`);
  }
  for (const id of Object.keys(fixture.expected)) {
    if (!fixture.movementIds.includes(id)) diffs.push(`DIFF ${id}: expected answer without movement`);
  }
  return { diffs, falseSure, checked };
}

const outcome = compare();
// The same summary line as the prototype's test.js; breaks.ts reads it from the log.
console.log(`checked ${outcome.checked} movements, differences ${outcome.diffs.length}, false sure pairs ${outcome.falseSure}`);
for (const line of outcome.diffs) console.log(line);

describe("domain-matching: the prototype's 73 invented movements", () => {
  it("MATCH-001 the fixture holds 73 movements, each with one known answer, and every movement gets one result", () => {
    expect(fixture.movementIds).toHaveLength(73);
    expect(Object.keys(fixture.expected)).toHaveLength(73);
    expect(result.total).toBe(73);
  });

  it("MATCH-002 every movement gets its known list, link, reason and candidates (73 of 73)", () => {
    expect(outcome.checked).toBe(73);
    expect(outcome.diffs).toEqual([]);
  });

  it("MATCH-003 no sure pair is wrong (0 false sure pairs)", () => {
    expect(outcome.falseSure).toBe(0);
  });

  it("MATCH-004 the counts by list are the prototype's round 3 counts (sure 34, uncertain 11, pending 19, paid twice 5, no document 4)", () => {
    expect(result.counts).toEqual({ sure: 34, uncertain: 11, pending: 19, paidTwice: 5, noDocument: 4 });
  });

  it("MATCH-005 a document of another entity with the same amount never pairs (entity is checked)", () => {
    const other = { ...fixture.input, movements: fixture.input.movements.map((m) => ({ ...m, entityId: `${m.entityId}-x` })) };
    const r = matchMovements(other);
    expect(r.counts.sure).toBe(0);
    expect(r.counts.paidTwice).toBe(0);
  });
});
