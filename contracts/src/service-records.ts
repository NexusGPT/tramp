import { z } from "zod";
import { RegisterDeviceBody } from "./api/devices.js";
import { Email, IsoDateTime, MovementId, PersonId } from "./primitives.js";

/**
 * Three records the service keeps BESIDE the 15 stores (server/migrations/0002_service_records.sql). They have
 * natural keys and no id prefix, like the sign-in library's own tables: no screen names them and no route
 * returns them. Table = the name in snake_case, column = the field in snake_case (docs/CONTRACT.md
 * "## Stores and columns"). docs/DATA-MAP.md owes each one a row (a file checked by hand, not the contract lane's).
 */

/**
 * device_registration: one row per person and phone (PUT /v1/devices). A second register of the same phone
 * replaces its token; a push token belongs to ONE person (a phone handed to someone else moves with its token).
 * `environment` is kept per phone: the push adapter may send a development phone straight to Apple's sandbox.
 */
export const DeviceRegistration = z
  .object({
    personId: PersonId,
    deviceId: RegisterDeviceBody.shape.deviceId,
    pushToken: RegisterDeviceBody.shape.pushToken,
    platform: z.enum(["ios", "macos"]).describe("0004: macos for the desktop app (mobile-app.md 5.2); the register body owns which a client may send"),
    environment: RegisterDeviceBody.shape.environment,
    registeredAt: IsoDateTime,
    updatedAt: IsoDateTime,
    appVersion: z.string().min(1).max(40).describe("0004 (mobile-app.md 5.2): the app's version; '1.0.0' for a row written before it"),
  })
  .strict();
export type DeviceRegistration = z.infer<typeof DeviceRegistration>;

/**
 * tap_token: the one-use code a supplier-request draft carries (docs/CONSTANTS.md C17). Only its SHA-256 is
 * stored, never the token. A send is accepted only when the token's hash exists, `usedAt` is null, `expiresAt`
 * is still ahead, and it names the same person and movement; the send sets `usedAt` in the same transaction,
 * so a second send with the same token is refused (high-risk row "a supplier email without the person's tap").
 */
export const TapToken = z
  .object({
    tokenSha256: z.string().regex(/^[0-9a-f]{64}$/),
    personId: PersonId,
    movementId: MovementId.nullable().describe("0004: null when the subject is not a movement"),
    expiresAt: IsoDateTime,
    usedAt: IsoDateTime.nullable(),
    createdAt: IsoDateTime,
    subjectType: z.string().min(1).describe("0004 (notifications.md 5.12): what the tap acts on; 'movement' for a version 1 token"),
    subjectId: z.string().min(1).nullable().describe("0004: the subject's id; the movement id for a version 1 token"),
    outsideMessageId: z.string().regex(/^req_[0-9a-z]{6,40}$/).nullable().describe("0004: the outside message (version 1's request) the tap sends"),
  })
  .strict();
export type TapToken = z.infer<typeof TapToken>;

/**
 * sign_in_lockout: wrong sign-in codes per email address (C13: 5 wrong codes, then C14: locked 15 minutes).
 * Keyed by the address in lower case, whether or not an organisation knows it (no account listing).
 * A right code clears the row; a lock answers not_allowed with retryAfterSeconds.
 */
export const SignInLockout = z
  .object({
    email: Email.describe("lower case"),
    wrongCodes: z.number().int().min(0),
    lastWrongAt: IsoDateTime.nullable(),
    lockedUntil: IsoDateTime.nullable(),
  })
  .strict();
export type SignInLockout = z.infer<typeof SignInLockout>;

/** The three service records, by table name. */
export const SERVICE_RECORDS = {
  device_registration: DeviceRegistration,
  tap_token: TapToken,
  sign_in_lockout: SignInLockout,
} as const;
