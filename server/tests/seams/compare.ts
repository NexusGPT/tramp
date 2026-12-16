import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { ERROR_WORDING, ErrorCodeSchema, isGroupShown, percentHalfUp, sumMoney } from "@tramp/contracts";
import type { BillsApi, EntitiesApi, ErrorCode, Me, MatchedShare, PaymentsApi, TodoItem } from "@tramp/contracts";
import type { z } from "zod";

/**
 * The cross-screen comparisons of the seams lane (docs/CONTRACT.md "## Shared numbers", "## Errors",
 * "## Organisation model"). Each function takes what TWO OR MORE screens read and returns the list of
 * disagreements, in words; an empty list means the screens agree. The same functions run on the example data
 * the screens are built against and on the answers of the running service (seams.spec.ts).
 *
 * A comparison that cannot find the record on one side REPORTS it: a missing side is never an agreement.
 */

export type Todo = z.infer<typeof EntitiesApi.TodoResponse>;
export type Group = z.infer<typeof EntitiesApi.GroupResponse>;
export type EntitySummary = z.infer<typeof EntitiesApi.EntitySummary>;
export type BillList = z.infer<typeof BillsApi.ListBillsResponse>;
export type BillRow = z.infer<typeof BillsApi.BillRow>;
export type BillDetail = z.infer<typeof BillsApi.BillDetail>;
export type PaymentOrderAnswer = z.infer<typeof PaymentsApi.CreatePaymentOrderResponse>;
type TodoBill = Extract<TodoItem, { kind: "bill" }>;

const money = (m: { cents: number; currency: string }) => `${m.cents} ${m.currency}`;

/** One Group row for the entity, or a reason why there is not exactly one. */
export type GroupRow = Extract<Group, { shown: true }>["entities"][number];
export function groupRow(group: Group, entityId: string): { row: GroupRow | null; problem: string | null } {
  if (!group.shown) return { row: null, problem: `Group is not shown (${group.reason}), so it has no row for ${entityId}` };
  const rows = group.entities.filter((e) => e.entity.id === entityId);
  if (rows.length !== 1) return { row: null, problem: `Group has ${rows.length} rows for ${entityId}, expected 1` };
  return { row: rows[0] ?? null, problem: null };
}

/**
 * Seam 1. The waiting amount of To do equals the entity's Group row.
 * - always: the To do items of the entity, summed, equal the row (count and total);
 * - when To do covers exactly that entity: the To do header (todo.waitingCount, todo.waitingTotal) equals the row.
 * Holds when the person may act on every waiting row of the entity (docs/CONTRACT.md: true on the demo seed).
 */
export function todoVsGroupRow(todo: Todo, group: Group, entityId: string): string[] {
  const out: string[] = [];
  const { row, problem } = groupRow(group, entityId);
  if (problem || !row) return [problem ?? `no Group row for ${entityId}`];
  const mine = todo.items.filter((i) => i.entity.id === entityId);
  const count = mine.length;
  const total = sumMoney(mine.map((i) => i.amount));
  if (count !== row.waiting.count) out.push(`To do items of ${entityId}: ${count}, Group row count: ${row.waiting.count}`);
  if (total.cents !== row.waiting.total.cents) out.push(`To do items of ${entityId}: ${money(total)}, Group row total: ${money(row.waiting.total)}`);
  const onlyThisEntity = todo.entities.length === 1 && todo.entities[0]?.id === entityId;
  if (onlyThisEntity) {
    if (todo.waiting.count !== row.waiting.count) out.push(`To do header count ${todo.waiting.count} ≠ Group row count ${row.waiting.count}`);
    if (todo.waiting.total.cents !== row.waiting.total.cents)
      out.push(`To do header total ${money(todo.waiting.total)} ≠ Group row total ${money(row.waiting.total)}`);
    if (todo.waiting.oldestPaidOn !== row.waiting.oldestPaidOn)
      out.push(`To do oldest payment ${todo.waiting.oldestPaidOn} ≠ Group row oldest payment ${row.waiting.oldestPaidOn}`);
  }
  return out;
}

