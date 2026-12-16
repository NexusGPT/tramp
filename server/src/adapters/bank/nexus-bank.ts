import type { IsoDate, Money } from "@tramp/contracts";
import type { z } from "zod";
import type { BankMovement, BankPort, ConnectorHealth } from "../../ports/index.js";
import { ApiFailure } from "../../ports/index.js";
import { compactIban, printedIban, structuredReference } from "./iban.js";
import {
  MybanxBalance,
  MybanxBankAccounts,
  MybanxPaymentResponse,
  MybanxTransactionPage,
  centsOf,
  toBankMovement,
} from "./mybanx.js";
import type { NexusCallError, NexusClientConfig, Result } from "./nexus-client.js";
import { executeAction, findExternalTools } from "./nexus-client.js";

/** The operationIds of evidence/mybanx/swagger-v2.json this adapter calls (nexus-connectors keeps them in its description). */
export const MYBANX_ACTIONS = {
  listBankAccounts: "ListBankAccounts",
  listTransactions: "ListTransactions",
  latestBalance: "GetLatestBalance",
  createPayment: "CreatePayment",
  pilot: "GetPilotMessage",
} as const;

/** MyBanx pages: 0 (newest) to 999, at most 200 transactions each (swagger-v2.json, ListTransactions). */
const PAGE_SIZE = 200;
const LAST_PAGE = 999;
/** SEPA end-to-end id limit (swagger-v2.json, Payment.end2EndId). */
const END_TO_END_MAX = 35;

export interface NexusBankConfig {
  client: NexusClientConfig;
  /** The platform's MyBanx tool. Absent → found once by name ("mybanx") among the org's custom tools. */
  toolId?: string;
  credentialId?: string;
  /** The MyBanx user who approves payments (CreatePayment.senderEmail). Absent → every payment is refused. */
  senderEmail?: string;
  /** Where the bank sends the payer back (CreatePayment.redirectURL). Absent → every payment is refused. */
  redirectUrl?: string;
  /** Error lines carry the REAL upstream message; defaults to stderr. */
  log?: (line: string) => void;
}

export interface NexusBank extends BankPort {
  /** MyBanx pilot mode: the latest pending message, marked delivered by MyBanx; null when none is pending. */
  readPilotMessage(): Promise<string | null>;
}

type CreatePaymentInput = Parameters<BankPort["createPayment"]>[0];
type CreatePaymentAnswer = Awaited<ReturnType<BankPort["createPayment"]>>;

