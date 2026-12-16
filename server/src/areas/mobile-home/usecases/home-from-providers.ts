import { EntitiesApi } from "@tramp/contracts";
import type { z } from "zod";
import { todoProviders, type Session } from "../../../ports/index.js";
import { mergeHome, type HomeRow } from "../domain/home-cards.js";

type AreaCard = z.infer<typeof EntitiesApi.AreaTodoCard>;
const PERSON = EntitiesApi.AreaTodoRow.shape.subjectId;
const ENTITY = EntitiesApi.AreaTodoRow.shape.subjectId;
/**
 * A provider's row: the contract's row, plus whom it waits on (`forPersonId`), the company it belongs to
 * (`entityId`), whose own item it is, and the purchase-request "sent back" flag. Both `forPersonId` and `entityId`
 * are REQUIRED: a row without them is refused like any malformed row (its kind shows "Could not load", logged), so a
 * provider that forgets them never shows one person's item to every caller. A row marked for another person, or of a
 * company outside the caller's scope (or outside the entity chip), is dropped and logged (mobile-app.md section 9:
 * "Home shows a row of another entity").
 */
const PROVIDER_ROW = EntitiesApi.AreaTodoRow.extend({ forPersonId: PERSON, entityId: ENTITY, subjectOwnerPersonId: PERSON.nullable().optional(), sentBack: EntitiesApi.AreaTodoRow.shape.late.optional() }).strip();

/**
 * APP-03, the version 2 half of GET /v1/todo: every area's rows for this person (registerTodoProvider), merged by
 * mergeHome into To approve, Mine to complete and Tasks. Version 1's four kinds stay in the answer's own fields.
 * A provider that fails, or a row that does not have the row shape, is named in unavailableKinds and logged; the
 * other cards still show (I1 "A kind whose owner part fails shows Could not load <card>").
 */
export async function homeFromProviders(session: Session, scope: readonly string[], reportingCurrency: string, log: (msg: string, facts: Record<string, unknown>) => void): Promise<{ areaCards: AreaCard[]; unavailableKinds: string[] }> {
  const rows: HomeRow[] = [];
  const unavailable = new Set<string>();
  await Promise.all(
    todoProviders().map(async ({ area, provider }) => {
      try {
        for (const raw of await provider.rowsFor({ session, entityIds: scope })) {
          const parsed = PROVIDER_ROW.safeParse(raw);
          if (!parsed.success) {
            unavailable.add(String(raw.kind));
            log("todo.row_refused", { area, kind: raw.kind, issues: parsed.error.issues.map((i) => i.message) });
            continue;
          }
          const r = parsed.data;
          if (r.forPersonId !== session.personId) {
            log("todo.row_for_another_person", { area, kind: r.kind, subjectId: r.subjectId });
            continue;
          }
          if (!scope.includes(r.entityId)) {
            log("todo.row_of_another_entity", { area, kind: r.kind, subjectId: r.subjectId });
            continue;
          }
          const { entityId: _entity, ...row } = r;
          rows.push({ ...row, subjectOwnerPersonId: r.subjectOwnerPersonId ?? null, sentBack: r.sentBack ?? false });
        }
      } catch (error) {
        unavailable.add(area);
        log("todo.provider_failed", { area, error: error instanceof Error ? error.message : String(error) });
      }
    }),
  );
  const home = mergeHome({ viewerId: session.personId, reportingCurrency, rows, unavailableKinds: [...unavailable] });
  const areaCards = home.cards
    .filter((c): c is typeof c & { card: AreaCard["card"] } => c.card !== "waiting")
    .map((c) => ({ card: c.card, count: c.count, total: c.total, rows: c.rows.map(({ kind, ownerArea, subjectType, subjectId, title, amount, dueOn, late }) => ({ kind, ownerArea, subjectType, subjectId, title, amount, dueOn, late })) }));
  return { areaCards, unavailableKinds: home.unavailableKinds };
}
