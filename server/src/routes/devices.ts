import { DevicesApi } from "@tramp/contracts";
import { ctxOf } from "../core/index.js";
import type { RouteRegistrar } from "../ports/index.js";
import { registerDevice } from "../usecases/register-device.js";

/**
 * Route file of lane api-devices: every route of contracts/src/routes.ts whose file is "devices". Thin: one use
 * case per route. The registrar has already refused a body outside the contract (400 invalid); the parse here
 * types it from the same schema instead of a cast.
 */
export default function routes(r: RouteRegistrar): void {
  r.serve("PUT /v1/devices", async (request) =>
    registerDevice(ctxOf(request), { params: undefined, query: undefined, body: DevicesApi.RegisterDeviceBody.parse(request.body) }),
  );
}
