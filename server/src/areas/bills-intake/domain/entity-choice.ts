/**
 * BILL-25: the entity of a bill that arrived by mail. Order (bill-pay.md section 3): the address's own entity, the
 * supplier's default entity, the entity of the supplier's last bill, the entity of the organisation's last bill, the
 * entity of the person who set the address up. The first one present wins; each candidate must be in the organisation.
 */
export interface EntityCandidates {
  addressEntityId: string | null;
  supplierDefaultEntityId: string | null;
  supplierLastBillEntityId: string | null;
  organisationLastBillEntityId: string | null;
  personEntityId: string | null;
}

export function chooseEntity(c: EntityCandidates, organisationEntityIds: readonly string[]): string | null {
  const order = [c.addressEntityId, c.supplierDefaultEntityId, c.supplierLastBillEntityId, c.organisationLastBillEntityId, c.personEntityId];
  return order.find((id): id is string => id !== null && organisationEntityIds.includes(id)) ?? null;
}
