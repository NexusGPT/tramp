import type { PushNotice, PushPort } from "../../ports/index.js";
import { checkedNotice } from "./notice.js";
import { apnsPayloadBytes } from "./payload.js";

/**
 * The default push adapter (TRAMP_PUSH_MODE=fake): it records every notice and sends nothing.
 * A notice is checked exactly as Apple's adapter checks it, so a notice the fake accepts is one Apple's
 * adapter would send. `delivered` counts the device tokens, as Apple would on success.
 */
export function createFakePush(): PushPort {
  const recorded: PushNotice[] = [];
  return {
    describe: () => ({ state: "fake", note: "records every notice; sends nothing to Apple" }),
    notify: async (notice) => {
      const kept = checkedNotice(notice);
      apnsPayloadBytes(kept);
      recorded.push(kept);
      return { delivered: kept.deviceTokens.length };
    },
    sent: async () => structuredClone(recorded),
  };
}
