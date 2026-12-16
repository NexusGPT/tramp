import type { ReadValues } from "@tramp/contracts";

/**
 * What the fake reader "reads" on each known fixture photo, keyed by the SHA-256 of the file bytes.
 * The three photos are the invented Garage Nordique invoice of the demo record
 * (mockups/journeys/photo/images/inv-a.jpg, inv-b.jpg, inv-c.jpg): three shots of the same sheet, so the
 * same values. The values are read off the photos, not off the payment they should match.
 * A photo whose bytes changed (re-encoded, resized, converted from HEIC) is NOT recognised.
 */
const GARAGE_NORDIQUE: ReadValues = {
  supplier: "Garage Nordique",
  invoiceNumber: "GN-0937",
  total: { cents: 173140, currency: "EUR" },
  vat: { cents: 30049, currency: "EUR" },
  date: "2026-10-15",
  dueOn: null,
  reference: "GN-0937",
  iban: null,
  confidence: { supplier: 0.99, total: 0.99, date: 0.98, reference: 0.97 },
};

export const FAKE_READER_FIXTURES: ReadonlyMap<string, { file: string; read: ReadValues }> = new Map([
  ["3f9d690e5f4e4c42fba80c0de88398e4880a2d358b2043e2d79ec5178e340fba", { file: "inv-a.jpg", read: GARAGE_NORDIQUE }],
  ["bc9deefb9c92069ea903450546e33df342a80b385b6961ed5dcf15986bb5614d", { file: "inv-b.jpg", read: GARAGE_NORDIQUE }],
  ["8a75ef4d665d4c6eba9967d4ce493084a7a9153d6ca628858accc5baa37643a5", { file: "inv-c.jpg", read: GARAGE_NORDIQUE }],
]);

/** What any reader answers when nothing could be read: every value null, every confidence 0. */
export const NOTHING_READ: ReadValues = {
  supplier: null,
  invoiceNumber: null,
  total: null,
  vat: null,
  date: null,
  dueOn: null,
  reference: null,
  iban: null,
  confidence: { supplier: 0, total: 0, date: 0, reference: 0 },
};
