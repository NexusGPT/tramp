import type { PushNotice } from "../../ports/index.js";

/** Apple refuses an alert payload above 4096 bytes. */
export const APNS_PAYLOAD_MAX_BYTES = 4096;

/**
 * The JSON Apple delivers to the phone. The iPhone shell (ios/Tramp/App/Push) reads `target`:
 * `{ kind: "movement", movementId }` opens Payment, `{ kind: "bill", billId }` opens Bill.
 * Ids only, no key, no amount beyond the visible text (capability contract CC31).
 */
export interface ApnsPayload {
  aps: { alert: { title: string; body: string }; sound: "default" };
  target: PushNotice["target"];
}

export function apnsPayload(notice: PushNotice): ApnsPayload {
  return {
    aps: { alert: { title: notice.title, body: notice.body }, sound: "default" },
    target: notice.target.kind === "movement"
      ? { kind: "movement", movementId: notice.target.movementId }
      : { kind: "bill", billId: notice.target.billId },
  };
}

/** The bytes sent to Apple; refuses a payload Apple would refuse. */
export function apnsPayloadBytes(notice: PushNotice): string {
  const json = JSON.stringify(apnsPayload(notice));
  const size = Buffer.byteLength(json, "utf8");
  if (size > APNS_PAYLOAD_MAX_BYTES) throw new Error(`push notice refused: payload is ${size} bytes, Apple accepts ${APNS_PAYLOAD_MAX_BYTES}`);
  return json;
}
