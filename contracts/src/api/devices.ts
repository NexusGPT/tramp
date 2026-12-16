import { z } from "zod";

export const RegisterDeviceBody = z
  .object({
    deviceId: z.string().min(1).max(100).describe("identifierForVendor of the phone."),
    pushToken: z.string().regex(/^[0-9a-f]{32,200}$/).describe("APNs device token, hex."),
    platform: z.literal("ios"),
    environment: z.enum(["sandbox", "production"]),
  })
  .strict();
/** One registration per person and phone: a second register replaces the token. */
export const RegisterDeviceResponse = z.object({ registered: z.literal(true), deviceId: z.string() }).strict();
