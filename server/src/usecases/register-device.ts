import type { DevicesApi } from "@tramp/contracts";
import type { z } from "zod";
import { dbOf, sessionOf, withTransaction } from "../core/index.js";
import type { RouteInput, UseCaseContext } from "../ports/index.js";

type Body = z.infer<typeof DevicesApi.RegisterDeviceBody>;
type Answer = z.infer<typeof DevicesApi.RegisterDeviceResponse>;

/**
 * PUT /v1/devices: Register this phone for notifications; a second register replaces it.
 *
 * device_registration (server/migrations/0002_service_records.sql, contracts/src/service-records.ts) keeps ONE row
 * per (person, phone) and a push token belongs to ONE person. In one transaction:
 * 1. a lock on this push token, so two registers of one token (a phone handed over mid-call) run one after the other;
 * 2. the token leaves any OTHER row that holds it: a phone handed to someone else moves with its token. This is the
 *    only statement not filtered on the caller; it removes a row and reads nothing back, so no other person's data
 *    reaches the answer;
 * 3. the caller's row for this phone is written, or its token, platform and environment replaced (registered_at kept).
 * The person comes from the session, never from the body.
 */
export async function registerDevice(ctx: UseCaseContext, input: RouteInput<undefined, undefined, Body>): Promise<Answer> {
  const personId = sessionOf(ctx).personId;
  const { deviceId, pushToken, platform, environment } = input.body;
  const now = ctx.ports.clock.now();
  await withTransaction(dbOf(ctx), async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`device_registration:${pushToken}`]);
    await client.query("DELETE FROM device_registration WHERE push_token = $1 AND NOT (person_id = $2 AND device_id = $3)", [pushToken, personId, deviceId]);
    await client.query(
      `INSERT INTO device_registration (person_id, device_id, push_token, platform, environment, registered_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $6)
       ON CONFLICT (person_id, device_id)
       DO UPDATE SET push_token = EXCLUDED.push_token, platform = EXCLUDED.platform, environment = EXCLUDED.environment, updated_at = EXCLUDED.updated_at`,
      [personId, deviceId, pushToken, platform, environment, now],
    );
  });
  return { registered: true, deviceId };
}