/** Group's top total is the sum of its rows, and each row's share is computed from those two numbers only. */
export function groupTotalVsRows(group: Group): string[] {
  if (!group.shown) return [];
  const out: string[] = [];
  const sum = sumMoney(group.entities.map((e) => e.waiting.total));
  const count = group.entities.reduce((n, e) => n + e.waiting.count, 0);
  if (sum.cents !== group.waiting.total.cents) out.push(`Group top total ${money(group.waiting.total)} ≠ sum of rows ${money(sum)}`);
  if (count !== group.waiting.count) out.push(`Group top count ${group.waiting.count} ≠ sum of row counts ${count}`);
  for (const e of group.entities) {
    const expected = percentHalfUp(e.waiting.total.cents, group.waiting.total.cents) ?? 0;
    if (e.shareOfWaitingPercent !== expected) out.push(`${e.entity.id} share ${e.shareOfWaitingPercent}% ≠ ${expected}%`);
    if (e.month !== group.month) out.push(`${e.entity.id} row month ${e.month} ≠ Group month ${group.month}`);
  }
  return out;
}

/** The entity summary screen and the entity's Group row are the same number (both count every approver's bills). */
export function summaryVsGroupRow(summary: EntitySummary, group: Group): string[] {
  const { row, problem } = groupRow(group, summary.entity.id);
  if (problem || !row) return [problem ?? "no row"];
  const out: string[] = [];
  const a = { month: summary.month, waiting: summary.waiting, matched: summary.matched, paidTwice: summary.paidTwiceCount, bills: summary.billsWaitingCount };
  const b = { month: row.month, waiting: row.waiting, matched: row.matched, paidTwice: row.paidTwiceCount, bills: row.billsWaitingCount };
  for (const k of Object.keys(a) as (keyof typeof a)[]) {
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(`summary ${k} ${JSON.stringify(a[k])} ≠ Group row ${k} ${JSON.stringify(b[k])}`);
  }
  return out;
}

/**
 * Seam 2. The matched share is one number wherever it shows (To do ring, Matched ring, Group row),
 * for the same month and the same entities. Each side is also checked against its own matched / total.
 */
export function matchedAcross(sides: readonly { screen: string; share: MatchedShare | null | undefined }[]): string[] {
  const out: string[] = [];
  if (sides.length < 2) return [`matched share needs two screens to compare, got ${sides.length}`];
  for (const s of sides) {
    if (!s.share) {
      out.push(`${s.screen}: no matched share`);
      continue;
    }
    const expected = percentHalfUp(s.share.matched, s.share.total);
    if (s.share.percent !== expected) out.push(`${s.screen}: ${s.share.matched} of ${s.share.total} shows ${s.share.percent}%, the rule gives ${expected}%`);
  }
  const [first, ...rest] = sides;
  for (const s of rest) {
    if (!first?.share || !s.share) continue;
    for (const k of ["month", "matched", "total", "percent"] as const) {
      if (first.share[k] !== s.share[k]) out.push(`${first.screen} ${k} ${String(first.share[k])} ≠ ${s.screen} ${k} ${String(s.share[k])}`);
    }
  }
  return out;
}

/**
 * Seam 3. The Group menu entry and the Group screen exist exactly when the organisation has two or more entities.
 * `orgEntityCount` comes from a person who sees the whole organisation (a finance lead or accountant).
 */
export function groupShownAcross(people: readonly { who: string; me: Me; group: Group }[], orgEntityCount: number): string[] {
  const out: string[] = [];
  const expected = isGroupShown(orgEntityCount);
  const orgs = new Set(people.map((p) => p.me.organisation.id));
  if (orgs.size !== 1) out.push(`the people compared belong to ${orgs.size} organisations, expected 1`);
  for (const p of people) {
    if (p.me.groupShown !== expected) out.push(`${p.who}: menu groupShown ${p.me.groupShown}, the organisation has ${orgEntityCount} entities`);
    if (p.group.shown !== p.me.groupShown) out.push(`${p.who}: menu groupShown ${p.me.groupShown} but GET /v1/group shown ${p.group.shown}`);
    if (p.group.shown) {
      const inScope = new Set(p.me.entitiesInScope.map((e) => e.id));
      const rows = p.group.entities.map((e) => e.entity.id);
      const extra = rows.filter((id) => !inScope.has(id));
      if (extra.length > 0) out.push(`${p.who}: Group rows outside the person's scope: ${extra.join(", ")}`);
      if (rows.length !== inScope.size) out.push(`${p.who}: ${rows.length} Group rows, ${inScope.size} entities in scope`);
    }
  }
  return out;
}

