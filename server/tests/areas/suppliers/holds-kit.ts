import { registerAreaPort } from "../../../src/ports/v2/index.js";
import type { AreaPorts } from "../../../src/ports/v2/index.js";
import { call, done, idOf } from "../../high-risk/v2/payables/kit.js";
import type { SignedIn } from "../../high-risk/v2/payables/kit.js";
import type { Rig } from "../../high-risk/rig.js";

/** The approvals engine's answer to a submit (the `approvals` area port of svc-approvals). */
type Submit = AreaPorts["approvals"]["submit"];
const waiting: Submit = async () => ({ flowId: "aflw_holdstest00", state: "waiting" });

/**
 * A supplier made by `who` under a New supplier policy: the approvals port is registered for this one call with
 * `submit` (by default the engine answers `waiting`, so the supplier stays `pending` with its creation change).
 */
export async function pendingSupplier(rig: Rig, who: SignedIn, name: string, submit: Submit = waiting): Promise<{ id: string; changeId: string; status: string }> {
  const off = registerAreaPort("approvals", { submit, stateOf: async () => null }, { standIn: true });
  try {
    const made = await call(rig, who, "createSupplier", { body: { name } });
    done(made, "createSupplier", `create ${name} under the policy`);
    return {
      id: idOf(made.body, "prefix:sup", "supplier"),
      changeId: idOf(made.body, "supplier_change", "creation change"),
      status: String((made.body as { supplier?: { status?: unknown } }).supplier?.status),
    };
  } finally {
    off();
  }
}
