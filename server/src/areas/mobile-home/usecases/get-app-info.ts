import { CONTRACT_VERSION } from "@tramp/contracts";
import type { CoreDatabase } from "../../../core/index.js";
import { organisationName } from "../adapters/read-pg.js";

/** MIN_APP_VERSION (mobile-app.md section 7): the server's release, set at deploy; 1.0.0 when the deploy sets none. */
export const DEFAULT_MIN_APP_VERSION = "1.0.0";

/**
 * GET /v1/app (getAppInfo, open; APP-01): what the phone needs before signing in. The organisation's name of
 * this copy, the lowest app version the server accepts (an older app shows "Update tramp"), the server's version.
 */
export async function getAppInfo(db: CoreDatabase | null, minAppVersion: string): Promise<{ organisationName: string | null; minAppVersion: string; serverVersion: string }> {
  return { organisationName: db === null ? null : await organisationName(db), minAppVersion, serverVersion: CONTRACT_VERSION };
}
