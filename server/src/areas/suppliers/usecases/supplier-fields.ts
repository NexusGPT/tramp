import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { deleteField, insertField, listFields, updateField } from "../adapters/catalog-store.js";
import { newV2Id, parseOr400 } from "../domain/basics.js";
import { FieldBody } from "../domain/schemas.js";
import type { Deps } from "./deps.js";

/**
 * The custom supplier fields of SUP-09 (vendors.md:304), right `change_rules`: list, create, change, delete. A
 * field's type never changes (vendors.md section 7): a PATCH naming another type answers `invalid`. A select needs
 * its options.
 */
export async function listSupplierFields(d: Deps): Promise<Record<string, unknown>> {
  return { fields: await listFields(d.db.pool, d.session.organisationId) };
}

export async function createSupplierField(d: Deps, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(FieldBody, body);
  if ((b.type === "select" || b.type === "multi_select") && !(b.options && b.options.length > 0)) throw new ApiFailure("invalid", "a select field needs its options", { fields: [{ path: "/options", problem: "empty" }] });
  const id = newV2Id("sfd");
  const field = { id, name: b.name, description: b.description ?? null, type: b.type, options: b.options ?? null, expires: b.expires ?? false };
  await insertField(d.db.pool, { ...field, organisationId: d.session.organisationId });
  return { id, field };
}

export async function updateSupplierField(d: Deps, fieldId: string, body: unknown): Promise<Record<string, unknown>> {
  const b = parseOr400(FieldBody, body);
  const current = (await listFields(d.db.pool, d.session.organisationId)).find((f) => f.id === fieldId);
  if (!current) throw notFound();
  if (current.type !== b.type) throw new ApiFailure("invalid", "a field's type never changes: make a new field", { fields: [{ path: "/type", problem: `stays ${current.type}` }] });
  await updateField(d.db.pool, d.session.organisationId, { id: fieldId, name: b.name, description: b.description ?? null, options: b.options ?? null });
  return { id: fieldId, field: { ...current, name: b.name, description: b.description ?? null, options: b.options ?? null } };
}

export async function deleteSupplierField(d: Deps, fieldId: string): Promise<Record<string, unknown>> {
  if (!(await deleteField(d.db.pool, d.session.organisationId, fieldId))) throw notFound();
  return { id: fieldId, deleted: true };
}
