import type { IsoDate, IsoDateTime, Money, ReadValues, SheetLanguage, SignedFileLink, ServiceApi } from "@tramp/contracts";
import type { z } from "zod";
import type { BankPort } from "./bank-port.js";
import type { MailPort } from "./mail-port.js";
import type { AccountingPort, AiPort, EcbPort, IpPlacePort, PeppolPort } from "./v2/outside.js";

export type { BankMovement, BankPort } from "./bank-port.js";
export type { AddressedMail, FoundMail, IntakeRoute, ListByAddressInput, MailAttachment, MailPort, OutgoingMail } from "./mail-port.js";
export type { ConnectionDirectory, PlatformLink } from "./platform-link.js";

/**
 * The seven connector ports (PRD "Where each capability runs"). One small interface each, no plug-in system.
 * Each adapter lane (server/src/adapters/<name>/) exports `create<Name>Port(env)` returning its port.
 * Every port can say how it stands, for GET /health.
 */
export type ConnectorHealth = z.infer<typeof ServiceApi.ConnectorHealth>;
export interface Described {
  describe(): ConnectorHealth;
}

/** Reads a document or a bill (R-003). */
export interface ReaderPort extends Described {
  read(input: { kind: "document" | "bill"; bytes: Uint8Array; contentType: string; fileName: string }): Promise<ReadValues>;
}

/** Sends sign-in and invite codes through the small sending account. Default: a sink. */
export interface SenderPort extends Described {
  sendCode(input: { to: string; code: string; purpose: "sign_in" | "sign_up" | "invite"; organisationName: string | null }): Promise<void>;
  /** The sink's stored codes (tests read sign-in codes here); a live sender returns []. */
  sent(): Promise<Array<{ to: string; code: string; purpose: string; at: IsoDateTime }>>;
}

/**
 * Apple notifications. The fake records every notice. notify is NOT idempotent: the caller writes its own record
 * (the reminder sent, its date) BEFORE calling notify, never after, so a retry never notifies twice.
 * Each phone's sandbox or production flag is kept in device_registration; the adapter tries production first and
 * sandbox on BadDeviceToken (docs/CONTRACT-DELTAS.md 4, answered).
 */
export interface PushNotice {
  deviceTokens: string[];
  title: string;
  body: string;
  /** Deep link: the payment or bill the notice opens. */
  target: { kind: "movement"; movementId: string } | { kind: "bill"; billId: string };
}
export interface PushPort extends Described {
  notify(notice: PushNotice): Promise<{ delivered: number }>;
  sent(): Promise<PushNotice[]>;
}

/** File storage beside the database (photos, PDFs, export zips). */
export interface FilesPort extends Described {
  put(input: { key: string; bytes: Uint8Array; contentType: string }): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  signedRead(input: { key: string; fileName: string; contentType: string; expiresInSeconds: number }): Promise<SignedFileLink>;
  /** A link that expires at `expiresAt` of the SERVICE clock (SYNC-HR-12); name and type default to the key's last part and octet-stream. */
  getSignedLink(input: { key: string; expiresAt: IsoDateTime; fileName?: string; contentType?: string }): Promise<SignedFileLink>;
  /** The service hands its clock to the store (app.ts): links are then signed and checked on it. */
  useClock?(clock: Clock): void;
  /** A one-use WRITE link for exactly `sizeBytes` of `contentType` (large uploads, bill-pay.md BILL-50); absent on a store that cannot sign one. */
  signedWrite?(input: { key: string; contentType: string; sizeBytes: number; expiresInSeconds: number }): Promise<{ url: string; expiresAt: IsoDateTime }>;
}

/** The 'expected document, no accounting value' sheet (R-008). */
export interface PdfPort extends Described {
  expectedDocument(input: {
    /** The entity's sheetLanguage (default fr): every word of the sheet is in it. */
    language: SheetLanguage;
    entityName: string;
    supplier: string;
    amount: Money;
    paidOn: IsoDate;
    reference: string | null;
    accountLabel: string;
  }): Promise<{ bytes: Uint8Array; pages: number }>;
}

/** 'Today' in Europe/Brussels; fixed to 2026-11-17 for the demo seed through TRAMP_TODAY. */
export interface Clock {
  today(): IsoDate;
  now(): IsoDateTime;
}

export interface Ports {
  bank: BankPort;
  mail: MailPort;
  reader: ReaderPort;
  sender: SenderPort;
  push: PushPort;
  files: FilesPort;
  pdf: PdfPort;
  clock: Clock;
  /**
   * The outside systems of version 2 (ports/v2/outside.ts). Optional so every Ports built before them still is one;
   * buildPorts fills each with its fake until the owning area wires its live adapter (docs/CORE-SEAMS-V2.md).
   */
  accounting?: AccountingPort;
  ai?: AiPort;
  peppol?: PeppolPort;
  ecb?: EcbPort;
  ipPlace?: IpPlacePort;
}
