import { revokeTokensOfLink } from "../adapters/dev-token-store.js";
/**
 * Ends every live token of one AI tool link (DEV-34). ai-agents.md owns the link and its revoke route
 * (`DELETE /v1/ai-tools/{linkId}`); its use case calls this in the same transaction as it writes `revoked_at`.
 */
export async function revokeLinkTokens(db: Parameters<typeof revokeTokensOfLink>[0], organisationId: string, linkId: string, at: string): Promise<number> {
  return revokeTokensOfLink(db, organisationId, linkId, at);
}
