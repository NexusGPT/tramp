import type { CoreDatabase } from "../../../core/index.js";
import { idWith, iso, storeCall } from "./store-call.js";

/**
 * identity_provider (idp_): a SAML provider. Its own entity id (a URI) is stored in idp_entity_id since schema round 3.
 */
export interface ProviderView {
  id: string;
  kind: string;
  preset: string | null;
  name: string | null;
  metadataUrl: string | null;
  metadataFileKey: string | null;
  certificateSha256: string | null;
  state: string;
  domains: Array<{ id: string; domain: string; verified: boolean; dnsToken: string | null }>;
}

type ProviderRow = { id: string; kind: string; preset: string | null; name: string | null; metadata_url: string | null; metadata_file_key: string | null; certificate_sha256: string | null; state: string };
type DomainRow = { id: string; domain: string; provider_id: string; verified_at: Date | null; dns_token: string | null };

export async function listProviderViews(db: CoreDatabase, organisationId: string, onlyId?: string): Promise<ProviderView[]> {
  return storeCall("identity_provider", async () => {
    const providers = (
      await db.pool.query<ProviderRow>(
        `SELECT id, kind, preset, name, metadata_url, metadata_file_key, certificate_sha256, state FROM identity_provider
         WHERE organisation_id = $1 AND ($2::text IS NULL OR id = $2) ORDER BY created_at, id`,
        [organisationId, onlyId ?? null],
      )
    ).rows;
    const domains = (await db.pool.query<DomainRow>(`SELECT id, domain, provider_id, verified_at, dns_token FROM email_domain WHERE organisation_id = $1 ORDER BY domain`, [organisationId])).rows;
    return providers.map((p) => ({
      id: p.id,
      kind: p.kind,
      preset: p.preset,
      name: p.name,
      metadataUrl: p.metadata_url,
      metadataFileKey: p.metadata_file_key,
      certificateSha256: p.certificate_sha256,
      state: p.state,
      domains: domains.filter((d) => d.provider_id === p.id).map((d) => ({ id: d.id, domain: d.domain, verified: d.verified_at !== null, dnsToken: d.dns_token })),
    }));
  });
}

export async function insertProvider(
  db: CoreDatabase,
  p: { id: string; organisationId: string; kind: "saml"; preset: string | null; name: string; metadataUrl: string | null; metadataFileKey: string | null; idpEntityId: string; certificateSha256: string; now: string },
): Promise<string> {
  const id = p.id;
  await storeCall("identity_provider", () =>
    db.pool.query(
      `INSERT INTO identity_provider (id, organisation_id, kind, preset, name, metadata_url, metadata_file_key, idp_entity_id, certificate_sha256, state, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active', $10)`,
      [id, p.organisationId, p.kind, p.preset, p.name, p.metadataUrl, p.metadataFileKey, p.idpEntityId, p.certificateSha256, p.now],
    ),
  );
  return id;
}

export async function disconnectProvider(db: CoreDatabase, organisationId: string, providerId: string): Promise<void> {
  await storeCall("identity_provider", async () => {
    await db.pool.query(`UPDATE identity_provider SET state = 'disconnected' WHERE id = $1 AND organisation_id = $2`, [providerId, organisationId]);
    await db.pool.query(`DELETE FROM email_domain WHERE provider_id = $1 AND organisation_id = $2`, [providerId, organisationId]);
  });
}

