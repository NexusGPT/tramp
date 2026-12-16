import { ApiFailure } from "../../../ports/http.js";
import { areaPort } from "../../../ports/v2/index.js";
import type { AreaPortName, AreaPorts } from "../../../ports/v2/index.js";

/**
 * Another area's port when its part has registered it, else null. Only "not registered yet" becomes null; any other
 * failure is rethrown (a port that answers wrongly is never treated as absent).
 */
export function portOrNull<K extends AreaPortName>(name: K): AreaPorts[K] | null {
  try {
    return areaPort(name);
  } catch (error) {
    if (error instanceof ApiFailure && error.code === "not_built") return null;
    throw error;
  }
}
