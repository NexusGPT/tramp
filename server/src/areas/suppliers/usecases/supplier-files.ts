import { z } from "zod";
import { notFound } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import { getSupplierRow } from "../adapters/supplier-store.js";
import { newV2Id, parseOr400 } from "../domain/basics.js";
import { SUP_CONTRACT_FILE_MAX_BYTES } from "../domain/constants.js";
import { FileInput } from "../domain/schemas.js";
import type { Deps } from "./deps.js";

const FileType = z.enum(["contract", "vat_certificate", "register_extract", "bank_certificate", "insurance_certificate", "questionnaire", "security_report", "privacy_policy", "other"]);
const AddBody = z.object({ file: FileInput, type: FileType, contractId: z.string().regex(/^ctr_[0-9a-z]{6,40}$/).nullish(), expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish() }).strict();

/**
 * The supplier's files of SUP-10 (vendors.md:306): list, add, and a new version of one. The bytes go to the file
 * store under the organisation; the row keeps the key, type, version and end date. A file over
 * SUP_CONTRACT_FILE_MAX_BYTES answers `invalid`.
 */
export async function listFiles(d: Deps, supplierId: string): Promise<Record<string, unknown>> {
  const { pool } = d.db;
  if ((await getSupplierRow(pool, d.session.organisationId, supplierId)) === null) throw notFound();
  const r = await pool.query(
    `SELECT id, type, contract_id AS "contractId", version, version_group AS "versionGroup", to_char(expires_on, 'YYYY-MM-DD') AS "expiresOn",
            regexp_replace(file_key, '^.*/', '') AS "fileName" FROM supplier_file WHERE organisation_id = $1 AND supplier_id = $2 ORDER BY version_group, version`,
    [d.session.organisationId, supplierId],
  );
  return { supplierId, files: r.rows };
}

export async function addFile(d: Deps, supplierId: string, body: unknown, versionOf: string | null = null): Promise<Record<string, unknown>> {
  const b = parseOr400(AddBody, body);
  const { pool } = d.db;
  const { organisationId, entityIds, personId } = d.session;
  if ((await getSupplierRow(pool, organisationId, supplierId)) === null) throw notFound();
  if (b.contractId) {
    const c = await pool.query(`SELECT 1 FROM contract WHERE id = $1 AND organisation_id = $2 AND supplier_id = $3 AND entity_id = ANY($4::text[])`, [b.contractId, organisationId, supplierId, entityIds]);
    if ((c.rowCount ?? 0) === 0) throw notFound();
  }
  let version = 1;
  let group: string | null = null;
  if (versionOf !== null) {
    const prev = (await pool.query<{ grp: string }>(`SELECT COALESCE(version_group, id) AS grp FROM supplier_file WHERE organisation_id = $1 AND supplier_id = $2 AND id = $3`, [organisationId, supplierId, versionOf])).rows[0];
    if (!prev) throw notFound();
    group = prev.grp;
    const top = await pool.query<{ v: string | null }>(`SELECT max(version) AS v FROM supplier_file WHERE organisation_id = $1 AND (version_group = $2 OR id = $2)`, [organisationId, group]);
    version = Number(top.rows[0]?.v ?? 1) + 1;
  }
  const bytes = Buffer.from(b.file.contentBase64, "base64");
  if (bytes.length > SUP_CONTRACT_FILE_MAX_BYTES) throw new ApiFailure("invalid", `the file is over ${SUP_CONTRACT_FILE_MAX_BYTES / 1_000_000} MB`, { fields: [{ path: "/file", problem: "too large" }] });
  const id = newV2Id("sfl");
  const key = `${organisationId}/suppliers/${supplierId}/${id}/${b.file.fileName.replace(/[^A-Za-z0-9._-]/g, "_")}`;
  await d.ports.files.put({ key, bytes: new Uint8Array(bytes), contentType: b.file.contentType });
  await pool.query(
    `INSERT INTO supplier_file (id, organisation_id, supplier_id, contract_id, type, type_source, version, version_group, file_key, expires_on, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, 'person', $6, $7, $8, $9, $10)`,
    [id, organisationId, supplierId, b.contractId ?? null, b.type, version, group ?? id, key, b.expiresOn ?? null, personId],
  );
  return { id, file: { id, type: b.type, version, versionGroup: group ?? id, expiresOn: b.expiresOn ?? null } };
}
