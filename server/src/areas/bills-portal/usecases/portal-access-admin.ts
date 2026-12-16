/**
 * Taking portal access away, for the staff routes of other parts to call (svc-suppliers, svc-bills-intake). Each ends
 * the live portal sessions it touches (`portal_session.revoked_at`): the next portal call answers 401. Neither
 * deletes the `portal_person` row, so a supplier's billing email does not bring the access back at the next sign-in
 * (adapters/portal-people.ts); only an invite does. The caller's route files the event row of its own session.
 * - removePortalPerson: the portal person speaks for no supplier any more.
 * - revokeSupplierPortalAccess: no portal person of the organisation speaks for this supplier any more, and the
 *   supplier's portal state is `none`.
 * - detachPortalEmail: the portal person of one address no longer speaks for this supplier (a billing email that
 *   changed, a contact removed); its sessions holding the supplier end. Other addresses keep their access.
 */
import { notFound, withTransaction } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import { addSuppliersIn } from "../adapters/portal-people.js";
import { endSessions } from "../adapters/portal-tokens.js";

export async function removePortalPerson(db: CoreDatabase, input: { organisationId: string; portalPersonId: string; at: string }): Promise<{ sessionsEnded: number }> {
  return withTransaction(db, async (tx) => {
    const removed = await tx.query(`UPDATE portal_person SET supplier_ids = '{}' WHERE id = $1 AND organisation_id = $2`, [input.portalPersonId, input.organisationId]);
    if ((removed.rowCount ?? 0) === 0) throw notFound();
    return { sessionsEnded: await endSessions(tx, { portalPersonId: input.portalPersonId }, input.at) };
  });
}

export async function revokeSupplierPortalAccess(db: CoreDatabase, input: { organisationId: string; supplierId: string; at: string }): Promise<{ sessionsEnded: number }> {
  return withTransaction(db, async (tx) => {
    const supplier = await tx.query(`UPDATE supplier SET portal_state = 'none' WHERE id = $1 AND organisation_id = $2`, [input.supplierId, input.organisationId]);
    if ((supplier.rowCount ?? 0) === 0) throw notFound();
    await tx.query(`UPDATE portal_person SET supplier_ids = array_remove(supplier_ids, $2) WHERE organisation_id = $1 AND $2 = ANY (supplier_ids)`, [input.organisationId, input.supplierId]);
    return { sessionsEnded: await endSessions(tx, { supplierId: input.supplierId }, input.at) };
  });
}

export async function detachPortalEmail(db: CoreDatabase, input: { organisationId: string; supplierId: string; email: string; at: string }): Promise<{ sessionsEnded: number }> {
  return withTransaction(db, async (tx) => {
    const supplier = await tx.query(`SELECT 1 FROM supplier WHERE id = $1 AND organisation_id = $2`, [input.supplierId, input.organisationId]);
    if ((supplier.rowCount ?? 0) === 0) throw notFound();
    const people = await tx.query<{ id: string }>(
      `UPDATE portal_person SET supplier_ids = array_remove(supplier_ids, $2) WHERE organisation_id = $1 AND lower(email) = lower($3) AND $2 = ANY (supplier_ids) RETURNING id`,
      [input.organisationId, input.supplierId, input.email.trim()],
    );
    let sessionsEnded = 0;
    for (const p of people.rows) sessionsEnded += await endSessions(tx, { portalPersonId: p.id, supplierId: input.supplierId }, input.at);
    return { sessionsEnded };
  });
}

/**
 * Lets `email` use the portal for one supplier of the organisation (creates or extends its portal person; the supplier's
 * portal state becomes `invited` unless already `active`). A supplier outside the organisation answers 404. The invite
 * message itself is the caller's (an outside message with a tap token).
 */
export async function invitePortalPerson(db: CoreDatabase, input: { organisationId: string; supplierId: string; email: string; invitedBy: string }): Promise<{ portalPersonId: string }> {
  return withTransaction(db, async (tx) => {
    const owned = await tx.query(`UPDATE supplier SET portal_state = CASE WHEN portal_state = 'active' THEN 'active' ELSE 'invited' END WHERE id = $1 AND organisation_id = $2`, [
      input.supplierId,
      input.organisationId,
    ]);
    if ((owned.rowCount ?? 0) === 0) throw notFound();
    const portalPersonId = await addSuppliersIn(tx, { organisationId: input.organisationId, email: input.email.trim().toLowerCase(), supplierIds: [input.supplierId], invitedBy: input.invitedBy });
    return { portalPersonId };
  });
}
