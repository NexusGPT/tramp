import type { CoreDatabase } from "../../core/index.js";
import type { Ports } from "../../ports/index.js";
import { parseIdpMetadata } from "./saml.js";
import type { IdpMetadata } from "./saml.js";
import { storeCall } from "./stores/store-call.js";

/**
 * The ACTIVE SAML provider of an id: its entity id from idp_entity_id, its certificate and sign-in address from the
 * metadata file (files store), or null. Read with no session
 * (the metadata and acs routes are open): the provider id alone names it, and only an active SAML one answers.
 */
export async function activeSamlProvider(db: CoreDatabase, files: Ports["files"], providerId: string): Promise<{ organisationId: string; idp: IdpMetadata } | null> {
  const row = await storeCall("identity_provider", async () =>
    (
      await db.pool.query<{ organisation_id: string; metadata_file_key: string | null; idp_entity_id: string | null }>(
        `SELECT organisation_id, metadata_file_key, idp_entity_id FROM identity_provider WHERE id = $1 AND kind = 'saml' AND state = 'active'`,
        [providerId],
      )
    ).rows[0],
  );
  if (!row || row.metadata_file_key === null || row.idp_entity_id === null) return null;
  const idp = parseIdpMetadata(new TextDecoder().decode(await files.get(row.metadata_file_key)));
  // The issuer every answer must name is the stored idp_entity_id, not what the file says today.
  return idp === null ? null : { organisationId: row.organisation_id, idp: { ...idp, entityId: row.idp_entity_id } };
}
