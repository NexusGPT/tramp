import { fakeAccountingPort } from "../adapters/accounting/fake.js";
import { liveAccountingPort } from "../adapters/accounting/live.js";
import { createBankPort, createNexusBank, type NexusBank } from "../adapters/bank/index.js";
import { createEcbPort } from "../adapters/ecb/index.js";
import { createFilesPort } from "../adapters/files/index.js";
import { NEXUS_DEFAULT_BASE_URL } from "../adapters/nexus/index.js";
import { createPdfPort } from "../adapters/pdf/index.js";
import { createPushPort } from "../adapters/push/index.js";
import { createNexusTaskReader, createReaderPort } from "../adapters/reader/index.js";
import { createSenderPort } from "../adapters/sender/index.js";
import { buildMailPort } from "./build-mail.js";
import { makeClock } from "./clock.js";
import { NO_LINKS } from "./connections.js";
import type { BankPort, ConnectionDirectory, ConnectorHealth, PlatformLink, Ports, ReaderPort } from "./connectors.js";
import { hasNexus, type ServerEnv } from "./env.js";
import { ApiFailure } from "./http.js";
import { fakeOutsidePorts } from "./v2/outside.js";

export interface BuildDeps {
  /**
   * The platform credential of each mailbox and bank link, read from the connection records at each call
   * (main.ts passes server-core's `connectionDirectoryOf(db)`, or NO_LINKS without a database).
   * Absent: every live mail call refuses; the bank's platform route keeps the adapter's own behaviour (CT-084).
   */
  connections?: ConnectionDirectory;
  /** The database pool for TRAMP_FILES_MODE=postgres: main.ts passes the core's one pool. */
  database?: Parameters<typeof createFilesPort>[1];
  /** Error lines carry the real cause; defaults to stderr. */
  log?: (line: string) => void;
}

const BANK_PROVIDERS: ReadonlySet<PlatformLink["provider"]> = new Set(["belfius", "bnp_paribas_fortis", "kbc", "ing"]);
const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const tail = (iban: string): string => `…${iban.replace(/\s+/g, "").slice(-4)}`;
const NOT_CONNECTED = "this bank account is not connected on this copy";

/** Wires each port to its adapter's factory. Each adapter chooses fake, sink or live from the settings itself. */
export function buildPorts(env: ServerEnv, deps: BuildDeps = {}): Ports {
  const log = deps.log ?? ((line: string) => console.error(line));
  const connections = deps.connections ?? NO_LINKS;
  const linkOf = async (what: string, find: () => Promise<PlatformLink | null>): Promise<PlatformLink | null> => {
    try {
      return await find();
    } catch (err) {
      log(`${what}: the connection records could not be read: ${errorText(err)}`);
      throw new ApiFailure("upstream_down", "the connection records could not be read");
    }
  };
  const mail = buildMailPort(env, (mailbox) => linkOf("mail", () => connections.mailbox(mailbox)));
  return {
    bank: bankPort(env, deps.connections === undefined ? undefined : (iban) => linkOf("bank", () => connections.bankAccount(iban)), log),
    mail,
    reader: readerPort(env),
    sender: createSenderPort(env),
    push: createPushPort(env),
    files: createFilesPort(env, deps.database),
    pdf: createPdfPort(env),
    clock: makeClock(env),
    ...fakeOutsidePorts(), // version 2 outside systems: fakes until each area wires its live adapter here
    // the ECB: fake (answers no invented rate) unless TRAMP_ECB_LIVE=yes (the public daily feed, read only, no key)
    ecb: env.TRAMP_ECB_LIVE === "yes" ? createEcbPort("live", { today: makeClock(env).today }) : createEcbPort("fake"),
    accounting: env.TRAMP_ACCOUNTING_LIVE === "yes" ? liveAccountingPort() : fakeAccountingPort(),
  };
}

/**
 * The bank. The MyBanx settings of the contract (NEXUS_MYBANX_TOOL_ID, MYBANX_SENDER_EMAIL) are handed to the
 * Nexus route here (hand-back to adapter-bank: read them in createBankPort). With a connection directory, EVERY
 * call names the credential of its own account's bank link; an account without a usable link refuses before any
 * platform call, and never borrows another account's credential (docs/DIGEST.md trap 16).
 */
function bankPort(env: ServerEnv, linkOf: ((iban: string) => Promise<PlatformLink | null>) | undefined, log: (line: string) => void): BankPort {
  if (env.TRAMP_BANK_MODE !== "nexus" || !hasNexus(env) || env.NEXUS_API_KEY === undefined) return createBankPort(env);
  const apiKey = env.NEXUS_API_KEY;
  const make = (credentialId?: string): NexusBank =>
    createNexusBank({
      client: { baseUrl: env.NEXUS_BASE_URL ?? NEXUS_DEFAULT_BASE_URL, apiKey },
      ...(credentialId === undefined ? {} : { credentialId }),
      ...(env.NEXUS_MYBANX_TOOL_ID === undefined ? {} : { toolId: env.NEXUS_MYBANX_TOOL_ID }),
      ...(env.MYBANX_SENDER_EMAIL === undefined ? {} : { senderEmail: env.MYBANX_SENDER_EMAIL }),
      ...(env.TRAMP_PUBLIC_URL === undefined ? {} : { redirectUrl: new URL("/payments/done", env.TRAMP_PUBLIC_URL).toString() }),
    });
  if (linkOf === undefined) return make();
  const byCredential = new Map<string, NexusBank>();
  let last: ConnectorHealth = { state: "live", note: "MyBanx through the Nexus platform, each account with its own link's credential; not called yet" };
  /** One call on the bank of the account's OWN link; `none` answers, with no platform call, when it has no usable link. */
  const through = async <T>(what: string, iban: string, call: (bank: NexusBank) => Promise<T>, none: () => T): Promise<T> => {
    const link = await linkOf(iban);
    if (link === null || !BANK_PROVIDERS.has(link.provider)) {
      log(`bank.${what}: account ${tail(iban)} has no connected bank link naming its own credential: refused, no platform call`);
      return none();
    }
    const bank = byCredential.get(link.credentialId) ?? make(link.credentialId);
    byCredential.set(link.credentialId, bank);
    try {
      return await call(bank);
    } finally {
      last = bank.describe();
    }
  };
  const refuse = (): never => { throw new ApiFailure("upstream_down", NOT_CONNECTED); };
  return {
    describe: () => last,
    listMovements: (input) => through("listMovements", input.iban, (bank) => bank.listMovements(input), refuse),
    balance: (input) => through("balance", input.iban, (bank) => bank.balance(input), refuse),
    createPayment: (input) => through("createPayment", input.fromIban, (bank) => bank.createPayment(input), () => ({ kind: "refused" as const, why: NOT_CONNECTED })),
  };
}

/** The reader: the adapter's own factory, except the platform route once TRAMP_READER_TASK_ID names its task (hand-back to adapter-reader). */
function readerPort(env: ServerEnv): ReaderPort {
  if (env.TRAMP_READER_MODE === "nexus" && hasNexus(env) && env.NEXUS_API_KEY !== undefined && env.TRAMP_READER_TASK_ID !== undefined) {
    return createNexusTaskReader({ baseUrl: env.NEXUS_BASE_URL ?? NEXUS_DEFAULT_BASE_URL, apiKey: env.NEXUS_API_KEY, taskId: env.TRAMP_READER_TASK_ID });
  }
  return createReaderPort(env);
}
