/**
 * Fixture builders of the travel rows (docs/spec/travel.md section 6 `createTrip`: "trip fields, lines, acts_for_id,
 * submit (bool)"). The one place a frozen body of the travel part may need a change.
 */
import { expect } from "vitest";
import { ok } from "./kit.js";
import type { Rig, SignedIn } from "./kit.js";

export interface TripInput {
  name: string;
  startDate: string;
  endDate: string;
  city: string;
  submit?: boolean;
  actsForId?: string | null;
  guestName?: string | null;
  guestEmail?: string | null;
  entityId: string;
}

export async function createTrip(rig: Rig, who: SignedIn, t: TripInput): Promise<{ id: string; purchaseRequestId: string | null }> {
  const trip = await ok<{ id: string; purchaseRequestId?: string | null }>(rig, who, "createTrip", {
    body: {
      entityId: t.entityId,
      name: t.name,
      purpose: "Client visit",
      startDate: t.startDate,
      endDate: t.endDate,
      destinations: [{ city: t.city, country: "FR" }],
      lines: [],
      actsForId: t.actsForId ?? null,
      guestName: t.guestName ?? null,
      guestEmail: t.guestEmail ?? null,
      submit: t.submit ?? false,
    },
  }, `create the trip ${t.name}`);
  expect(trip.id, `the trip ${t.name} has an id`).toMatch(/^trp_/);
  return { id: trip.id, purchaseRequestId: trip.purchaseRequestId ?? null };
}

/** Sets who a person reports to (security-roles.md `reports_to`, through `updatePerson`). */
export async function reportsTo(rig: Rig, lead: SignedIn, personId: string, managerId: string): Promise<void> {
  await ok(rig, lead, "updatePerson", { params: { personId }, body: { reportsTo: managerId } }, "set the manager");
}
