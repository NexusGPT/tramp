import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { IsoDate, Money } from "@tramp/contracts";
import { z } from "zod";
import type { BankMovement, BankPort, ConnectorHealth } from "../../ports/index.js";
import { ApiFailure } from "../../ports/index.js";
import { compactIban, printedIban } from "./iban.js";
import { MybanxBalance, MybanxBankAccounts, MybanxTransactionPage, centsOf, toBankMovement } from "./mybanx.js";

/** MyBanx's public API (evidence/mybanx/doc-authentication.md). */
export const MYBANX_BASE_URL = "https://api.mybanx.io";
/** The two key files read from TRAMP_MYBANX_KEYS_DIR at each sign-in, never kept, never logged. */
export const MYBANX_KEY_FILES = { application: "mybanx-app.key", client: "mybanx-client.key" } as const;
/** MyBanx pages: 0 (newest) to 999, at most 200 transactions each (swagger-v2.json, ListTransactions). */
const PAGE_SIZE = 200;
const LAST_PAGE = 999;
/** The bearer is renewed this long before its validUntil (the doc: "shortly before"). */
const RENEW_BEFORE_MS = 5 * 60 * 1000;
/** Longest MyBanx error text a log line or a health note carries. */
const MESSAGE_MAX = 300;

/** The answer of POST /v2/auth and POST /v2/auth/refresh (swagger-v2.json, myBanks.API.DTO.AccessToken). */
const AccessToken = z.looseObject({ bearer: z.string().min(1), validUntil: z.string().min(10), refreshToken: z.string().min(1).nullish() });

export interface MybanxDirectConfig {
  /** The folder holding mybanx-app.key and mybanx-client.key (TRAMP_MYBANX_KEYS_DIR). Absent → `missing`. */
  keysDir: string | undefined;
  /** Absent: https://api.mybanx.io. Tests point it at a local stand-in. */
  baseUrl?: string;
  /** Error lines carry MyBanx's real status and message, never a key or a token; defaults to stderr. */
  log?: (line: string) => void;
  /** Milliseconds since 1970; tests move it to cross the 2-hour expiry. */
  now?: () => number;
}

interface Token {
  bearer: string;
  validUntil: number;
  /** Single use: set to null the moment it is sent, so it can never be sent twice. */
  refreshToken: string | null;
}

type Keys = { ok: true; applicationKey: string; clientKey: string } | { ok: false; why: string };

/** Thrown inside the adapter when MyBanx answers with an error; `status` null = no answer at all. */
class MybanxError extends Error {
  constructor(
    readonly status: number | null,
    readonly what: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * tramp's bank port reading MyBanx DIRECTLY over HTTPS with the copy's own read-only key (TRAMP_BANK_MODE=mybanx).
 * Calls nothing at creation. The only POSTs are the two sign-in calls; payments are refused locally.
 */
export function createMybanxDirectBank(config: MybanxDirectConfig): BankPort {
  const baseUrl = (config.baseUrl ?? MYBANX_BASE_URL).replace(/\/+$/, "");
  const log = config.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const now = config.now ?? (() => Date.now());
  const accountIds = new Map<string, string>();
  let token: Token | null = null;
  let renewing: Promise<Token> | null = null;
  let last: ConnectorHealth = { state: "live", note: "MyBanx read directly with this copy's read-only key; not called yet" };
  /** Every secret seen this process (keys, bearers, refresh tokens): scrubbed from any text that leaves the adapter. */
  const secrets = new Set<string>();

  const scrub = (text: string): string => {
    let out = text;
    for (const secret of secrets) if (secret.length > 0) out = out.split(secret).join("[secret]");
    return out.length > MESSAGE_MAX ? `${out.slice(0, MESSAGE_MAX)}…` : out;
  };

  const readKeys = (): Keys => {
    const dir = config.keysDir;
    if (dir === undefined || dir.trim().length === 0) return { ok: false, why: "TRAMP_MYBANX_KEYS_DIR is not set" };
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return { ok: false, why: `the keys folder ${dir} does not exist` };
    const read = (file: string): string | null => {
      const path = join(dir, file);
      if (!existsSync(path)) return null;
      const text = readFileSync(path, "utf8").trim();
      return text.length === 0 ? null : text;
    };
    const applicationKey = read(MYBANX_KEY_FILES.application);
    if (applicationKey === null) return { ok: false, why: `the key file ${MYBANX_KEY_FILES.application} is missing or empty in ${dir}` };
    const clientKey = read(MYBANX_KEY_FILES.client);
    if (clientKey === null) return { ok: false, why: `the key file ${MYBANX_KEY_FILES.client} is missing or empty in ${dir}` };
    secrets.add(applicationKey);
    secrets.add(clientKey);
    return { ok: true, applicationKey, clientKey };
  };

  const failed = (error: MybanxError): ApiFailure => {
    const status = error.status === null ? "no answer" : `status ${error.status}`;
    const message = scrub(error.message);
    log(`bank.${error.what}: MyBanx failed (${status}): ${message}`);
    last = { state: "live", note: `failed: ${error.what}: MyBanx ${status}: ${message}` };
    return new ApiFailure("upstream_down", `the bank did not answer (${error.what})`);
  };

  /** One HTTP call to MyBanx; any status is returned, only a transport failure throws. */
  const send = async (what: string, method: "GET" | "POST", path: string, bearer: string | null, body?: unknown): Promise<{ status: number; text: string }> => {
    const headers: Record<string, string> = { accept: "application/json" };
    if (bearer !== null) headers.authorization = `Bearer ${bearer}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    try {
      const res = await fetch(`${baseUrl}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: res.status, text: await res.text() };
    } catch (cause) {
      throw new MybanxError(null, what, cause instanceof Error ? cause.message : String(cause));
    }
  };

