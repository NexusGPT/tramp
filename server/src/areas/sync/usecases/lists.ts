import { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { writeChartList } from "../adapters/chart-store.js";
import { parse } from "./parse.js";

/** docs/spec/accounting-sync.md section 7 LIST_UPLOAD_MAX: "An interface upload takes at most 500 items, all or nothing." */
export const LIST_UPLOAD_MAX = 500;

/** The lists this part stores as chart options: the ledger accounts and the VAT codes (the coding area's stores). */
const KINDS: Record<string, { kind: "ledger_account" | "vat_code"; name: string }> = { accounts: { kind: "ledger_account", name: "Ledger account" }, "tax-codes": { kind: "vat_code", name: "VAT code" } };
const NOT_STORED: Record<string, string> = {
  suppliers: "a supplier's software id needs supplier_link.connection_id and remote_id (the store holds neither; schema seam)",
  entities: "an entity's software id needs a remote id on the entity (no store holds it; schema seam)",
  fields: "a custom field list needs its options' field mapping from the coding area (svc-coding)",
  "field-options": "a custom field list needs its options' field mapping from the coding area (svc-coding)",
  "tax-rates": "a tax rate list has no store (the coding area keeps VAT codes, not rates)",
};

const kindOf = (list: string) => {
  const k = KINDS[list];
  if (k) return k;
  if (NOT_STORED[list]) throw new ApiFailure("not_built", `${list}: ${NOT_STORED[list]}`);
  throw new ApiFailure("not_found", "no such list");
};

const Item = z.object({ remoteId: z.string().trim().min(1).max(200), code: z.string().trim().min(1).max(100), name: z.string().trim().min(1).max(300), entityRemoteIds: z.array(z.string()).max(50).optional() }).strict();
export const UploadBody = z.object({ items: z.array(Item).min(1).max(LIST_UPLOAD_MAX) }).strict();

/** uploadAccountingList (SYNC-29): up to 500 items, all or nothing; a program's options are visible for all its entities. */
export async function uploadAccountingList(ctx: UseCaseContext, list: string, rawBody: unknown): Promise<{ id: string; stored: number }> {
  const session = sessionOf(ctx);
  const k = kindOf(list);
  const body = parse(UploadBody, rawBody);
  const stored = await withTransaction(dbOf(ctx), (tx) =>
    writeChartList(tx, { organisationId: session.organisationId, entityId: null, provider: "interface", origin: "accounting_software",
      list: { kind: k.kind, remoteId: list, name: k.name, options: body.items.map((i) => ({ remoteId: i.remoteId, code: i.code, name: i.name })) } }),
  );
  return { id: session.organisationId, stored };
}

/** listAccountingList: the stored options of the list, in code order, 500 per page after `cursor` (a code). */
export async function listAccountingList(ctx: UseCaseContext, list: string, rawQuery: unknown) {
  const session = sessionOf(ctx);
  const k = kindOf(list);
  const q = parse(z.object({ cursor: z.string().optional(), entityRemoteId: z.string().optional() }).strict(), rawQuery ?? {});
  const r = await dbOf(ctx).pool.query(
    `SELECT o.id, o.code, o.name, o.visible, o.external_ref FROM field_option o JOIN accounting_field f ON f.id = o.field_id
      WHERE f.organisation_id = $1 AND f.kind = $2 AND o.external_ref LIKE 'interface:%' AND ($3::text IS NULL OR o.code > $3) ORDER BY o.code LIMIT ${LIST_UPLOAD_MAX}`,
    [session.organisationId, k.kind, q.cursor ?? null],
  );
  const items = r.rows.map((o) => ({ remoteId: String(o.external_ref).slice("interface:".length), code: o.code, name: o.name, visible: o.visible }));
  return { items, nextCursor: items.length === LIST_UPLOAD_MAX ? (items.at(-1)?.code ?? null) : null };
}

export const UpdateItemBody = z.object({ visibility: z.enum(["visible", "hidden"]).optional(), name: z.string().trim().min(1).max(300).optional() }).strict();

/** updateList / deleteList: one option of the organisation's list by its software id; another organisation's: not_found. */
export async function changeAccountingListItem(ctx: UseCaseContext, list: string, remoteId: string, rawBody: unknown, remove: boolean) {
  const session = sessionOf(ctx);
  const k = kindOf(list);
  const body = remove ? {} : parse(UpdateItemBody, rawBody);
  const r = await dbOf(ctx).pool.query(
    `UPDATE field_option o SET visible = CASE WHEN $4 THEN false WHEN $5::text IS NULL THEN o.visible ELSE $5 = 'visible' END, name = coalesce($6, o.name)
       FROM accounting_field f WHERE f.id = o.field_id AND f.organisation_id = $1 AND f.kind = $2 AND o.external_ref = 'interface:' || $3
     RETURNING o.id, o.code, o.name, o.visible`,
    [session.organisationId, k.kind, remoteId, remove, "visibility" in body ? (body.visibility ?? null) : null, "name" in body ? (body.name ?? null) : null],
  );
  if (!r.rows[0]) throw new ApiFailure("not_found", "no such record");
  return { id: String(r.rows[0].id), remoteId, code: r.rows[0].code, name: r.rows[0].name, visible: r.rows[0].visible };
}
