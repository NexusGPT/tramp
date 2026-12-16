import { formatEuro, V2 } from "@tramp/contracts";
import type { ReadMoney } from "@tramp/contracts";
import type { FilesPort } from "../../src/ports/index.js";
import type { ServerEnv } from "../../src/ports/env.js";
import type { Check } from "../check/report.js";
import { expectNone } from "../check/report.js";
import type { SeedRecords } from "../kit.js";
import { PDF_SIGNATURE, PNG_SIGNATURE, placeholderPdf, placeholderPhoto } from "./placeholders.js";

/**
 * The placeholder files of the seed, written through tramp's own file store (createFilesPort: the folder of
 * TRAMP_FILES_DIR, or the database's stored_file table), at the file keys the records name: every document,
 * every bill, the expected-document attachment of every sent request. An S3 store is not written: the seed
 * writes to this machine only. Run AFTER the rows are committed (stored_file is emptied by the load).
 */
export interface SeedFile {
  key: string;
  contentType: "application/pdf" | "image/png";
  bytes: Uint8Array;
}

/** A read total may be in another currency (ReadMoney): euros keep version 1's format, others the contract's formatter. */
const money = (m: ReadMoney | null): string | null => (m === null ? null : m.currency === "EUR" ? formatEuro({ cents: m.cents, currency: "EUR" }) : V2.formatMoney(m, "en-GB"));

export function seedFiles(r: SeedRecords): SeedFile[] {
  const supplierName = new Map(r.suppliers.map((s) => [s.id, s.name]));
  const photo = placeholderPhoto();
  const pdf = (key: string, title: string, lines: ReadonlyArray<[string, string | null]>): SeedFile => ({ key, contentType: "application/pdf", bytes: placeholderPdf(title, lines) });
  return [
    ...r.documents.map((d) =>
      d.contentType === "image/png"
        ? { key: d.fileKey, contentType: "image/png" as const, bytes: photo }
        : pdf(d.fileKey, `Invoice ${d.read?.invoiceNumber ?? d.id}`, [
            ["Supplier", d.read?.supplier ?? null], ["Date", d.read?.date ?? null], ["Total", money(d.read?.total ?? null)],
            ["VAT", money(d.read?.vat ?? null)], ["Reference", d.read?.reference ?? null], ["Bank account", d.read?.iban ?? null],
          ])),
    ...r.bills.map((b) =>
      b.source === "photo"
        ? { key: b.fileKey, contentType: "image/png" as const, bytes: photo }
        : pdf(b.fileKey, `Invoice ${b.number}`, [
            ["Supplier", supplierName.get(b.supplierId) ?? null], ["Issued", b.issuedOn], ["Due", b.dueOn], ["Total", money(b.total)],
            ["VAT", money(b.vat)], ["Reference", b.reference], ["Pay to", b.iban],
          ])),
    ...r.requests.map((q) => pdf(q.attachmentFileKey, "Expected document", [["Sent to", q.supplierEmail], ["Subject", q.subject]])),
  ];
}

/** Writes every file; answers what it did in one line. */
export async function storeSeedFiles(env: ServerEnv, files: FilesPort, list: readonly SeedFile[]): Promise<string> {
  if (env.TRAMP_FILES_MODE === "s3") return `files: none written (TRAMP_FILES_MODE=s3; the seed writes to this machine only), ${list.length} keys without bytes`;
  for (const f of list) await files.put({ key: f.key, bytes: f.bytes, contentType: f.contentType });
  const where = env.TRAMP_FILES_MODE === "disk" ? `folder ${env.TRAMP_FILES_DIR}` : "table stored_file";
  return `files: ${list.length} placeholders written (${where})`;
}

/** Reads every key back through the same store: each must hold a PDF or a PNG of the expected kind. */
export async function checkSeedFiles(env: ServerEnv, files: FilesPort, list: readonly SeedFile[]): Promise<Check[]> {
  if (env.TRAMP_FILES_MODE === "s3") return [];
  const bad: string[] = [];
  for (const f of list) {
    const bytes = await files.get(f.key).catch((e: unknown) => `${e instanceof Error ? e.message : String(e)}`);
    if (typeof bytes === "string") { bad.push(`${f.key}: ${bytes}`); continue; }
    const ok = f.contentType === "image/png"
      ? PNG_SIGNATURE.every((b, i) => bytes[i] === b)
      : Buffer.from(bytes.subarray(0, PDF_SIGNATURE.length)).toString("latin1") === PDF_SIGNATURE;
    if (!ok) bad.push(`${f.key}: not a ${f.contentType}`);
  }
  return [expectNone(`files read back that are missing or not the right kind, of ${list.length}`, bad)];
}
