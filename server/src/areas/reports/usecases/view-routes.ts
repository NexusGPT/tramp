import { dbOf, notFound, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { newV2Id } from "../db.js";
import { parseInput } from "../inputs.js";
import { deleteViewRow, findOwnView, ownViews, writeView } from "../stores/views.js";
import { builtInViews, CreateViewBody, isBuiltInViewId, ListViewsQuery, UpdateViewBody } from "../views.js";
import type { View } from "../views.js";
import { callOf } from "./context.js";

/**
 * The four saved-view requests (REP-29), small enough to share one file: they are one record's list, create, change
 * and delete, each owner-only (rightNote "own records only"). A view of another person answers not_found; a built-in
 * view answers not_allowed to a change or a delete.
 */
export async function listViews(ctx: UseCaseContext, query: unknown): Promise<{ views: View[] }> {
  const c = callOf(ctx);
  const q = parseInput(ListViewsQuery, query, "query");
  const own = await ownViews(c.pool, c.session.organisationId, c.session.personId, q.tableKey, q.surface);
  return { views: [...builtInViews(c.session.organisationId, q.tableKey, q.surface), ...own] };
}

export async function createView(ctx: UseCaseContext, body: unknown): Promise<View> {
  const c = callOf(ctx);
  const b = parseInput(CreateViewBody, body, "body");
  const view: View = { id: newV2Id("svw"), organisationId: c.session.organisationId, ownerPersonId: c.session.personId, builtIn: false, ...b, groupBy: b.groupBy, columns: b.columns };
  await withTransaction(dbOf(ctx), (client) => writeView(client, view, true));
  return view;
}

async function ownOrRefuse(ctx: UseCaseContext, viewId: string): Promise<View> {
  const c = callOf(ctx);
  if (isBuiltInViewId(viewId)) throw new ApiFailure("not_allowed", "a built-in view cannot be renamed, changed or deleted");
  const view = await findOwnView(c.pool, c.session.organisationId, c.session.personId, viewId);
  if (view === null) throw notFound();
  return view;
}

export async function updateView(ctx: UseCaseContext, viewId: string, body: unknown): Promise<View> {
  const b = parseInput(UpdateViewBody, body, "body");
  const view = await ownOrRefuse(ctx, viewId);
  const next: View = { ...view, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) } as View;
  await withTransaction(dbOf(ctx), (client) => writeView(client, next, false));
  return next;
}

export async function deleteView(ctx: UseCaseContext, viewId: string): Promise<{ id: string }> {
  await ownOrRefuse(ctx, viewId);
  await deleteViewRow(callOf(ctx).pool, viewId);
  return { id: viewId };
}
