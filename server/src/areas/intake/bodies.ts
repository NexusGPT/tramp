import { UploadedFile, V2 } from "@tramp/contracts";
import { z } from "zod";
import { MAILBOX_BACKFILL_MAX_DAYS, PURPOSES, ROUTES, SITE_USE_BATCH_MAX } from "./constants.js";

/**
 * The bodies and queries of this part's requests (extension.md section 6), parsed by each handler: the contract
 * keeps version 2 bodies open (`V2OpenBody`) until the area freezes them (docs/CONTRACT-V2.md "Requests"); this file
 * is that freeze, to be handed to the contract seat. Every object is strict: an unknown key is refused.
 * Three-null rule (PATCH): a key left out keeps its value; null puts back the default; a value sets it.
 */
const Bool3 = z.boolean().nullable().optional();
const Purpose = z.enum(PURPOSES);
const Route = z.enum(ROUTES);

export const RegisterClientBody = z
  .object({ kind: z.enum(["extension", "windows"]), browser: z.enum(["chrome", "edge", "other"]).nullable().default(null), version: z.string().min(1).max(40), managed: z.boolean() })
  .strict();
export const UpdateClientBody = z.object({ fetchReceipts: Bool3, recordSites: Bool3 }).strict();
export const ClientParams = z.object({ clientId: V2.idOf("cli") }).strict();
export const ListClientsQuery = z.object({ personId: V2.PersonId.optional(), kind: z.enum(["extension", "windows"]).optional() }).strict();

export const ExtensionContextQuery = z.object({ domain: z.string().min(1).max(253) }).strict();
export const FetchParams = z.object({ movementId: z.string().min(1) }).strict();
export const ReportFetchBody = z
  .object({
    outcome: z.enum(["fetched", "no_receipt_found", "merchant_sign_in_needed", "failed", "stopped_by_person"]),
    steps: z.array(z.object({ at: V2.IsoDateTime, step: z.enum(["tab_opened", "order_found", "file_downloaded", "signed_out", "timed_out", "stopped"]) }).strict()).max(50),
    file: UploadedFile.optional(),
    startedAt: V2.IsoDateTime,
    endedAt: V2.IsoDateTime.nullable().default(null),
  })
  .strict();
export const SiteUseBody = z.object({ days: z.array(z.object({ domain: z.string().min(1).max(253), day: V2.IsoDate }).strict()).min(1).max(SITE_USE_BATCH_MAX) }).strict();
export const MailStatusQuery = z.object({ from: V2.Email, subject: z.string().max(998), date: V2.IsoDate }).strict();

export const ListAddressesQuery = z.object({ entityId: V2.EntityId.optional(), purpose: Purpose.optional() }).strict();
export const AddAddressBody = z
  .object({ entityId: V2.EntityId.nullable(), purpose: Purpose, address: V2.Email, connectionId: V2.idOf("con"), route: Route, routeValue: z.string().min(1).max(120).nullable().default(null) })
  .strict();
export const AddressParams = z.object({ intakeAddressId: V2.idOf("ina") }).strict();
export const UpdateAddressBody = z
  .object({ purpose: Purpose.optional(), address: V2.Email.optional(), connectionId: V2.idOf("con").optional(), route: Route.optional(), routeValue: z.string().min(1).max(120).nullable().optional(), state: z.literal("stopped").optional() })
  .strict();

export const ListReadingsQuery = z.object({ entityId: V2.EntityId.optional() }).strict();
export const ReadingParams = z.object({ connectionId: V2.idOf("con") }).strict();
export const UpdateReadingBody = z
  .object({
    excludeInternal: Bool3,
    excludeSubjectWords: z.array(z.string().min(1).max(60)).max(50).nullable().optional(),
    backfillDays: z.number().int().min(1).nullable().optional(),
  })
  .strict()
  .refine((b) => b.backfillDays === undefined || b.backfillDays === null || b.backfillDays <= MAILBOX_BACKFILL_MAX_DAYS, {
    message: `a look-back is at most ${MAILBOX_BACKFILL_MAX_DAYS} days`,
    path: ["backfillDays"],
  });

export const MovementParams = z.object({ movementId: z.string().min(1) }).strict();
