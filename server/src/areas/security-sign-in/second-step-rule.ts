import type { FirstStepMethod } from "./constants.js";

/** A trusted device as the rule reads it (trusted_device row). */
export interface DeviceTrust {
  trustedAt: string;
  trustedUntil: string;
  revokedAt: string | null;
}

/**
 * Rule R11 (SEC-16): is a second step asked after this first step?
 * - never after SAML (the provider did it);
 * - never from a trusted device: trusted, not revoked, not past trusted_until, and trusted AFTER the person's last
 *   second-step reset (a reset ends every trust);
 * - after Google, Microsoft or a passkey (with user verification: a factor of its own) only on a risk signal (`[proposed]`: refused tries in the last day; a new country or
 *   network provider once an IP database is installed);
 * - after the email code always (a new or untrusted device).
 */
export function needsSecondStep(input: {
  method: FirstStepMethod;
  device: DeviceTrust | null;
  secondStepResetAt: string | null;
  now: string;
  riskSignal: boolean;
}): boolean {
  if (input.method === "saml") return false;
  if (isTrusted(input.device, input.secondStepResetAt, input.now)) return false;
  if (input.method === "google" || input.method === "microsoft" || input.method === "passkey") return input.riskSignal;
  return true;
}

export function isTrusted(device: DeviceTrust | null, resetAt: string | null, now: string): boolean {
  if (device === null || device.revokedAt !== null) return false;
  const t = Date.parse(now);
  if (Date.parse(device.trustedUntil) <= t) return false;
  return resetAt === null || Date.parse(device.trustedAt) > Date.parse(resetAt);
}
