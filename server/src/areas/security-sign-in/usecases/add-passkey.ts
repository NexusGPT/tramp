import { generateRegistrationOptions, verifyRegistrationResponse } from "@simplewebauthn/server";
import { dbOf, sessionOf } from "../../../core/index.js";
import { ApiFailure } from "../../../ports/http.js";
import type { UseCaseContext } from "../../../ports/index.js";
import type { Origin } from "../device.js";
import { tokenHash } from "../secret-box.js";
import { insertPasskey, passkeysOf } from "../stores/passkey-store.js";
import type { PasskeyRow } from "../stores/passkey-store.js";
import { endPending, pendingOf } from "../stores/pending-store.js";
import { personById } from "../stores/person-store.js";
import { requireStepUp } from "../step-up.js";
import { challengeMatches, holdChallenge, reasonOf, registrationAnswerOf, relyingParty } from "../webauthn.js";
import { appNameOf } from "./add-authenticator.js";

type PasskeyView = Pick<PasskeyRow, "id" | "name" | "transports" | "createdAt">;

/**
 * POST /v1/me/passkeys (addPasskey, SEC-09), in two calls. Without `response`: the registration options and the
 * token of their challenge (5 minutes, once). With `registrationToken`, `response` and `name`: the library checks the
 * attestation against the challenge, origin and RP id; the passkey is stored for the signed-in person. A credential
 * registered already answers 409. Each call answers 201.
 */
export async function addPasskey(ctx: UseCaseContext, body: Record<string, unknown>, origin: Origin, sessionToken: string | null): Promise<{ options: unknown; registrationToken: string } | PasskeyView> {
  const session = sessionOf(ctx);
  const db = dbOf(ctx);
  const now = ctx.ports.clock.now();
  // SEC-17: both calls need a step-up of THIS session (a stolen session cannot add its own passkey)
  await requireStepUp(db, { sessionToken, personId: session.personId, now });
  const person = await personById(db, { organisationId: session.organisationId, personId: session.personId });
  if (person === null) throw new ApiFailure("signed_out", "the person of this session is gone");
  const rp = relyingParty(ctx.env);
  if (body["response"] === undefined) {
    const existing = await passkeysOf(db, { organisationId: person.organisationId, personId: person.id });
    const options = await generateRegistrationOptions({
      rpName: rp.rpName,
      rpID: rp.rpID,
      userName: person.email,
      userID: new TextEncoder().encode(person.id),
      attestationType: "none",
      excludeCredentials: existing.map((k) => ({ id: k.credentialId })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    const registrationToken = await holdChallenge(db, { organisationId: person.organisationId, personId: person.id, kind: "passkey_registration", challenge: options.challenge, ip: origin.ip, device: origin.device, now });
    return { options, registrationToken };
  }
  const name = appNameOf(body["name"]);
  const token = typeof body["registrationToken"] === "string" ? body["registrationToken"] : "";
  const held = token.length >= 16 ? await pendingOf(db, tokenHash(token), now) : null;
  if (held === null || held.method !== "passkey_registration" || held.personId !== person.id || !(await endPending(db, tokenHash(token)))) {
    throw new ApiFailure("not_found", "no such passkey registration: ask for new options");
  }
  const response = registrationAnswerOf(body["response"]);
  if (response === null) throw new ApiFailure("invalid", "the passkey answer is not in the browser's shape", { fields: [{ path: "/response", problem: "a registration answer" }] });
  let checked;
  try {
    checked = await verifyRegistrationResponse({ response, expectedChallenge: challengeMatches(held, now), expectedOrigin: rp.origin, expectedRPID: rp.rpID, requireUserVerification: true });
  } catch (error) {
    throw new ApiFailure("invalid", `the passkey was refused: ${reasonOf(error)}`);
  }
  if (!checked.verified) throw new ApiFailure("invalid", "the passkey was refused");
  const c = checked.registrationInfo.credential;
  const added = await insertPasskey(db, { organisationId: person.organisationId, personId: person.id, credentialId: c.id, publicKey: Buffer.from(c.publicKey).toString("base64"), counter: c.counter, transports: c.transports ?? [], name, now });
  if (added === null) throw new ApiFailure("conflict", "this passkey is registered already");
  return { id: added.id, name: added.name, transports: added.transports, createdAt: added.createdAt };
}
