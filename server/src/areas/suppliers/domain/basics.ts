import { createHash, randomBytes } from "node:crypto";
import type { z } from "zod";
import { randomBody } from "../../../core/ids.js";
import type { Session } from "../../../ports/context.js";
import { ApiFailure } from "../../../ports/http.js";
import { SUP_SHARED_MAIL_DOMAINS } from "./constants.js";

/** The id prefixes of this part's stores (contracts V2.V2_ID_PREFIX, vendors.md section 5) plus `req` (outside_message). */
export type SupplierPrefix = "sba" | "sch" | "spc" | "sdu" | "sfm" | "ctr" | "ctl" | "clk" | "sgr" | "scat" | "sfd" | "sfl" | "rbr" | "cub" | "req";

/** A new id: the prefix then 20 random lowercase letters or digits. */
export function newV2Id(prefix: SupplierPrefix | "sup"): string {
  return `${prefix}_${randomBody(20)}`;
}

/** Parses a body or query with a schema of this part, answering 400 invalid with every wrong field. */
export function parseOr400<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value ?? {});
  if (parsed.success) return parsed.data;
  const fields = parsed.error.issues.map((i) => ({ path: `/${i.path.join("/")}`, problem: i.message }));
  throw new ApiFailure("invalid", "the request does not hold", { fields });
}

/** A finance lead or an accountant: reads every supplier field (vendors.md section 6: "read all"). */
export function readsAll(session: Session): boolean {
  return session.access.role === "finance_lead" || session.access.role === "accountant";
}

/** A one-use secret (tap token, form link): 32 random bytes, base64url. Only its hash is ever stored. */
export function newSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** The domain of an email address, lowercase; null when it has none. */
export function domainOf(email: string): string | null {
  const at = email.lastIndexOf("@");
  return at < 0 ? null : email.slice(at + 1).trim().toLowerCase() || null;
}

/** A domain tramp may add to email_domains (vendors.md L6: never a public mail service). */
export function learnableDomain(email: string): string | null {
  const d = domainOf(email);
  return d === null || SUP_SHARED_MAIL_DOMAINS.includes(d) ? null : d;
}

/** Money as the contract writes it. */
export function eur(cents: number): { cents: number; currency: "EUR" } {
  return { cents, currency: "EUR" };
}