  const tokenOf = (what: string, text: string): Token => {
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new MybanxError(200, what, "the sign-in answer is not JSON");
    }
    const parsed = AccessToken.safeParse(payload);
    const validUntil = parsed.success ? Date.parse(parsed.data.validUntil) : Number.NaN;
    if (!parsed.success || Number.isNaN(validUntil)) throw new MybanxError(200, what, "the sign-in answer has no bearer or no readable validUntil");
    secrets.add(parsed.data.bearer);
    if (parsed.data.refreshToken) secrets.add(parsed.data.refreshToken);
    return { bearer: parsed.data.bearer, validUntil, refreshToken: parsed.data.refreshToken ?? null };
  };

  /** POST /v2/auth with the keys read now. */
  const signIn = async (): Promise<Token> => {
    const keys = readKeys();
    if (!keys.ok) {
      log(`bank.auth: ${keys.why}`);
      last = { state: "missing", note: keys.why };
      throw new ApiFailure("upstream_down", "the bank keys are not set up on this copy");
    }
    const answer = await send("auth", "POST", "/v2/auth", null, { applicationKey: keys.applicationKey, clientKey: keys.clientKey, whoAmI: "tramp" });
    if (answer.status !== 200) throw new MybanxError(answer.status, "auth", answer.text || "(empty answer)");
    return tokenOf("auth", answer.text);
  };

  /** POST /v2/auth/refresh; the refresh token is consumed BEFORE the call, whatever the answer. Null = sign in again. */
  const refresh = async (current: Token): Promise<Token | null> => {
    const used = current.refreshToken;
    current.refreshToken = null;
    if (used === null) return null;
    const answer = await send("refresh", "POST", "/v2/auth/refresh", null, { refreshToken: used });
    if (answer.status === 200) return tokenOf("refresh", answer.text);
    log(`bank.refresh: MyBanx refused the refresh (status ${answer.status}): ${scrub(answer.text || "(empty answer)")}; signing in again`);
    return null;
  };

  /** The one place a bearer is renewed: concurrent callers share the same in-flight promise. */
  const renew = (): Promise<Token> => {
    if (renewing !== null) return renewing;
    const run = async (): Promise<Token> => {
      const fresh = (token === null ? null : await refresh(token)) ?? (await signIn());
      token = fresh;
      return fresh;
    };
    renewing = run().finally(() => {
      renewing = null;
    });
    return renewing;
  };

  const bearer = async (): Promise<string> => {
    if (token !== null && now() < token.validUntil - RENEW_BEFORE_MS) return token.bearer;
    return (await renew()).bearer;
  };

  /** A read with the bearer; a 401 renews once (or waits for a renewal already made) and retries once. */
  const read = async (what: string, path: string): Promise<{ status: number; text: string }> => {
    const first = await bearer();
    const answer = await send(what, "GET", path, first);
    if (answer.status !== 401) return answer;
    const second = token !== null && token.bearer !== first ? token.bearer : (await renew()).bearer;
    const retry = await send(what, "GET", path, second);
    if (retry.status === 401) throw new MybanxError(401, what, `refused after a fresh bearer (an access right, not the token): ${retry.text || "(empty answer)"}`);
    return retry;
  };

  /** A JSON read: 204 → null; any other non-2xx → MybanxError with MyBanx's own text. */
  const readJson = async <S extends z.ZodType>(what: string, path: string, schema: S): Promise<z.infer<S> | null> => {
    const answer = await read(what, path);
    if (answer.status === 204) return null;
    if (answer.status !== 200 && answer.status !== 206) throw new MybanxError(answer.status, what, answer.text || "(empty answer)");
    if (answer.status === 206) log(`bank.${what}: MyBanx says the bank consent is not active: data is no longer refreshed`);
    let payload: unknown;
    try {
      payload = JSON.parse(answer.text);
    } catch {
      throw new MybanxError(answer.status, what, "the answer is not JSON");
    }
    const parsed = schema.safeParse(payload);
    if (parsed.success) return parsed.data;
    const issue = parsed.error.issues[0];
    throw new MybanxError(answer.status, what, `answer breaks MyBanx's shape at ${issue?.path.join(".") ?? "?"}: ${issue?.message ?? "?"}`);
  };

  const guarded = async <T>(call: () => Promise<T>): Promise<T> => {
    try {
      return await call();
    } catch (error) {
      if (error instanceof MybanxError) throw failed(error);
      throw error;
    }
  };

  const bankAccountId = async (iban: string): Promise<string> => {
    const key = compactIban(iban);
    const known = accountIds.get(key);
    if (known !== undefined) return known;
    const accounts = (await readJson("listBankAccounts", "/v2/companies/bankaccounts", MybanxBankAccounts)) ?? [];
    for (const account of accounts) accountIds.set(compactIban(account.account), account.id);
    const id = accountIds.get(key);
    if (id === undefined) {
      log(`bank.listBankAccounts: MyBanx holds no bank account ${printedIban(iban) ?? "(not an IBAN)"} (${accounts.length} accounts listed)`);
      throw new ApiFailure("upstream_down", "this bank account is not connected at the bank service");
    }
    return id;
  };

  const listMovements = ({ iban, since }: { iban: string; since: IsoDate }): Promise<BankMovement[]> =>
    guarded(async () => {
      const accountId = encodeURIComponent(await bankAccountId(iban));
      const printed = printedIban(iban) ?? iban;
      const movements: BankMovement[] = [];
      for (let page = 0; page <= LAST_PAGE; page += 1) {
        const path = `/v2/bankaccounts/${accountId}/transactions/pages/${page}?pageSize=${PAGE_SIZE}`;
        const transactions = await readJson("listMovements", path, MybanxTransactionPage);
        if (transactions === null || transactions.length === 0) break; // 204 or empty: past the last page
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
      last = { state: "live", note: `MyBanx read directly; last read ${movements.length} movements` };
      return movements.reverse(); // oldest first, as the fake answers
    });

  const balance = ({ iban }: { iban: string }): Promise<Money | null> =>
    guarded(async () => {
      const accountId = encodeURIComponent(await bankAccountId(iban));
      const parsed = await readJson("balance", `/v2/bankaccounts/${accountId}/balances`, MybanxBalance);
      last = { state: "live", note: "MyBanx read directly; last balance read" };
      if (parsed === null) return null; // 204: no balance received yet
      if (parsed.amount < 0) {
        log(`bank.balance: ${printedIban(iban) ?? iban} is overdrawn (${parsed.amount}); tramp shows no balance`);
        return null;
      }
      return { cents: centsOf(parsed.amount), currency: "EUR" };
    });

  const createPayment: BankPort["createPayment"] = async () => {
    log("bank.createPayment: refused locally: the direct MyBanx key is read only and tramp never moves money");
    return { kind: "refused", why: "the bank connection is read only: tramp never moves money; pay in your bank's app" };
  };

  const describe = (): ConnectorHealth => {
    const keys = readKeys();
    return keys.ok ? last : { state: "missing", note: keys.why };
  };

  return { describe, listMovements, balance, createPayment };
}
