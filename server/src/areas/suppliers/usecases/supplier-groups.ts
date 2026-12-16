import { notFound } from "../../../core/index.js";
import { deleteGroup, insertGroup, listGroups, updateGroup } from "../adapters/catalog-store.js";
import { newV2Id, parseOr400 } from "../domain/basics.js";
import { GroupBody } from "../domain/schemas.js";
import type { Deps } from "./deps.js";

/**
 * The supplier groups of SUP-02 (vendors.md:308), right `change_rules` on every route: a named filter (operator,
 * value) over the supplier list. The four requests are one record's list, create, change and delete.
 */
export async function listSupplierGroups(d: Deps): Promise<Record<string, unknown>> {
  return { groups: await listGroups(d.db.pool, d.session.organisationId) };
}

export async function createSupplierGroup(d: Deps, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(GroupBody, body);
  const id = newV2Id("sgr");
  const group = { id, name: b.name, operator: b.operator ?? null, value: b.value ?? null };
  await insertGroup(d.db.pool, { ...group, organisationId: d.session.organisationId });
  return { id, group };
}

export async function updateSupplierGroup(d: Deps, groupId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(GroupBody, body);
  const group = { id: groupId, name: b.name, operator: b.operator ?? null, value: b.value ?? null };
  if (!(await updateGroup(d.db.pool, d.session.organisationId, group))) throw notFound();
  return { id: groupId, group };
}

export async function deleteSupplierGroup(d: Deps, groupId: string): Promise<Record<string, unknown>> {
  if (!(await deleteGroup(d.db.pool, d.session.organisationId, groupId))) throw notFound();
  return { id: groupId, deleted: true };
}
