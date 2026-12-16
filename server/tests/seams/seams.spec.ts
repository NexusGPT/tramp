import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ERROR_STATUS, ERROR_WORDING, Me, ROUTES } from "@tramp/contracts";
import { beforeAll, describe, expect, it } from "vitest";
import {
  billAcross,
  errorAnswerProblems,
  groupShownAcross,
  groupTotalVsRows,
  iosWordingProblems,
  matchedAcross,
  summaryVsGroupRow,
  todoBill,
  todoVsGroupRow,
  wordingTableProblems,
} from "./compare.js";
import type { BillDetail, BillList, EntitySummary, Group, PaymentOrderAnswer, Todo } from "./compare.js";

/**
 * SEAMS: the same number reads the same on every screen (docs/CONTRACT.md "## Shared numbers", "## Errors",
 * "## Organisation model"; lane seams acceptance). Three sources, one set of comparisons (./compare.ts):
 *  1. the example data the screens are built against (contracts/examples), always;
 *  2. the running service (TRAMP_API_URL + TRAMP_SESSION_CMD, the settings journeys/run.sh uses), when set;
 *     a route still answering 501 not_built skips its seam with that reason, and names the route;
 *  3. the iPhone sources (ios/Tramp), once the shell's API folder exists.
 */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const EXAMPLES = join(ROOT, "contracts", "examples");
const IOS_APP = join(ROOT, "ios", "Tramp");
const AURORE = "ent_aurore01";

/** An example, parsed by its route's own response schema (a wrong shape fails here, not in a comparison). */
function example<T>(file: string): T {
  const op = file.split(".")[0];
  const route = ROUTES.find((r) => r.operationId === op);
  if (!route) throw new Error(`no route with operationId ${op}`);
  return route.response.parse(JSON.parse(readFileSync(join(EXAMPLES, `${file}.json`), "utf8"))) as T;
}

