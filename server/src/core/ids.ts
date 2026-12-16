import { randomBytes } from "node:crypto";
import { ID_PREFIX } from "@tramp/contracts";
import type { StoreName } from "@tramp/contracts";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** `n` random lowercase letters or digits (rejection sampling: every character equally likely). */
export function randomBody(n: number): string {
  let out = "";
  while (out.length < n) {
    for (const byte of randomBytes(n * 2)) {
      if (byte < 252 && out.length < n) out += ALPHABET[byte % 36];
    }
  }
  return out;
}

/**
 * A new id of a store: its prefix (docs/CONTRACT.md "## Ids") then 20 random lowercase letters or digits
 * (inside the contract's 6 to 40, and under the payment order's 35-character cap: po_ + 20 = 23).
 */
export function newId(store: StoreName): string {
  return `${ID_PREFIX[store]}_${randomBody(20)}`;
}
