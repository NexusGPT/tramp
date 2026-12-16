import type { CoreDatabase } from "../../../core/index.js";
import { areaPort } from "../../../ports/v2/index.js";
import { PROTECT_LINK_HOURS } from "../constants.js";
import { newToken, tokenHash } from "../secret-box.js";
import { addProtectToken, markAlertSent } from "../stores/sign-in-store.js";

/**
 * SEC-21: the "tramp sign-in alert" after an unfamiliar sign-in, always on. It carries device, IP, place, network,
 * method, date and time, and a "This was not me" link valid PROTECT_LINK_HOURS (only its hash is stored). It goes
 * through the notices port (rule R18): the notices area owns delivery and the email sink. A failed alert never
 * fails the sign-in: alert_sent_at stays empty (the queryable status) and the real error is logged.
 */
export async function sendSignInAlert(
  db: CoreDatabase,
  input: { organisationId: string; personId: string; signInId: string; method: string; ip: string; device: string; place: string | null; network: string | null; at: string; publicUrl: string },
): Promise<boolean> {
  const token = newToken();
  const atMs = Date.parse(input.at);
  try {
    await addProtectToken(db, {
      tokenSha256: tokenHash(token),
      organisationId: input.organisationId,
      personId: input.personId,
      signInId: input.signInId,
      expiresAt: new Date(atMs + PROTECT_LINK_HOURS * 3_600_000).toISOString(),
    });
    const local = new Date(atMs).toLocaleString("sv-SE", { timeZone: "Europe/Brussels" });
    await areaPort("notices").send({
      organisationId: input.organisationId,
      entityId: null,
      recipientPersonId: input.personId,
      kind: "sign_in_alert",
      subjectType: "sign_in",
      subjectId: input.signInId,
      facts: {
        device: input.device,
        ip: input.ip,
        place: input.place ?? "unknown",
        network: input.network ?? "unknown",
        method: input.method,
        date: local.slice(0, 10),
        time: local.slice(11, 16),
        protectUrl: `${input.publicUrl.replace(/\/$/, "")}/protect/${token}`,
      },
      dedupeKey: `sign_in_alert:${input.signInId}`,
    });
    await markAlertSent(db, input.signInId, input.at);
    return true;
  } catch (error) {
    console.error(`sign-in alert for ${input.signInId} not sent: ${(error as Error).message}`);
    return false;
  }
}
