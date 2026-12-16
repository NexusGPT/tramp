import { z } from "zod";
import { Access } from "../organisation-model.js";
import { ConnectionId, Email, EntityId, IsoDateTime, Money, PersonId } from "../primitives.js";
import { ConnectionKind, ConnectionProvider, SheetLanguage } from "../stores.js";
import { ConnectionView, EntityRef, PersonView } from "./views.js";

export const Rules = z
  .object({
    entityId: EntityId,
    approvalThreshold: Money.describe("'Bills under €500: one approval. From €500: the finance lead approves too.'"),
    remindEveryDays: z.number().int().min(1).max(60),
    handOverAfterDays: z.number().int().min(1).max(120),
    loneMode: z.boolean().describe("true: the second approval is off and the screen says so."),
    sheetLanguage: SheetLanguage.describe("Language of the expected-document sheet sent to this entity's suppliers (default fr)."),
  })
  .strict();
/**
 * Absent field = unchanged. A threshold raised or lowered applies to bills not yet approved; a bill whose step 1
 * is given and that no longer needs step 2 under the new threshold moves to to_pay in the same write.
 */
export const UpdateRulesBody = z
  .object({
    approvalThreshold: Money.optional(),
    remindEveryDays: z.number().int().min(1).max(60).optional(),
    handOverAfterDays: z.number().int().min(1).max(120).optional(),
    sheetLanguage: SheetLanguage.optional(),
  })
  .strict();

export const PeopleResponse = z.object({ people: z.array(PersonView), loneMode: z.boolean() }).strict();
export const InvitePersonBody = z
  .object({ name: z.string().min(1).max(120), email: Email, access: Access, jobTitle: z.string().max(80).nullable() })
  .strict();
export const PersonParams = z.object({ personId: PersonId }).strict();
export const PersonResponse = z.object({ person: PersonView, loneMode: z.boolean() }).strict();

export const ConnectionsResponse = z
  .object({
    dataMode: z.enum(["full", "photos_and_files_only"]),
    sourcesSending: z.number().int().min(0),
    sourcesTotal: z.number().int().min(0),
    toRenew: z.number().int().min(0),
    lastReadAt: IsoDateTime.nullable(),
    entities: z.array(z.object({ entity: EntityRef, connections: z.array(ConnectionView) }).strict()),
  })
  .strict();
/** The version 2 connection kinds and providers (migration 0004's lists); each kind is started by the part that owns it. */
export const V2ConnectionKind = z.enum(["calendar", "scim", "hr", "slack", "teams", "google_chat", "ai_provider", "accounting"]);
export const V2ConnectionProvider = z.enum([
  "google_calendar", "outlook_calendar", "scim", "hr", "slack", "microsoft_teams", "google_chat", "anthropic", "openai", "google_ai", "mistral",
  "odoo", "exact_online", "xero", "quickbooks_online", "file", "interface", "sftp",
]);
/** A bank or mailbox link of an entity (version 1, unchanged). */
export const V1StartConnectionBody = z.object({ entityId: EntityId, kind: ConnectionKind, provider: ConnectionProvider }).strict();
/**
 * A version 2 link: entityId absent for an organisation-level link (an AI provider, a chat workspace). The other
 * fields (a key, a configuration, a label) belong to the kind's own part, which checks them (ports/v2 registerConnectionKind).
 */
export const V2StartConnectionBody = z.looseObject({ entityId: EntityId.optional(), kind: V2ConnectionKind, provider: V2ConnectionProvider });
export const StartConnectionBody = z.union([V1StartConnectionBody, V2StartConnectionBody]);
export const ConnectionParams = z.object({ connectionId: ConnectionId }).strict();
const Authorise = z.object({ url: z.url() }).strict().nullable().describe("The bank's or mailbox's consent page; null when none is needed.");
export const V1ConnectionResponse = z.object({ connection: ConnectionView, authorise: Authorise }).strict();
/** A version 2 link as its part shows it (described by that part's own contract). */
export const V2ConnectionResponse = z.object({ connection: z.looseObject({ id: ConnectionId }), authorise: Authorise }).strict();
export const ConnectionResponse = z.union([V1ConnectionResponse, V2ConnectionResponse]);
