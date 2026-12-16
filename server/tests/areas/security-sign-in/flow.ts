import type { Rig } from "./harness.js";

/**
 * One Google or Microsoft sign-in as a browser does it: POST /v1/auth/start with the provider, follow the
 * redirectUrl to the (fake) provider, which sends the browser back to the callback with a code and the state.
 * `account` is the email the provider says signed in (it may differ from the one typed).
 */
export async function oauthSignIn(rig: Rig, input: { provider: "google" | "microsoft"; email: string; account?: string; deviceToken: string; headers?: Record<string, string> }) {
  const start = await rig.call("POST", "/v1/auth/start", { email: input.email, provider: input.provider, deviceToken: input.deviceToken });
  if (start.status !== 201) throw new Error(`startSignIn answered ${start.status} ${JSON.stringify(start.json)}`);
  const redirect = start.json["redirectUrl"];
  if (typeof redirect !== "string") throw new Error(`startSignIn gave no redirectUrl for ${input.provider}: ${JSON.stringify(start.json)}`);
  const state = new URL(redirect).searchParams.get("state") ?? "";
  const code = rig.providerSays(input.account ?? input.email);
  return rig.call("GET", `/v1/auth/oauth/${input.provider}/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, undefined, undefined, input.headers);
}

/** The session token of a sign-in answer, or null when it asked a second step. */
export function tokenOf(answer: { json: Record<string, unknown> }): string | null {
  const t = answer.json["token"];
  return typeof t === "string" ? t : null;
}

/**
 * SEC-17: a step-up by a fresh email code in the session of `token` (a person with no app and no passkey), so that
 * session may add an app or a passkey for the next 10 minutes. Throws when either call is refused.
 */
export async function stepUpByEmail(rig: Rig, token: string, email: string): Promise<void> {
  const sent = await rig.call("POST", "/v1/auth/step-up", { kind: "email_code" }, token);
  if (sent.status !== 200) throw new Error(`step-up email for ${email} answered ${sent.status} ${JSON.stringify(sent.json)}`);
  const code = (await rig.ports.sender.sent()).filter((m) => m.to === email).at(-1)?.code ?? "";
  const proved = await rig.call("POST", "/v1/auth/step-up", { kind: "email_code", code }, token);
  if (proved.status !== 200) throw new Error(`step-up code for ${email} answered ${proved.status} ${JSON.stringify(proved.json)}`);
}
