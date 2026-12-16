import type { AccountingPort } from "../../adapters/accounting/port.js";
import { ApiFailure } from "../../ports/http.js";
import type { Ports } from "../../ports/index.js";

/**
 * The accounting port of this copy. It is wired by buildPorts (server/src/ports/build.ts, core-seams-v2): the fake
 * software (adapters/accounting/fake.ts) in fake mode, the live port (adapters/accounting/live.ts) otherwise. Until
 * that seam lands every request that talks to the software answers 501 not_built naming it (lead's rule of 15 Dec).
 */
export const ACCOUNTING_PORT_SEAM =
  "needs ports.accounting in buildPorts (core-seams-v2: fakeAccountingPort() in fake mode, liveAccountingPort() otherwise; svc-sync handoff 'Core seams')";

export function accountingPortOf(ports: Ports): AccountingPort {
  const port = (ports as unknown as { accounting?: AccountingPort }).accounting;
  if (port === undefined || port === null) throw new ApiFailure("not_built", ACCOUNTING_PORT_SEAM);
  return port;
}

export function hasAccountingPort(ports: Ports): boolean {
  return (ports as unknown as { accounting?: AccountingPort }).accounting !== undefined;
}
