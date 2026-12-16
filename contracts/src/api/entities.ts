import { z } from "zod";
import { BillId, EntityId, IsoDate, IsoMonth, Money } from "../primitives.js";
import { EntityRef, MatchedShare, PersonRef, TodoItem, WaitingSummary } from "./views.js";

export const TodoQuery = z
  .object({ entityId: EntityId.optional().describe("The entity chip; absent = every entity in scope.") })
  .strict();

/** One card of the To do header, per kind. Cards are sums of `items` of that kind: never a second count. */
export const TodoCard = z
  .object({
    kind: z.enum(["document", "bill", "paid_twice", "pair"]),
    count: z.number().int().min(0),
    total: Money,
    lateCount: z.number().int().min(0),
  })
  .strict();

/**
 * A row of another area on Home (mobile-app.md 4.2, APP-03): additive to version 1, never a version 1 kind. Each
 * owner part gives its rows (registerTodoProvider); svc-mobile-home merges them into the cards below. The amount is
 * in the row's own currency; a card's total adds only the rows in the organisation's reporting currency.
 */
export const AreaTodoRow = z
  .object({
    kind: z.string().min(1).max(60).describe("A kind of mobile-app.md 4.2 (approval, expense, pay_back, close_task, …)."),
    ownerArea: z.string().min(1).max(60),
    subjectType: z.string().min(1).max(60),
    subjectId: z.string().regex(/^[a-z][a-z0-9]{0,7}_[0-9a-z]{6,40}$/),
    title: z.string().min(1).max(200),
    amount: z.object({ cents: z.number().int().min(0), currency: z.string().regex(/^[A-Z]{3}$/) }).strict().nullable(),
    dueOn: IsoDate.nullable(),
    late: z.boolean(),
  })
  .strict();
export const AreaTodoCard = z
  .object({
    card: z.enum(["to_approve", "mine_to_complete", "tasks"]),
    count: z.number().int().min(0),
    total: z.object({ cents: z.number().int().min(0), currency: z.string().regex(/^[A-Z]{3}$/) }).strict().nullable().describe("To approve and Mine to complete only; Tasks counts."),
    rows: z.array(AreaTodoRow),
  })
  .strict();

/**
 * A foreign bill of this person's To do with no euro value (docs/CORE-SEAMS-V2.md "A foreign bill in To do"): no ECB
 * rate on or before its date is known, so it is out of `items` and of every euro total, and listed here instead.
 */
export const ForeignTodoBill = z
  .object({
    billId: BillId,
    own: z.object({ cents: z.number().int().min(0), currency: z.string().regex(/^[A-Z]{3}$/) }).strict().nullable().describe("The bill's own amount and currency; null: not known (never shown as a made-up figure)."),
    euro: Money.nullable().describe("Its euro value at the ECB rate of its date; null: no rate known."),
    rateDate: IsoDate.nullable().describe("The date of the ECB rate used; null: no rate known."),
  })
  .strict();

export const TodoResponse = z
  .object({
    today: IsoDate,
    person: PersonRef,
    entities: z.array(EntityRef).describe("Entities in scope; the screen shows the chip only when there are two or more."),
    waiting: WaitingSummary.describe("Shared number 1 for this person: count = items.length, total = sum of items[].amount."),
    matched: MatchedShare.describe("Shared number 2 for the current month, entities in scope."),
    cards: z.array(TodoCard).length(4).describe("Always in the order document, bill, paid_twice, pair."),
    items: z.array(TodoItem).describe("Most urgent first: late, then by days since payment or days to due date."),
    areaCards: z
      .array(AreaTodoCard)
      .length(3)
      .optional()
      .describe("Version 2: every other area's rows for this person, in the order To approve, Mine to complete, Tasks (mobile-app.md 4.2). Absent when no area gives a row and none failed, so version 1's answer is unchanged."),
    unavailableKinds: z.array(z.string()).optional().describe("Version 2: the kinds (or areas) whose owner part failed; the other cards still show."),
    foreignBills: z.array(ForeignTodoBill).optional().describe("Foreign bills with no euro value (no ECB rate known): out of items and totals, never hidden. Absent when there is none."),
  })
  .strict();

export const EntityParams = z.object({ entityId: EntityId }).strict();
export const MonthQuery = z.object({ month: IsoMonth.optional().describe("Absent = the current month.") }).strict();

export const EntitySummary = z
  .object({
    entity: EntityRef,
    month: IsoMonth,
    waiting: WaitingSummary.describe("Shared number 1 for the whole entity (bills waiting on any approver)."),
    matched: MatchedShare,
    paidTwiceCount: z.number().int().min(0),
    billsWaitingCount: z.number().int().min(0),
    people: z.array(PersonRef).describe("Members of this entity (not the finance leads or accountants)."),
    connectionAlert: z
      .object({ kind: z.enum(["bank", "mailbox"]), state: z.enum(["ends_soon", "expired", "not_connected"]), on: IsoDate.nullable() })
      .strict()
      .nullable()
      .describe("The worst connection state of the entity, e.g. 'bank link ends 6 Dec'."),
  })
  .strict();

export const GroupResponse = z.discriminatedUnion("shown", [
  z
    .object({
      shown: z.literal(true),
      month: IsoMonth,
      waiting: WaitingSummary.describe("Sum of the rows below; never computed a second way."),
      entities: z.array(
        EntitySummary.extend({
          shareOfWaitingPercent: z.number().int().min(0).max(100).describe("round-half-up(100 × row total / group total)."),
        }),
      ),
    })
    .strict(),
  z
    .object({ shown: z.literal(false), reason: z.literal("single_entity").describe("Group appears only with two or more entities.") })
    .strict(),
]);
