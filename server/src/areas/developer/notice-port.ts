import type { CoreDatabase } from "../../core/index.js";
import { ApiFailure } from "../../ports/http.js";
import type { RouteRegistrar } from "../../ports/index.js";
import { registerAreaPort } from "../../ports/v2/index.js";
import { noticeSenderOf } from "./adapters/notice-sink.js";
import { secretBoxOf } from "./domain/secret-box.js";
import { emitNotice } from "./usecases/emit-notice.js";
import type { EmitDeps } from "./usecases/emit-notice.js";

let current: EmitDeps | null = null;
let registered = false;

/**
 * Registers AreaPorts.webhooks ONCE per process and binds it to this build's database, secret key, sender and clock
 * (the route file calls it at every app build; the registry is global, so the latest build's settings serve it).
 */
export function bindNoticePort(r: RouteRegistrar): void {
  const key = r.env.TRAMP_SECRET_KEY;
  const db = (r.db ?? null) as CoreDatabase | null;
  current = db === null ? null : { db: db.pool, box: key === undefined ? null : secretBoxOf(key), sender: noticeSenderOf(r.env), clock: r.ports.clock };
  if (registered) return;
  registered = true;
  try {
    registerAreaPort("webhooks", {
      async emit(input) {
        if (current === null) throw new ApiFailure("not_built", "developer notices need the service's database");
        await emitNotice(current, input);
      },
    });
  } catch (error) {
    console.error(`[svc-developer] the webhooks port is not registered: ${error instanceof Error ? error.message : String(error)}`);
  }
}
