import { expect } from "vitest";
import { call, done, objects, SEED } from "../../high-risk/v2/payables/kit.js";
import type { Answer, SignedIn } from "../../high-risk/v2/payables/kit.js";
import type { Rig } from "../../high-risk/rig.js";

/**
 * Test helpers of the supplier form (SUP-24 to SUP-28): send a request with its link, and read the sign-in code the
 * service mailed. The rig's mail port is the local sink, which keeps each message with its body (adapters/mail/sink.ts
 * `messages()`); nothing leaves the machine.
 */
export interface SinkMail {
  from: string;
  to: string;
  subject: string;
  body: string;
}

/** The sink's stored messages with their bodies; fails when the rig's mail port is not the sink. */
export function sinkMessages(rig: Rig): SinkMail[] {
  const messages: unknown = Reflect.get(rig.ports.mail, "messages");
  if (typeof messages !== "function") throw new Error("the rig's mail port is not the local sink (no messages())");
  const all: unknown = Reflect.apply(messages, rig.ports.mail, []);
  return Array.isArray(all) ? all.filter((m): m is SinkMail => typeof m === "object" && m !== null && "body" in m) : [];
}

export const tapOf = (a: Answer): string => {
  const tap = objects(a.body, (o) => typeof o.tapToken === "string")[0]?.tapToken;
  return typeof tap === "string" ? tap : "";
};
export const linkOf = (a: Answer): string => /supplier-form\/([A-Za-z0-9_-]{8,})/.exec(a.text)?.[1] ?? "";

/** Marc's request to a supplier with a form link (draft, then send with the draft's tap). Answers the form token. */
export async function sendForm(rig: Rig, who: SignedIn, asks: string[], supplierId: string = SEED.supplier.delvaux): Promise<{ token: string; sent: Answer }> {
  const draft = await call(rig, who, "draftSupplierRequest", { params: { supplierId }, body: { asks, entityId: SEED.aurore } });
  done(draft, "draftSupplierRequest", `draft a request to ${supplierId}`);
  const sent = await call(rig, who, "sendSupplierRequest", { params: { supplierId }, body: { draft: draft.body, tapToken: tapOf(draft) } });
  done(sent, "sendSupplierRequest", `send the request to ${supplierId}`);
  return { token: linkOf(sent), sent };
}

/** The supplier asks for its code on the form; answers the six digits of the mail it got, and that mail. */
export async function formCode(rig: Rig, token: string): Promise<{ code: string; mail: SinkMail; answer: Answer }> {
  const before = sinkMessages(rig).length;
  const answer = await call(rig, null, "supplierFormCode", { params: { token } });
  done(answer, "supplierFormCode", "the supplier asks for its code");
  const mails = sinkMessages(rig).slice(before);
  expect(mails.length, "one code mail").toBe(1);
  const mail = mails[0];
  if (mail === undefined) throw new Error("no code mail");
  const code = /\b(\d{6})\b/.exec(mail.body)?.[1];
  expect(code, `the mail carries a six-digit code: ${mail.body}`).toBeDefined();
  return { code: code ?? "", mail, answer };
}
