import { ApiFailure } from "../../ports/index.js";
import type { Route } from "./constants.js";
import type { IntakeMessage } from "./domain/address.js";

/**
 * Port: the emails of one connected mailbox that reached one intake address since a day. extension.md section 6
 * puts this on the mail port as `listByAddress` (a change of server/src/ports/mail-port.ts, which is not this part's
 * file: "Core seams" in docs/lanes/svc-intake.md). Until that lands, the service's source is MISSING and says so:
 * the mailbox job reads nothing, logs why, and keeps every address's last read time, so no email is lost.
 */
export interface IntakeMailSource {
  describe(): { state: "missing" | "sink" | "live"; note: string };
  execute(input: { mailbox: string; route: Route; routeValue: string | null; address: string; since: string }): Promise<IntakeMessage[]>;
}

const MISSING: IntakeMailSource = {
  describe: () => ({ state: "missing", note: "the mail port has no listByAddress yet (core seam CS-2 of docs/lanes/svc-intake.md)" }),
  execute: async () => {
    throw new ApiFailure("upstream_down", "the mail port cannot list mail by address yet (core seam CS-2)");
  },
};

let current: IntakeMailSource = MISSING;

/** The source the mailbox job reads. */
export function intakeMailSource(): IntakeMailSource {
  return current;
}

/** Sets the source (the core seam's wiring, a demo or a test); returns the function that puts the previous one back. */
export function setIntakeMailSource(source: IntakeMailSource): () => void {
  const previous = current;
  current = source;
  return () => {
    current = previous;
  };
}

/** A source that holds only what `deliver` puts in it, per mailbox (tests and demos; it reads no real mailbox). */
export function createIntakeMailSink(): IntakeMailSource & { deliver(mailbox: string, message: IntakeMessage): void } {
  const boxes = new Map<string, IntakeMessage[]>();
  return {
    describe: () => ({ state: "sink", note: "holds only the mail delivered to it; reads no real mailbox" }),
    execute: async ({ mailbox, since }) => (boxes.get(mailbox.toLowerCase()) ?? []).filter((m) => m.receivedAt.slice(0, 10) >= since),
    deliver(mailbox, message) {
      const key = mailbox.toLowerCase();
      boxes.set(key, [...(boxes.get(key) ?? []), message]);
    },
  };
}
