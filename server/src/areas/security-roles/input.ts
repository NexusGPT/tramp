import { ApiFailure } from "../../ports/http.js";

/**
 * The boundary checks of this area's requests. The version 2 routes are served without a contract body schema
 * (server/src/app.ts makeRegistrar), so each use case reads its input through these and refuses with `invalid`.
 */
export type Body = Record<string, unknown>;
const ID = /^[a-z]{2,4}_[0-9a-z]{6,40}$/;

export function bodyOf(raw: unknown): Body {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) throw new ApiFailure("invalid", "the body must be a JSON object");
  return raw as Body;
}

export function param(raw: unknown, name: string): string {
  const v = typeof raw === "object" && raw !== null && name in raw ? (raw as Record<string, unknown>)[name] : undefined;
  return typeof v === "string" ? v : "";
}

export function text(b: Body, key: string, opts: { max?: number } = {}): string {
  const v = b[key];
  if (typeof v !== "string" || v.trim() === "") throw new ApiFailure("invalid", `${key} is required`);
  if (v.length > (opts.max ?? 200)) throw new ApiFailure("invalid", `${key} is too long`);
  return v.trim();
}

/** undefined = absent (unchanged); null = cleared. */
export function optText(b: Body, key: string, max = 200): string | null | undefined {
  const v = b[key];
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "string" || v.length > max) throw new ApiFailure("invalid", `${key} must be text of at most ${max} characters`);
  return v.trim();
}

export function optId(b: Body, key: string, prefix: string): string | null | undefined {
  const v = b[key];
  if (v === undefined || v === null) return v;
  if (typeof v !== "string" || !ID.test(v) || !v.startsWith(`${prefix}_`)) throw new ApiFailure("invalid", `${key} must be a ${prefix}_ id`);
  return v;
}

export function idList(b: Body, key: string, prefix: string): string[] | null | undefined {
  const v = b[key];
  if (v === undefined || v === null) return v;
  if (!Array.isArray(v) || v.length > 500 || v.some((x) => typeof x !== "string" || !ID.test(x) || !x.startsWith(`${prefix}_`))) {
    throw new ApiFailure("invalid", `${key} must be a list of ${prefix}_ ids`);
  }
  return [...new Set(v as string[])];
}

export function textList(b: Body, key: string): string[] | undefined {
  const v = b[key];
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > 500 || v.some((x) => typeof x !== "string" || x.trim() === "" || x.length > 100)) {
    throw new ApiFailure("invalid", `${key} must be a list of short texts`);
  }
  return [...new Set((v as string[]).map((x) => x.trim()))];
}

export function optBool(b: Body, key: string): boolean | undefined {
  const v = b[key];
  if (v === undefined) return undefined;
  if (typeof v !== "boolean") throw new ApiFailure("invalid", `${key} must be true or false`);
  return v;
}

export function email(b: Body, key: string): string {
  const v = text(b, key, { max: 254 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new ApiFailure("invalid", `${key} is not an email address`);
  return v.toLowerCase();
}

export function oneOf<T extends string>(b: Body, key: string, options: readonly T[]): T | undefined {
  const v = b[key];
  if (v === undefined) return undefined;
  if (typeof v !== "string" || !(options as readonly string[]).includes(v)) throw new ApiFailure("invalid", `${key} must be one of ${options.join(", ")}`);
  return v as T;
}
