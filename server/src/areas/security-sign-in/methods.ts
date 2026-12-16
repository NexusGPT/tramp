import { DEFAULT_METHODS, ROLE_KEYS, SIGN_IN_METHODS } from "./constants.js";
import type { SignInMethod } from "./constants.js";

/** role key -> the methods that role may sign in with (security_setting.methods_by_role). */
export type MethodsByRole = Partial<Record<(typeof ROLE_KEYS)[number], SignInMethod[]>>;

export type MethodsCheck = { ok: true; value: MethodsByRole } | { ok: false; problems: Array<{ path: string; problem: string }> };

const isRoleKey = (k: string): k is (typeof ROLE_KEYS)[number] => (ROLE_KEYS as readonly string[]).includes(k);
const isMethod = (m: unknown): m is SignInMethod => typeof m === "string" && (SIGN_IN_METHODS as readonly string[]).includes(m);

/**
 * Rule R10 "Each role keeps at least one method" (SEC-03): a change that leaves a role with no method is refused
 * whole, with every such role named, so nothing is saved. Unknown roles and methods are refused the same way.
 */
export function checkMethodsByRole(input: unknown): MethodsCheck {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, problems: [{ path: "/methodsByRole", problem: "an object of role -> methods" }] };
  }
  const problems: Array<{ path: string; problem: string }> = [];
  const value: MethodsByRole = {};
  for (const [role, methods] of Object.entries(input)) {
    const path = `/methodsByRole/${role}`;
    if (!isRoleKey(role)) problems.push({ path, problem: `unknown role; one of ${ROLE_KEYS.join(", ")}` });
    else if (!Array.isArray(methods) || !methods.every(isMethod)) problems.push({ path, problem: `a list of ${SIGN_IN_METHODS.join(", ")}` });
    else if (methods.length === 0) problems.push({ path, problem: "each role keeps one way in" });
    else value[role] = [...new Set(methods)];
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, value };
}

/**
 * The methods one person may use. Rule R10: guests, external people and people on the exceptions list always keep
 * the email code. A role with no saved row uses DEFAULT_METHODS.
 */
export function methodsFor(input: { roleKey: string; saved: MethodsByRole | null; isException: boolean }): SignInMethod[] {
  const own = input.saved !== null && isRoleKey(input.roleKey) ? input.saved[input.roleKey] : undefined;
  const methods = own && own.length > 0 ? [...own] : [...DEFAULT_METHODS];
  if (input.isException && !methods.includes("email_code")) methods.unshift("email_code");
  return methods;
}