/**
 * Seam 4. One bill shows the same stage, step and amount on Bills (the list row), on To do (a bill row), on Bill,
 * and on Pay (Bill's payment preview, then the payment order).
 */
export function billAcross(
  bill: BillDetail,
  others: { listRow?: BillRow | undefined; todoRow?: TodoBill | undefined; paymentOrder?: PaymentOrderAnswer | undefined },
): string[] {
  const out: string[] = [];
  const id = bill.billId;
  // A draft with no total has no approval steps yet (BillDetail.approval null) and maybe no amount: a step or an
  // amount is compared only when both sides hold one.
  const approval = bill.approval;
  const step = bill.stage === "to_approve" ? (approval?.currentStep ?? null) : null;
  if (!others.listRow && !others.todoRow && !others.paymentOrder) return [`${id}: no other screen to compare with`];
  const l = others.listRow;
  if (l) {
    if (l.billId !== id) out.push(`Bills row ${l.billId} compared with Bill ${id}`);
    if (l.stage !== bill.stage) out.push(`${id}: Bills stage ${l.stage} ≠ Bill stage ${bill.stage}`);
    if (l.step !== step) out.push(`${id}: Bills step ${String(l.step)} ≠ Bill step ${String(step)}`);
    if (approval && l.stepsTotal !== null && l.stepsTotal !== approval.stepsTotal) out.push(`${id}: Bills steps ${l.stepsTotal} ≠ Bill steps ${approval.stepsTotal}`);
    if (l.amount && bill.amount && l.amount.cents !== bill.amount.cents) out.push(`${id}: Bills amount ${money(l.amount)} ≠ Bill amount ${money(bill.amount)}`);
    if (l.dueOn !== bill.dueOn) out.push(`${id}: Bills due ${l.dueOn} ≠ Bill due ${bill.dueOn}`);
  }
  const t = others.todoRow;
  if (t) {
    if (t.billId !== id) out.push(`To do bill row ${t.billId} compared with Bill ${id}`);
    if (t.stage !== bill.stage) out.push(`${id}: To do stage ${t.stage} ≠ Bill stage ${bill.stage}`);
    if (approval && t.step !== approval.currentStep) out.push(`${id}: To do step ${t.step} ≠ Bill step ${String(approval.currentStep)}`);
    if (approval && t.stepsTotal !== approval.stepsTotal) out.push(`${id}: To do steps ${t.stepsTotal} ≠ Bill steps ${approval.stepsTotal}`);
    if (bill.amount && t.amount.cents !== bill.amount.cents) out.push(`${id}: To do amount ${money(t.amount)} ≠ Bill amount ${money(bill.amount)}`);
  }
  // Pay reads Bill's payment preview: present from to_pay on, absent before (the Pay button is not on screen).
  const payable = bill.stage === "to_pay" || bill.stage === "paid";
  if (payable && !bill.payment) out.push(`${id}: stage ${bill.stage} but no payment preview for Pay`);
  if (!payable && bill.payment) out.push(`${id}: stage ${bill.stage} but Pay already has a payment preview`);
  if (bill.payment && bill.amount && bill.payment.amount.cents !== bill.amount.cents) out.push(`${id}: Pay amount ${money(bill.payment.amount)} ≠ Bill amount ${money(bill.amount)}`);
  const po = others.paymentOrder;
  if (po) {
    if (po.paymentOrder.billId !== id) out.push(`payment order for ${po.paymentOrder.billId} compared with Bill ${id}`);
    if (!bill.payment) out.push(`${id}: a payment order exists but Bill shows no payment preview`);
    else {
      if (po.paymentOrder.amount.cents !== bill.payment.amount.cents) out.push(`${id}: payment order amount ${money(po.paymentOrder.amount)} ≠ Pay amount ${money(bill.payment.amount)}`);
      if (po.paymentOrder.toIban !== bill.payment.to.iban) out.push(`${id}: payment order to ${po.paymentOrder.toIban} ≠ Pay to ${bill.payment.to.iban}`);
      if (po.paymentOrder.reference !== bill.payment.reference) out.push(`${id}: payment order reference ${po.paymentOrder.reference} ≠ Pay reference ${bill.payment.reference}`);
    }
  }
  return out;
}

