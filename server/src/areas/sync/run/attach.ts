import type { AccountingPort, SoftwareLink } from "../../../adapters/accounting/port.js";
import type { FilesPort } from "../../../ports/index.js";
import type { Db } from "../adapters/db.js";

/** The files of a movement's matched documents (pair state sure or confirmed): "Receipt files go with the entry". */
export async function documentsOf(db: Db, entityId: string, movementId: string): Promise<Array<{ fileKey: string; fileName: string; contentType: string }>> {
  const r = await db.query(
    `SELECT d.file_key, d.file_name, d.content_type FROM pair p JOIN document d ON d.id = p.document_id
      WHERE p.entity_id = $1 AND p.movement_id = $2 AND p.state IN ('sure', 'confirmed') AND d.entity_id = $1 ORDER BY d.id`,
    [entityId, movementId],
  );
  return r.rows.map((x) => ({ fileKey: String(x.file_key), fileName: String(x.file_name), contentType: String(x.content_type) }));
}

/**
 * Attaches each document file to the entry. A file that cannot be read or attached does not undo the entry (the
 * software holds it): the item keeps `synced` and the message names the file, so the screen shows what is missing.
 */
export async function attachDocuments(db: Db, files: FilesPort, port: AccountingPort, link: SoftwareLink, entityId: string, movementId: string, remoteId: string): Promise<string | null> {
  const problems: string[] = [];
  for (const doc of await documentsOf(db, entityId, movementId)) {
    try {
      const bytes = await files.get(doc.fileKey);
      await port.attachFile(link, remoteId, { fileName: doc.fileName, contentType: doc.contentType, bytes });
    } catch (error) {
      problems.push(`${doc.fileName} not attached: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return problems.length === 0 ? null : problems.join("; ");
}
