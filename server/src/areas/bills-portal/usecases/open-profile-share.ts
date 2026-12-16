/**
 * openProfileShare: what `GET /share/{token}` shows (svc-bills-intake's route calls this and adds nothing). A stranger
 * holding the link sees the supplier's own profile and the parts it shared; never the name of an organisation or
 * entity that pays it (bill-pay.md section 9, "A client's name leaks into a share link"), and never a national number
 * (a person's identity number stays with the payer's finance leads). Each opening is recorded.
 * An unknown, revoked or ended link answers 404 not_found, the same for each. The part `files` shows nothing yet:
 * no store holds a supplier's own files.
 */
import { notFound } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import type { Clock } from "../../../ports/index.js";
import { tokenHash, tokenShaped } from "../adapters/portal-tokens.js";

export interface SharedProfile {
  supplier: { name: string };
  details?: { name: string; email: string | null };
  bankAccounts?: string[];
  tax?: { enterpriseNumber: string | null; vatNumber: string | null };
  endsOn: string;
}

interface Shared {
  id: string;
  ends_on: string;
  revoked: boolean;
  what: string[];
  name: string;
  email: string | null;
  known_ibans: string[];
  enterprise_number: string | null;
  vat_number: string | null;
}

export async function openProfileShare(db: CoreDatabase, clock: Clock, token: string): Promise<SharedProfile> {
  if (!tokenShaped(token)) throw notFound();
  const share = (
    await db.pool.query<Shared>(
      `SELECT ps.id, ps.ends_on::text AS ends_on, ps.revoked_at IS NOT NULL AS revoked, ps.what, s.name, s.email, s.known_ibans, s.enterprise_number, s.vat_number
       FROM profile_share ps JOIN supplier s ON s.id = ps.supplier_id AND s.organisation_id = ps.organisation_id
       WHERE ps.token_sha256 = $1`,
      [tokenHash(token)],
    )
  ).rows[0];
  if (!share || share.revoked || share.ends_on < clock.today()) throw notFound();
  await db.pool.query(`UPDATE profile_share SET openings = COALESCE(openings, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', $2::text)) WHERE id = $1`, [share.id, clock.now()]);
  const parts = new Set(share.what);
  const page: SharedProfile = { supplier: { name: share.name }, endsOn: share.ends_on };
  if (parts.has("details")) page.details = { name: share.name, email: share.email };
  if (parts.has("bank_account")) page.bankAccounts = share.known_ibans;
  if (parts.has("tax")) page.tax = { enterpriseNumber: share.enterprise_number, vatNumber: share.vat_number };
  return page;
}
