import type { Document, IsoDate, IsoDateTime, Movement, Pair, ReadValues } from "@tramp/contracts";
import { at, eur } from "./kit.js";

/** One outgoing bank movement. bankId defaults to a generated 'TEST-' id (the fake bank's own ids are passed in). */
export function mv(o: {
  id: string;
  entityId: string;
  accountIban: string;
  date: IsoDate;
  cents: number;
  counterparty: string;
  time?: string | null;
  counterpartyIban?: string | null;
  structuredReference?: string | null;
  freeText?: string | null;
  reference?: string | null;
  bankTransactionCode?: string | null;
  bankId?: string;
}): Movement {
  const structuredRef = o.structuredReference ?? null;
  return {
    id: o.id,
    entityId: o.entityId,
    bankAccountIban: o.accountIban,
    date: o.date,
    time: o.time ?? null,
    direction: "out",
    amount: eur(o.cents),
    counterparty: o.counterparty,
    counterpartyIban: o.counterpartyIban ?? null,
    reference: o.reference ?? (structuredRef ? `+++${structuredRef.slice(0, 3)}/${structuredRef.slice(3, 7)}/${structuredRef.slice(7)}+++` : o.freeText ?? null),
    bankId: o.bankId ?? `TEST-${o.id.slice(3).toUpperCase()}`,
    structuredReference: structuredRef,
    freeText: o.freeText ?? null,
    bankTransactionCode: o.bankTransactionCode ?? null,
    executionDate: o.date,
  };
}

/** One document. A mailbox document has no creator; a photo names the person who took it. */
export function doc(o: {
  id: string;
  entityId: string;
  source: Document["source"];
  fileName: string;
  read: ReadValues;
  createdBy?: string | null;
  createdAt: IsoDateTime;
}): Document {
  // A photo of the seed is a PNG placeholder (server/seed/files/placeholders.ts); a phone photo arrives as JPEG.
  const contentType = o.source === "photo" ? "image/png" : "application/pdf";
  return {
    id: o.id,
    entityId: o.entityId,
    fileKey: `${o.entityId}/${o.id}/${o.fileName}`,
    fileName: o.fileName,
    contentType,
    source: o.source,
    read: o.read,
    createdBy: o.createdBy ?? null,
    createdAt: o.createdAt,
  };
}

const base = (id: string, movementId: string, documentId: string, rule: string, createdAt: IsoDateTime) => ({
  id, movementId, documentId, rule, candidateGroup: null, createdAt,
});

/** A pair tramp decided alone (rule d of the matching rules). */
export const surePair = (id: string, movementId: string, documentId: string, rule: string, on: IsoDate): Pair => ({
  ...base(id, movementId, documentId, rule, at(on, "06:00")), state: "sure", confirmedBy: null, confirmedAt: null,
});

/** A pair waiting for a person: one candidate, counted once in Waiting (shared number 1, row 4). */
export const uncertainPair = (id: string, movementId: string, documentId: string, rule: string, on: IsoDate): Pair => ({
  ...base(id, movementId, documentId, rule, at(on, "06:00")), state: "uncertain", confirmedBy: null, confirmedAt: null,
});

/** A pair a person confirmed ("Match and close" after a photo). */
export const confirmedPair = (id: string, movementId: string, documentId: string, by: string, when: IsoDateTime): Pair => ({
  ...base(id, movementId, documentId, "confirmed by a person after the document check", when),
  state: "confirmed",
  confirmedBy: by,
  confirmedAt: when,
});
