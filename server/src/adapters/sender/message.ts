import { randomBytes } from "node:crypto";
import { z } from "zod";

/** What every sender accepts. A caller's defect (a bad address, a code that is not 6 digits) stops here. */
export const CodeMailInput = z.object({
  to: z.email(),
  code: z.string().regex(/^\d{6}$/),
  purpose: z.enum(["sign_in", "sign_up", "invite"]),
  organisationName: z.string().nullable(),
});
export type CodeMailInput = z.infer<typeof CodeMailInput>;

/** Parses the input or throws an Error naming each wrong field (a defect of the caller: 500, never a 400). */
export function parseCodeMail(input: unknown): CodeMailInput {
  const parsed = CodeMailInput.safeParse(input);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`sender: invalid code mail (${fields})`);
  }
  return parsed.data;
}

/** An organisation name inside a header: no line break or control character, at most 100 characters. */
export function headerSafe(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
}

/** RFC 2047 encoded word when the text is not plain ASCII. */
function encodeHeader(text: string): string {
  return /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text, "utf8").toString("base64")}?=`;
}

function rfc5322Date(at: Date): string {
  return at.toUTCString().replace(/GMT$/, "+0000");
}

function wrapBase64(text: string): string {
  return (Buffer.from(text, "utf8").toString("base64").match(/.{1,76}/g) ?? []).join("\r\n");
}

/** Subject and text of each purpose. The code is the only secret in it. */
export function codeMailText(input: CodeMailInput): { subject: string; text: string } {
  const organisation = input.organisationName === null ? null : headerSafe(input.organisationName);
  const ignore = "If you did not ask for this code, ignore this email. Nobody can sign in without it.";
  switch (input.purpose) {
    case "sign_in":
      return {
        subject: `Your tramp sign-in code: ${input.code}`,
        text: `Your sign-in code is ${input.code}.\n\nType it in tramp on your iPhone. It works once.\n\n${ignore}\n`,
      };
    case "sign_up":
      return {
        subject: `Your tramp code: ${input.code}`,
        text: `Your code to create your organisation in tramp is ${input.code}.\n\nType it in tramp on your iPhone. It works once.\n\n${ignore}\n`,
      };
    case "invite": {
      const who = organisation && organisation.length > 0 ? organisation : "Your team";
      return {
        subject: `${who} invited you to tramp`,
        text: `${who} invited you to tramp.\n\nOpen tramp on your iPhone, type this email address, then the code ${input.code}. It works once.\n\n${ignore}\n`,
      };
    }
  }
}

/** The whole message (headers and a base64 UTF-8 body), CRLF line ends, ready for SMTP DATA. */
export function composeCodeMail(input: CodeMailInput, from: string, at: Date): string {
  const { subject, text } = codeMailText(input);
  const domain = from.slice(from.lastIndexOf("@") + 1);
  const headers = [
    `From: tramp <${from}>`,
    `To: <${input.to}>`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${rfc5322Date(at)}`,
    `Message-ID: <${randomBytes(12).toString("hex")}@${domain}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
  ];
  return `${headers.join("\r\n")}\r\n\r\n${wrapBase64(text)}`;
}