// ---------------------------------------------------------------------------------------------------------------
// 1. The example data the screens are built against
// ---------------------------------------------------------------------------------------------------------------
describe("seams on the example data", () => {
  const todo = example<Todo>("getTodo.camille");
  const groupMarc = example<Group>("getGroup.marc");
  const groupAlone = example<Group>("getGroup.alone");
  const movements = example<{ matched: Todo["matched"]; entity: { id: string } | null; month: string }>("listMovements.aurore-november");
  const bills = example<BillList>("listBills.aurore-december");
  const meCamille = Me.parse(JSON.parse(readFileSync(join(EXAMPLES, "getMe.camille.json"), "utf8")));
  const meMarc = Me.parse(JSON.parse(readFileSync(join(EXAMPLES, "getMe.marc.json"), "utf8")));
  const meAlone = Me.parse(JSON.parse(readFileSync(join(EXAMPLES, "getMe.alone.json"), "utf8")));

  it("SEAM-001 To do's waiting (6 items, €7,706.13) equals Aurore's row on Group", () => {
    // positive control: the comparison has both sides, and To do covers Aurore alone (so the header is compared too)
    expect(todo.entities.map((e) => e.id)).toEqual([AURORE]);
    expect(groupMarc.shown && groupMarc.entities.some((e) => e.entity.id === AURORE)).toBe(true);
    expect(todoVsGroupRow(todo, groupMarc, AURORE)).toEqual([]);
  });

  it("SEAM-002 Group's top total is the sum of its rows, and each share comes from those two numbers", () => {
    expect(groupMarc.shown && groupMarc.entities.length).toBe(3);
    expect(groupTotalVsRows(groupMarc)).toEqual([]);
  });

  it("SEAM-003 the matched share is one number on To do, Matched and Group (Aurore, November)", () => {
    const row = groupMarc.shown ? groupMarc.entities.find((e) => e.entity.id === AURORE) : undefined;
    expect(movements.entity?.id).toBe(AURORE);
    expect(row).toBeDefined();
    expect(
      matchedAcross([
        { screen: "To do", share: todo.matched },
        { screen: "Matched", share: movements.matched },
        { screen: "Group row Aurore", share: row?.matched },
      ]),
    ).toEqual([]);
  });

  it("SEAM-004 the Group entry is in the menu exactly when the organisation has two or more entities", () => {
    // Marc sees the whole organisation, so his scope is the organisation's entity count (3).
    expect(meMarc.access.role).toBe("finance_lead");
    const orgCount = meMarc.entitiesInScope.length;
    expect(orgCount).toBe(3);
    expect(groupShownAcross([{ who: "Marc", me: meMarc, group: groupMarc }], orgCount)).toEqual([]);
    // Camille is a member of one centre of a three-centre organisation: she still has the Group entry.
    expect(meCamille.organisation.id).toBe(meMarc.organisation.id);
    expect(meCamille.groupShown).toBe(true);
    // A one-company organisation: no Group entry, and GET /v1/group says so.
    expect(groupShownAcross([{ who: "Inès (alone)", me: meAlone, group: groupAlone }], meAlone.entitiesInScope.length)).toEqual([]);
    expect(meAlone.groupShown).toBe(false);
  });

  const billFiles = ["getBill.delvaux-camille-step1", "getBill.elec-benelux-to-pay"] as const;
  for (const f of billFiles) {
    it(`SEAM-005 one bill, one stage on Bills, To do, Bill and Pay: ${f}`, () => {
      const bill = example<BillDetail>(f);
      const listRow = bills.items.find((i) => i.billId === bill.billId);
      expect(listRow, `positive control: ${bill.billId} is on the Bills list`).toBeDefined();
      const po = bill.billId === "bill_eb5521000" ? example<PaymentOrderAnswer>("createPaymentOrder.elec-benelux") : undefined;
      expect(billAcross(bill, { listRow, todoRow: todoBill(todo, bill.billId), paymentOrder: po })).toEqual([]);
    });
  }

  it("SEAM-006 the To do bill row and Bill agree on Delvaux (stage to_approve, step 1 of 2)", () => {
    const bill = example<BillDetail>("getBill.delvaux-camille-step1");
    const row = todoBill(todo, bill.billId);
    expect(row?.stage).toBe("to_approve"); // positive control: To do does carry the bill
    expect(billAcross(bill, { todoRow: row })).toEqual([]);
  });

  it("SEAM-007 every error code has one wording, all different", () => {
    expect(wordingTableProblems()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The comparisons themselves must see a disagreement. Each case takes the real example data and changes ONE value
// the way a wrong screen or a wrong query would; the comparison must name it. (Adversarial cases, kept.)
// ---------------------------------------------------------------------------------------------------------------
describe("seams see a disagreement", () => {
  const todo = example<Todo>("getTodo.camille");
  const group = example<Group>("getGroup.marc");
  const bills = example<BillList>("listBills.aurore-december");
  const delvaux = example<BillDetail>("getBill.delvaux-camille-step1");
  const elec = example<BillDetail>("getBill.elec-benelux-to-pay");
  const clone = <T>(v: T): T => structuredClone(v);
  const aurore = (g: Group) => (g.shown ? g.entities.find((e) => e.entity.id === AURORE) : undefined)!;

  it("SEAM-010 a Group row one cent off To do is reported", () => {
    const g = clone(group);
    aurore(g).waiting.total.cents += 1;
    expect(todoVsGroupRow(todo, g, AURORE)).toEqual([
      "To do items of ent_aurore01: 770613 EUR, Group row total: 770614 EUR",
      "To do header total 770613 EUR ≠ Group row total 770614 EUR",
    ]);
    // A To do over two centres: its header is not Aurore's, so only Aurore's rows are compared, and still caught.
    const wide = clone(todo);
    wide.entities.push({ id: "ent_lumen001", name: "Centre Lumen" });
    expect(todoVsGroupRow(wide, g, AURORE)).toEqual(["To do items of ent_aurore01: 770613 EUR, Group row total: 770614 EUR"]);
  });

  it("SEAM-011 a To do that counts a row twice (the paid-twice amount counted twice) is reported", () => {
    const t = clone(todo);
    const twice = t.items.find((i) => i.kind === "paid_twice")!;
    t.items.push(clone(twice));
    t.waiting.count += 1;
    t.waiting.total.cents += twice.amount.cents;
    expect(todoVsGroupRow(t, group, AURORE)).toEqual([
      "To do items of ent_aurore01: 7, Group row count: 6",
      "To do items of ent_aurore01: 958714 EUR, Group row total: 770613 EUR",
      "To do header count 7 ≠ Group row count 6",
      "To do header total 958714 EUR ≠ Group row total 770613 EUR",
    ]);
  });

  it("SEAM-012 a missing Group row, two Group rows, or a hidden Group is never an agreement", () => {
    const none = clone(group);
    if (none.shown) none.entities = none.entities.filter((e) => e.entity.id !== AURORE);
    expect(todoVsGroupRow(todo, none, AURORE)).toEqual([`Group has 0 rows for ${AURORE}, expected 1`]);
    const two = clone(group);
    if (two.shown) two.entities.push(clone(aurore(two)));
    expect(todoVsGroupRow(todo, two, AURORE)).toEqual([`Group has 2 rows for ${AURORE}, expected 1`]);
    expect(todoVsGroupRow(todo, { shown: false, reason: "single_entity" }, AURORE)).toHaveLength(1);
  });

  it("SEAM-013 a To do header that differs from its own rows' entity is reported (oldest payment date)", () => {
    const t = clone(todo);
    t.waiting.oldestPaidOn = "2026-10-18";
    expect(todoVsGroupRow(t, group, AURORE).join("\n")).toMatch(/oldest payment/);
  });

  it("SEAM-014 a Group top total that is not the sum of its rows, and a share off by one, are reported", () => {
    const g = clone(group);
    if (g.shown) g.waiting.total.cents -= 100;
    expect(groupTotalVsRows(g).join("\n")).toMatch(/sum of rows/);
    const s = clone(group);
    aurore(s).shareOfWaitingPercent = 71; // 770613 / 1070613 = 71.98 → 72
    expect(groupTotalVsRows(s)).toEqual([`${AURORE} share 71% ≠ 72%`]);
  });

  it("SEAM-015 a matched ring one movement short, another month, or a percent rounded down is reported", () => {
    const a = clone(todo.matched);
    const short = { ...a, matched: 59, percent: 92 };
    expect(matchedAcross([{ screen: "To do", share: a }, { screen: "Matched", share: short }]).join("\n")).toMatch(/matched 60 ≠ Matched matched 59/);
    const october = { ...a, month: "2026-10" };
    expect(matchedAcross([{ screen: "To do", share: a }, { screen: "Matched", share: october }]).join("\n")).toMatch(/month/);
    const floored = { ...a, percent: 93 }; // 60/64 = 93.75: truncation gives 93, the rule 94
    expect(matchedAcross([{ screen: "To do", share: a }, { screen: "Matched", share: floored }]).join("\n")).toMatch(/the rule gives 94%/);
    expect(matchedAcross([{ screen: "To do", share: a }, { screen: "Matched", share: null }])).toEqual(["Matched: no matched share"]);
    expect(matchedAcross([{ screen: "To do", share: a }])).toHaveLength(1);
  });

  it("SEAM-016 an empty month (0 of 0) is null on every screen, never 0 on one and null on another", () => {
    const empty = { month: "2026-11", matched: 0, total: 0, percent: null };
    expect(matchedAcross([{ screen: "To do", share: empty }, { screen: "Matched", share: { ...empty } }])).toEqual([]);
    const zero = { ...empty, percent: 0 };
    expect(matchedAcross([{ screen: "To do", share: empty }, { screen: "Matched", share: zero }]).length).toBeGreaterThan(0);
  });

  it("SEAM-017 a Group entry shown for one entity, hidden for three, or contradicted by GET /v1/group is reported", () => {
    const marc = Me.parse(JSON.parse(readFileSync(join(EXAMPLES, "getMe.marc.json"), "utf8")));
    const hidden = { ...marc, groupShown: false };
    expect(groupShownAcross([{ who: "Marc", me: hidden, group }], 3).join("\n")).toMatch(/organisation has 3 entities/);
    expect(groupShownAcross([{ who: "Marc", me: marc, group: { shown: false, reason: "single_entity" } }], 3).join("\n")).toMatch(/GET \/v1\/group shown false/);
    expect(groupShownAcross([{ who: "Marc", me: marc, group }], 1).join("\n")).toMatch(/organisation has 1 entities/);
    // A member of one centre given every centre's row on Group (a row outside scope) is reported.
    const camille = Me.parse(JSON.parse(readFileSync(join(EXAMPLES, "getMe.camille.json"), "utf8")));
    expect(groupShownAcross([{ who: "Camille", me: camille, group }], 3).join("\n")).toMatch(/outside the person's scope: ent_lumen001, ent_cobalt01/);
    // Two organisations compared as one is reported.
    const alone = Me.parse(JSON.parse(readFileSync(join(EXAMPLES, "getMe.alone.json"), "utf8")));
    expect(groupShownAcross([{ who: "Marc", me: marc, group }, { who: "Inès", me: alone, group: { shown: false, reason: "single_entity" } }], 3).join("\n")).toMatch(/2 organisations/);
  });

  it("SEAM-018 a bill one stage ahead on Bills, a step behind on To do, or a Pay amount off is reported", () => {
    const row = bills.items.find((i) => i.billId === delvaux.billId)!;
    expect(billAcross(delvaux, { listRow: { ...row, stage: "to_pay", step: null } }).join("\n")).toMatch(/Bills stage to_pay ≠ Bill stage to_approve/);
    const t = todoBill(todo, delvaux.billId)!;
    expect(billAcross(delvaux, { todoRow: { ...t, step: 2 } })).toEqual([`${delvaux.billId}: To do step 2 ≠ Bill step 1`]);
    const e = clone(elec);
    e.payment!.amount.cents -= 1;
    expect(billAcross(e, { listRow: bills.items.find((i) => i.billId === elec.billId) }).join("\n")).toMatch(/Pay amount/);
  });

  it("SEAM-019 Pay offered before every approval, or missing once to_pay, or a payment order to another account, is reported", () => {
    const early = clone(delvaux);
    early.payment = clone(elec.payment);
    expect(billAcross(early, { todoRow: todoBill(todo, delvaux.billId) }).join("\n")).toMatch(/stage to_approve but Pay already has a payment preview/);
    const none = clone(elec);
    none.payment = null;
    expect(billAcross(none, { listRow: bills.items.find((i) => i.billId === elec.billId) }).join("\n")).toMatch(/no payment preview for Pay/);
    const po = example<PaymentOrderAnswer>("createPaymentOrder.elec-benelux");
    const other = clone(po);
    other.paymentOrder.toIban = "BE71 0961 2345 6760";
    expect(billAcross(elec, { paymentOrder: other }).join("\n")).toMatch(/payment order to BE71/);
    expect(billAcross(elec, {})).toEqual([`${elec.billId}: no other screen to compare with`]);
  });

  it("SEAM-021 a wording table with two codes on one sentence, a code missing, or an empty sentence is reported", () => {
    expect(wordingTableProblems({ ...ERROR_WORDING, conflict: ERROR_WORDING.invalid })).toEqual(["two codes share one wording"]);
    const { upstream_down: _gone, ...short } = ERROR_WORDING;
    expect(wordingTableProblems(short).join("\n")).toMatch(/wording keys .* ≠ codes/);
    expect(wordingTableProblems({ ...ERROR_WORDING, internal: " " })).toEqual(["internal has an empty wording"]);
  });

  it("SEAM-020 an error answer with a code outside the vocabulary, or the wrong status for its code, is reported", () => {
    expect(errorAnswerProblems("GET /x", 404, { error: { code: "not_found", message: "m" } }, ERROR_STATUS)).toEqual([]);
    expect(errorAnswerProblems("GET /x", 403, { error: { code: "not_found", message: "m" } }, ERROR_STATUS)).toHaveLength(1);
    expect(errorAnswerProblems("GET /x", 404, { error: { code: "missing", message: "m" } }, ERROR_STATUS)).toHaveLength(1);
    expect(errorAnswerProblems("GET /x", 404, { message: "Not Found" }, ERROR_STATUS)).toHaveLength(1);
    expect(errorAnswerProblems("GET /x", 404, null, ERROR_STATUS)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 3. The iPhone sources: one wording per code, written once, outside the screens
// ---------------------------------------------------------------------------------------------------------------
describe("one error wording on every iPhone screen", () => {
  const table = Object.entries(ERROR_WORDING)
    .map(([c, w]) => `        case .${c}: return ${JSON.stringify(w)}`)
    .join("\n");
  function tree(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), "seams-ios-"));
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(join(dir, rel, ".."), { recursive: true });
      writeFileSync(join(dir, rel), text);
    }
    return dir;
  }

  it("SEAM-030 the scan accepts one table outside Features/ and reports a screen with its own wording", () => {
    const good = tree({ "API/ErrorWording.swift": `extension ApiErrorCode {\n    var wording: String {\n        switch self {\n${table}\n        }\n    }\n}\n`, "Features/Bill/BillScreen.swift": "Text(error.wording)\n" });
    const bad = tree({
      "API/ErrorWording.swift": `switch self {\n${table}\n}\n`,
      "Features/Bill/BillScreen.swift": 'Text("We could not find this.")\n',
    });
    const reworded = tree({ "API/ErrorWording.swift": `switch self {\n${table.replace("We could not find this.", "We couldn't find this.")}\n}\n` });
    try {
      const g = iosWordingProblems(good);
      expect(g.filesRead).toBe(2); // positive control: the scan read the tree
      expect(g).toMatchObject({ problems: [], tableFile: join("API", "ErrorWording.swift") });
      const b = iosWordingProblems(bad).problems.join("\n");
      expect(b).toMatch(/not_found: "We could not find this." is written 2 times/);
      expect(b).toMatch(/a screen writes its own wording in Features/);
      expect(iosWordingProblems(reworded).problems).toEqual(['not_found: "We could not find this." is written nowhere in the app']);
    } finally {
      for (const d of [good, bad, reworded]) rmSync(d, { recursive: true, force: true });
    }
  });

  it("SEAM-031 the app's own sources: every wording written once, in one file, no screen writes one", (ctx) => {
    if (!existsSync(join(IOS_APP, "API"))) ctx.skip("ios/Tramp/API does not exist yet (lane ios-shell): no error table to check");
    const r = iosWordingProblems(IOS_APP);
    expect(r.filesRead).toBeGreaterThan(0);
    expect(r.problems).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 2. The running service (settings as journeys/run.sh: TRAMP_API_URL, TRAMP_SESSION_CMD, optional TRAMP_SEED_CMD)
// ---------------------------------------------------------------------------------------------------------------
const API = process.env.TRAMP_API_URL;
const SESSION_CMD = process.env.TRAMP_SESSION_CMD;
const SEED_CMD = process.env.TRAMP_SEED_CMD;
const LIVE = Boolean(API && SESSION_CMD);
const NOT_LIVE = "not set: TRAMP_API_URL and TRAMP_SESSION_CMD (the service seams run with the journeys' settings)";

class NotBuilt extends Error {}
interface Answer {
  status: number;
  body: unknown;
}

describe("seams on the running service", () => {
  const tokens: Record<"camille" | "marc", string> = { camille: "", marc: "" };
  let reseeded = false;

  beforeAll(() => {
    if (!LIVE) return;
    if (SEED_CMD) {
      execFileSync("bash", ["-c", SEED_CMD], { stdio: ["ignore", "ignore", "inherit"], timeout: 120_000 });
      reseeded = true;
    }
    for (const who of ["camille", "marc"] as const) {
      tokens[who] = execFileSync("bash", ["-c", `${SESSION_CMD} ${who}`], { encoding: "utf8", timeout: 60_000 }).trim();
      if (!tokens[who]) throw new Error(`TRAMP_SESSION_CMD ${who} printed no token`);
    }
  }, 240_000);

  async function call(who: "camille" | "marc", path: string): Promise<Answer> {
    const res = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${tokens[who]}` } });
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      /* not JSON: kept as text, the check names it */
    }
    if (res.status === 501) throw new NotBuilt(`${path} answers 501 not_built`);
    return { status: res.status, body };
  }
  async function ok<T>(who: "camille" | "marc", path: string, opId: string): Promise<T> {
    const a = await call(who, path);
    if (a.status !== 200) throw new Error(`${who} ${path}: ${a.status} ${JSON.stringify(a.body).slice(0, 200)}`);
    const route = ROUTES.find((r) => r.operationId === opId)!;
    return route.response.parse(a.body) as T;
  }
  /** Runs a live seam; a route not built yet skips it with the route named, any other failure fails it. */
  function live(title: string, body: () => Promise<void>) {
    it(title, async (ctx) => {
      if (!LIVE) ctx.skip(NOT_LIVE);
      try {
        await body();
      } catch (e) {
        if (e instanceof NotBuilt) ctx.skip(e.message);
        throw e;
      }
    });
  }

  live("SEAM-040 Camille's To do equals Aurore's row on her Group and on Marc's Group (demo seed)", async () => {
    const todo = await ok<Todo>("camille", "/v1/todo", "getTodo");
    const mine = await ok<Group>("camille", "/v1/group", "getGroup");
    const marcs = await ok<Group>("marc", "/v1/group", "getGroup");
    expect(todo.items.length).toBeGreaterThan(0); // positive control: there is something waiting
    // Always: Camille's rows are a part of Aurore's row (a member sees no bill waiting on Marc, no handed-over item).
    const rowOf = (g: Group) => (g.shown ? g.entities.find((e) => e.entity.id === AURORE) : undefined);
    for (const g of [mine, marcs]) {
      const row = rowOf(g);
      expect(row).toBeDefined();
      expect(todo.waiting.total.cents).toBeLessThanOrEqual(row!.waiting.total.cents);
      expect(todo.waiting.count).toBeLessThanOrEqual(row!.waiting.count);
    }
    expect(JSON.stringify(rowOf(mine))).toBe(JSON.stringify(rowOf(marcs))); // one row, whoever looks
    if (!reseeded) return; // exact equality is the demo seed's property (docs/CONTRACT.md): needs TRAMP_SEED_CMD
    expect(todoVsGroupRow(todo, mine, AURORE)).toEqual([]);
    expect(todoVsGroupRow(todo, marcs, AURORE)).toEqual([]);
  });

  live("SEAM-041 Group's top total is the sum of its rows; each row equals its entity summary", async () => {
    const g = await ok<Group>("marc", "/v1/group", "getGroup");
    expect(g.shown && g.entities.length).toBeGreaterThanOrEqual(2);
    expect(groupTotalVsRows(g)).toEqual([]);
    if (!g.shown) return;
    for (const row of g.entities) {
      const s = await ok<EntitySummary>("marc", `/v1/entities/${row.entity.id}/summary?month=${g.month}`, "getEntitySummary");
      expect(summaryVsGroupRow(s, g), row.entity.id).toEqual([]);
    }
  });

  live("SEAM-042 the matched share is one number on To do, Matched, Group and the entity summary", async () => {
    const todo = await ok<Todo>("camille", "/v1/todo", "getTodo");
    expect(todo.entities.map((e) => e.id)).toEqual([AURORE]); // Camille's scope is Aurore: the scopes compared are equal
    const m = todo.matched.month;
    const mv = await ok<{ matched: Todo["matched"] }>("camille", `/v1/movements?entityId=${AURORE}&month=${m}`, "listMovements");
    const mvAll = await ok<{ matched: Todo["matched"] }>("camille", `/v1/movements?month=${m}`, "listMovements");
    const g = await ok<Group>("marc", `/v1/group?month=${m}`, "getGroup");
    const s = await ok<EntitySummary>("camille", `/v1/entities/${AURORE}/summary?month=${m}`, "getEntitySummary");
    expect(todo.matched.total).toBeGreaterThan(0); // positive control: the month has payments
    expect(
      matchedAcross([
        { screen: "To do", share: todo.matched },
        { screen: "Matched (Aurore)", share: mv.matched },
        { screen: "Matched (every entity in scope)", share: mvAll.matched },
        { screen: "Group row Aurore", share: g.shown ? g.entities.find((e) => e.entity.id === AURORE)?.matched : null },
        { screen: "Aurore summary", share: s.matched },
      ]),
    ).toEqual([]);
  });

  live("SEAM-043 the Group menu entry follows the organisation's entity count, for Camille and Marc", async () => {
    const people = [];
    for (const who of ["camille", "marc"] as const) {
      const me = Me.parse((await call(who, "/v1/me")).body);
      const group = await ok<Group>(who, "/v1/group", "getGroup");
      people.push({ who, me, group });
    }
    const marc = people[1]!.me;
    expect(marc.access.role === "finance_lead" || marc.access.role === "accountant").toBe(true); // he sees every entity
    expect(groupShownAcross(people, marc.entitiesInScope.length)).toEqual([]);
  });

  live("SEAM-044 every bill shows one stage on Bills, To do, Bill and Pay (Camille, each month with bills)", async () => {
    const todo = await ok<Todo>("camille", "/v1/todo", "getTodo");
    let compared = 0;
    for (const month of ["2026-11", "2026-12"]) {
      const list = await ok<BillList>("camille", `/v1/bills?month=${month}`, "listBills");
      for (const row of list.items) {
        const bill = await ok<BillDetail>("camille", `/v1/bills/${row.billId}`, "getBill");
        expect(billAcross(bill, { listRow: row, todoRow: todoBill(todo, row.billId) }), row.billId).toEqual([]);
        compared += 1;
      }
    }
    for (const t of todo.items) {
      if (t.kind !== "bill") continue;
      const bill = await ok<BillDetail>("camille", `/v1/bills/${t.billId}`, "getBill");
      expect(billAcross(bill, { todoRow: t }), t.billId).toEqual([]);
    }
    expect(compared).toBeGreaterThan(0); // positive control: the seed has bills
  });

  live("SEAM-045 a missing record and an out-of-scope record answer one error, with one wording, on every screen's read", async () => {
    const reads = [
      ["Bill", "/v1/bills/bill_nosuchbill1"],
      ["Payment", "/v1/movements/mv_nosuchmove1"],
      ["Entity summary", "/v1/entities/ent_nosuchent01/summary"],
      ["Entity summary, another centre", "/v1/entities/ent_lumen001/summary"],
      ["Rules, another centre", "/v1/entities/ent_lumen001/rules"],
    ] as const;
    const bodies: string[] = [];
    for (const [screen, path] of reads) {
      const a = await call("camille", path);
      expect(errorAnswerProblems(`${screen} ${path}`, a.status, a.body, ERROR_STATUS)).toEqual([]);
      expect((a.body as { error: { code: string } }).error.code, screen).toBe("not_found");
      bodies.push(JSON.stringify(Object.keys((a.body as { error: object }).error).sort()));
    }
    expect(new Set(bodies).size).toBe(1); // the out-of-scope body has the same keys as a missing record
    // positive control: the same reads with a real record answer 200
    expect((await call("camille", `/v1/entities/${AURORE}/summary`)).status).toBe(200);
  });
});
