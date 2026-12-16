import { fakeAccountingPort } from "../../adapters/accounting/fake.js";
import type { AccountingPort } from "../../adapters/accounting/port.js";
import { V2Failure } from "./errors.js";

/**
 * The outside systems of version 2, as ports (docs/CORE-SEAMS-V2.md "test fakes", asked by the three money test
 * parts). Each area part writes the live adapter of its system (adapters/accounting, adapters/ai, adapters/einvoice,
 * adapters/ecb) and wires it in ports/build.ts; until then, and in every test, these fakes stand in. Every fake
 * records what it was asked (`recorded()`), the convention of version 1's `ports.mail.sent()`.
 */
type Rec = Record<string, unknown>;

/** The accounting port is svc-sync's (CORE-SEAMS-V2): its connectors, the core's push and remoteSuppliers, the fake's hooks. */
export type { AccountingPort } from "../../adapters/accounting/port.js";
export interface AiPort {
  /** One completion; refuses with needs_ai_key when no key is set (ai-agents.md). */
  complete(input: Rec): Promise<Rec & { text: string }>;
  answerWith?(answer: Rec & { text: string }): Promise<void>;
  recorded?(): Promise<Rec[]>;
}
export interface PeppolPort {
  send(input: Rec): Promise<{ messageId: string }>;
  recorded?(): Promise<Rec[]>;
}
export interface EcbPort {
  ratesOn(input: { date: string; currencies: readonly string[] }): Promise<Array<{ currency: string; date: string; rateMicros: number }>>;
  recorded?(): Promise<Rec[]>;
}
/** Where a sign-in came from (SEC-21's alert); null when unknown. */
export interface IpPlacePort {
  placeOf(ip: string): Promise<{ place: string | null; network: string | null }>;
}
export interface OutsidePorts {
  accounting: AccountingPort;
  ai: AiPort;
  peppol: PeppolPort;
  ecb: EcbPort;
  ipPlace: IpPlacePort;
}

const copy = <T>(v: T): T => structuredClone(v);

/** The fake accounting software (svc-sync's adapters/accounting/fake.ts): the tests and every copy in fake mode. */
export function fakeAccounting(): AccountingPort {
  return fakeAccountingPort();
}

export function fakeAi(): AiPort {
  const queued: Array<Rec & { text: string }> = [];
  const log: Rec[] = [];
  return {
    async complete(input) {
      log.push(copy(input));
      const next = queued.shift();
      if (next === undefined) throw new V2Failure("needs_ai_key", "no AI key on this copy (fake AI with no answer queued)");
      return next;
    },
    answerWith: async (answer) => void queued.push(copy(answer)),
    recorded: async () => copy(log),
  };
}

export function fakePeppol(): PeppolPort {
  const log: Rec[] = [];
  return {
    async send(input) {
      log.push(copy(input));
      return { messageId: `fake-peppol-${log.length}` };
    },
    recorded: async () => copy(log),
  };
}

export function fakeEcb(): EcbPort {
  const log: Rec[] = [];
  return {
    async ratesOn(input) {
      log.push(copy(input) as unknown as Rec);
      return [];
    },
    recorded: async () => copy(log),
  };
}

export const unknownIpPlace = (): IpPlacePort => ({ placeOf: async () => ({ place: null, network: null }) });

export function fakeOutsidePorts(): OutsidePorts {
  return { accounting: fakeAccounting(), ai: fakeAi(), peppol: fakePeppol(), ecb: fakeEcb(), ipPlace: unknownIpPlace() };
}
