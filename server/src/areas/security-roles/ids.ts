import { randomBody } from "../../core/ids.js";

/** The id prefixes of this area's records (contracts/src/v2/records.ts V2_ID_PREFIX and stores STORE_PREFIX). */
export type AreaPrefix = "rol" | "dep" | "loc" | "pgp" | "pfld" | "invk" | "clo" | "psi";

/** A new id: the prefix, then 20 random lowercase letters or digits (as server/src/core/ids.ts newId). */
export function areaId(prefix: AreaPrefix): string {
  return `${prefix}_${randomBody(20)}`;
}