export function createNexusBank(config: NexusBankConfig): NexusBank {
  const log = config.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  let toolId: string | undefined = config.toolId;
  const accountIds = new Map<string, string>();
  let last: ConnectorHealth = { state: "live", note: "MyBanx through the Nexus platform; not called yet" };

  const fail = (what: string, error: NexusCallError): ApiFailure => {
    log(`bank.${what}: ${error.kind} failure (status ${error.status ?? "none"}): ${error.message}`);
    last = { state: "live", note: `last ${what} failed: ${error.kind}${error.status === null ? "" : ` ${error.status}`}` };
    if (error.kind === "upstream" && error.status === 409) return new ApiFailure("conflict", "the bank is still creating this payment; try again");
    return new ApiFailure("upstream_down", `the bank did not answer (${what})`);
  };

  const resolveTool = async (): Promise<string> => {
    if (toolId !== undefined) return toolId;
    const found = await findExternalTools(config.client, "mybanx");
    if (!found.ok) throw fail("findTool", found.error);
    const matches = found.value.filter((t) => t.name.toLowerCase().includes("mybanx"));
    const only = matches[0];
    if (matches.length !== 1 || only === undefined) {
      throw fail("findTool", { kind: "nexus", status: null, message: `expected one MyBanx tool on the platform, found ${matches.length}` });
    }
    toolId = only.id;
    return only.id;
  };

  const run = async (what: string, action: string, input: Record<string, unknown>): Promise<unknown> => {
    const id = await resolveTool();
    const answer: Result<unknown, NexusCallError> = await executeAction(config.client, {
      toolId: id,
      action,
      input,
      ...(config.credentialId === undefined ? {} : { credentialId: config.credentialId }),
    });
    if (!answer.ok) throw fail(what, answer.error);
    return answer.value;
  };

  const parse = <S extends z.ZodType>(what: string, schema: S, payload: unknown): z.infer<S> => {
    const parsed = schema.safeParse(payload);
    if (parsed.success) return parsed.data;
    const issue = parsed.error.issues[0];
    throw fail(what, { kind: "upstream", status: null, message: `answer breaks MyBanx's shape at ${issue?.path.join(".") ?? "?"}: ${issue?.message ?? "?"}` });
  };

  const bankAccountId = async (iban: string): Promise<string> => {
    const key = compactIban(iban);
    const known = accountIds.get(key);
    if (known !== undefined) return known;
    const payload = await run("listBankAccounts", MYBANX_ACTIONS.listBankAccounts, {});
    const accounts = payload === null ? [] : parse("listBankAccounts", MybanxBankAccounts, payload);
    for (const account of accounts) accountIds.set(compactIban(account.account), account.id);
    const id = accountIds.get(key);
    if (id === undefined) {
      log(`bank.listBankAccounts: MyBanx holds no bank account ${printedIban(iban) ?? "(not an IBAN)"} (${accounts.length} accounts listed)`);
      throw new ApiFailure("upstream_down", "this bank account is not connected at the bank service");
    }
    return id;
  };

  const listMovements = async ({ iban, since }: { iban: string; since: IsoDate }): Promise<BankMovement[]> => {
    const accountId = await bankAccountId(iban);
    const printed = printedIban(iban) ?? iban;
    const movements: BankMovement[] = [];
    for (let page = 0; page <= LAST_PAGE; page += 1) {
      const payload = await run("listMovements", MYBANX_ACTIONS.listTransactions, { bankAccountId: accountId, pageId: page, pageSize: PAGE_SIZE });
      if (payload === null) break; // 204: past the last page
      const transactions = parse("listMovements", MybanxTransactionPage, payload);
      if (transactions.length === 0) break;
      let reachedOlder = false;
      for (const tx of transactions) {
        const mapped = toBankMovement(tx, printed);
        if (!mapped.ok) {
          log(`bank.listMovements: sequence ${tx.sequence} of ${printed} not read: ${mapped.why}`);
          continue;
        }
        if (mapped.warning !== null) log(`bank.listMovements: ${mapped.warning}`);
        if (mapped.movement.date < since) {
          reachedOlder = true; // newest first: everything after this is older too
          continue;
        }
        movements.push(mapped.movement);
      }
      if (reachedOlder || transactions.length < PAGE_SIZE) break;
    }
    last = { state: "live", note: `MyBanx through the Nexus platform; last read ${movements.length} movements` };
    return movements.reverse(); // oldest first, as the fake answers
  };

  const balance = async ({ iban }: { iban: string }): Promise<Money | null> => {
    const accountId = await bankAccountId(iban);
    const payload = await run("balance", MYBANX_ACTIONS.latestBalance, { bankAccountId: accountId });
    if (payload === null) return null; // 204: no balance received yet
    const parsed = parse("balance", MybanxBalance, payload);
    if (parsed.amount < 0) {
      log(`bank.balance: ${printedIban(iban) ?? iban} is overdrawn (${parsed.amount}); tramp shows no balance`);
      return null;
    }
    return { cents: centsOf(parsed.amount), currency: "EUR" };
  };

  const createPayment = async (input: CreatePaymentInput): Promise<CreatePaymentAnswer> => {
    if (config.senderEmail === undefined || config.redirectUrl === undefined) {
      log("bank.createPayment: refused locally: no MyBanx sender email or return address is set on this copy");
      return { kind: "refused", why: "payments through the bank are not set up on this copy" };
    }
    const toIban = printedIban(input.toIban);
    if (toIban === null) return { kind: "refused", why: "the beneficiary account is not an IBAN" };
    const accountId = await bankAccountId(input.fromIban);
    const structured = structuredReference(input.reference);
    const request: Record<string, unknown> = {
      bankAccountId: accountId,
      "Idempotency-Key": input.idempotencyKey,
      redirectURL: config.redirectUrl,
      senderEmail: config.senderEmail,
      counterpartyIBAN: compactIban(toIban),
      counterpartName: input.beneficiary,
      amount: input.amount.cents / 100,
      currency: "EUR",
      end2EndId: input.idempotencyKey.slice(0, END_TO_END_MAX),
      // BILL-61; BILL-53: MyBanx's dateExecution is a date-time, so the day goes at noon UTC (the same day in Europe)
      isInstant: input.instant ?? false,
      ...(input.requestedDate === undefined ? {} : { dateExecution: `${input.requestedDate}T12:00:00Z` }),
      dynamicFields: { trampPaymentOrderId: input.idempotencyKey },
      ...(structured === null ? { remittanceUnstructured: input.reference } : { remittanceStructuredRef: structured }),
    };
    const id = await resolveTool();
    const answer = await executeAction(config.client, {
      toolId: id,
      action: MYBANX_ACTIONS.createPayment,
      input: request,
      ...(config.credentialId === undefined ? {} : { credentialId: config.credentialId }),
    });
    if (!answer.ok) {
      // MyBanx 401 = no payment right, account not given, or sender not a user: the bank refused, details to copy.
      if (answer.error.kind === "upstream" && answer.error.status !== null && answer.error.status >= 400 && answer.error.status < 500 && answer.error.status !== 409) {
        log(`bank.createPayment: refused by MyBanx (status ${answer.error.status}): ${answer.error.message}`);
        return { kind: "refused", why: `the bank refused the payment (${answer.error.status})` };
      }
      throw fail("createPayment", answer.error);
    }
    const created = parse("createPayment", MybanxPaymentResponse, answer.value);
    if (created.url === null || created.url === undefined || created.url.length === 0) {
      log(`bank.createPayment: MyBanx payment ${created.id} came back without an approval link`);
      return { kind: "refused", why: "the bank gave no approval link" };
    }
    return { kind: "bank_link", url: created.url, bankPaymentId: created.id };
  };

  const readPilotMessage = async (): Promise<string | null> => {
    const payload = await run("pilot", MYBANX_ACTIONS.pilot, {});
    if (payload === null) return null;
    return typeof payload === "string" ? payload : JSON.stringify(payload);
  };

  return { describe: () => last, listMovements, balance, createPayment, readPilotMessage };
}