/** The To do bill row of a bill, if any. */
export function todoBill(todo: Todo, billId: string): TodoBill | undefined {
  return todo.items.find((i): i is TodoBill => i.kind === "bill" && i.billId === billId);
}

/** Seam 5a. Every code the service answers has exactly one screen wording, and the wordings are all different. */
export function wordingTableProblems(table: Readonly<Record<string, string>> = ERROR_WORDING): string[] {
  const out: string[] = [];
  const codes = ErrorCodeSchema.options;
  const keys = Object.keys(table).sort();
  if (JSON.stringify(keys) !== JSON.stringify([...codes].sort())) out.push(`wording keys ${keys.join(",")} ≠ codes ${[...codes].sort().join(",")}`);
  const words = Object.values(table);
  if (new Set(words).size !== words.length) out.push("two codes share one wording");
  for (const [c, w] of Object.entries(table)) if (w.trim().length === 0) out.push(`${c} has an empty wording`);
  return out;
}

/** Seam 5b. An error answer of the service: its code is in the vocabulary and its HTTP status is the code's status. */
export function errorAnswerProblems(route: string, status: number, body: unknown, statusOf: Record<ErrorCode, number>): string[] {
  const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
  const parsed = ErrorCodeSchema.safeParse(code);
  if (!parsed.success) return [`${route}: answer ${status} carries no known error code (${JSON.stringify(body)?.slice(0, 120)})`];
  if (statusOf[parsed.data] !== status) return [`${route}: code ${parsed.data} answered with ${status}, the contract says ${statusOf[parsed.data]}`];
  return [];
}

function swiftFiles(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const name of entries) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...swiftFiles(p));
    else if (name.endsWith(".swift")) out.push(p);
  }
  return out;
}

/**
 * Seam 5c. The iPhone shows one wording per code: each ERROR_WORDING sentence is written ONCE in the app sources,
 * all in one file outside Features/, and no screen (Features/**) writes any of them itself.
 * `appRoot` is ios/Tramp. A sentence written with other words is not found and is reported as missing.
 */
export function iosWordingProblems(appRoot: string): { problems: string[]; tableFile: string | null; filesRead: number } {
  const files = swiftFiles(appRoot);
  const problems: string[] = [];
  const homes = new Set<string>();
  for (const [code, words] of Object.entries(ERROR_WORDING)) {
    const literal = JSON.stringify(words); // the Swift string literal, quotes included
    const hits: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      let n = 0;
      for (let i = text.indexOf(literal); i !== -1; i = text.indexOf(literal, i + 1)) n += 1;
      for (let k = 0; k < n; k += 1) hits.push(relative(appRoot, f));
    }
    if (hits.length === 0) problems.push(`${code}: "${words}" is written nowhere in the app`);
    if (hits.length > 1) problems.push(`${code}: "${words}" is written ${hits.length} times (${hits.join(", ")})`);
    for (const h of hits) {
      homes.add(h);
      if (h.split(sep)[0] === "Features") problems.push(`${code}: a screen writes its own wording in ${h}`);
    }
  }
  if (homes.size > 1) problems.push(`the wordings are spread over ${homes.size} files: ${[...homes].sort().join(", ")}`);
  const [only] = [...homes];
  return { problems, tableFile: homes.size === 1 && only ? only : null, filesRead: files.length };
}
