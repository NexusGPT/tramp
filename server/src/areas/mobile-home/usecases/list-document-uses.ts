import { ApiFailure, type Session } from "../../../ports/index.js";
import type { DocumentUse } from "../adapters/document-uses-pg.js";

/**
 * GET /v1/documents/{documentId}/uses (listDocumentUses, APP-09): every item in scope that holds the same file.
 * A document outside the caller's entities answers not_found, as an absent one does.
 */
export async function listDocumentUses(session: Session, documentId: string, read: (q: { documentId: string; entityIds: readonly string[] }) => Promise<DocumentUse[] | null>): Promise<{ documentId: string; uses: DocumentUse[] }> {
  const uses = await read({ documentId, entityIds: session.entityIds });
  if (uses === null) throw new ApiFailure("not_found", "We could not find this.");
  return { documentId, uses };
}
