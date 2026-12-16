import { V2, type PersonStatus } from "@tramp/contracts";
import type { Clock } from "../connectors.js";
import type { Session, UseCaseContext } from "../context.js";

/**
 * The registries where many area parts plug in at once (a list of providers, never one implementation).
 * docs/CORE-SEAMS-V2.md: todo rows (svc-mobile-home), token authenticators (svc-developer), the sign-in step
 * (svc-security-sign-in), read-only operations (svc-reports). Approval subjects and bill guards: approvals.ts.
 */
function keyed<T>(what: string) {
  const map = new Map<string, T>();
  return {
    add(key: string, value: T): () => void {
      if (map.has(key)) throw new Error(`${what} '${key}' is already registered`);
      map.set(key, value);
      return () => {
        if (map.get(key) === value) map.delete(key);
      };
    },
    get: (key: string): T | undefined => map.get(key),
    all: (): Array<[string, T]> => [...map.entries()],
  };
}

// ---------------------------------------------------------------- To do rows of every area (APP-03)
/** One To do row an area gives; mobile-app.md "For the To do list" names the fields beyond `kind`. */
export type TodoRow = { kind: string } & Record<string, unknown>;
export interface TodoProvider {
  rowsFor(input: { session: Session; kinds?: readonly string[]; /** the companies of the entity chip; absent = all */ entityIds?: readonly string[] }): Promise<TodoRow[]>;
}
const todo = keyed<TodoProvider>("a todo provider for area");
/** One provider per area; GET /v1/todo merges every provider's rows after version 1's four kinds. */
export const registerTodoProvider = (area: string, provider: TodoProvider): (() => void) => todo.add(area, provider);
export const todoProviders = (): Array<{ area: string; provider: TodoProvider }> => todo.all().map(([area, provider]) => ({ area, provider }));

// ---------------------------------------------------------------- bearer tokens that are not sessions (DEV-07, DEV-17)
/** A proven token: the session of the person it acts as, and the token's own check of each call (scope, read-only). */
export interface TokenCall {
  session: Session;
  status: PersonStatus;
  /** Who acts, for the event log's actor columns (developer_key: the app or token id, the token, the person acted for). */
  actor?: { type: "developer_key" | "ai" | "scim" | "hr"; id: string | null; tokenId: string | null; actsForId: string | null };
  /** Throws (403 not_allowed, 401 signed_out) when the token may not make this call; runs BEFORE the role check. */
  check(call: { operationId: string | null; scope: string | null; write: boolean }): void;
}
export interface TokenAuthenticator {
  name: string;
  /** True for the bearer values this authenticator owns (by prefix); the others stay the core's session tokens. */
  matches(token: string): boolean;
  /** Throws 401 signed_out for a token it cannot prove. `db` is the core's database ({ pool, orm }). */
  authenticate(input: { db: unknown; clock: Clock; token: string }): Promise<TokenCall>;
}
const authenticators = keyed<TokenAuthenticator>("a token authenticator");
export const registerTokenAuthenticator = (auth: TokenAuthenticator): (() => void) => authenticators.add(auth.name, auth);
export const tokenAuthenticatorFor = (token: string): TokenAuthenticator | undefined => authenticators.all().find(([, a]) => a.matches(token))?.[1];

// ---------------------------------------------------------------- the second sign-in step (SEC-16)
/** A second step may carry the iPhone approval the computer shows (its id, and the number to pick on the iPhone). */
export type SignInDecision = { kind: "open" } | { kind: "second_step"; pendingToken: string; methods: readonly string[]; approval?: { id: string; number: number } };
export interface SignInStep {
  /**
   * After the email code proved WHO signs in: open the session, or ask a second step (security-roles.md rule R11).
   * The request facts beside `ip` (the browser's User-Agent, and the country and network the proxy passes in
   * x-tramp-country / cf-ipcountry and x-tramp-network) feed the sign-in row, the new-device alert and the risk signals.
   */
  decide(input: {
    ctx: UseCaseContext;
    db: unknown;
    personId: string;
    method: "email_code";
    deviceToken: string | null;
    ip: string | null;
    userAgent?: string | null;
    country?: string | null;
    network?: string | null;
  }): Promise<SignInDecision>;
}
let step: SignInStep | undefined;
export function registerSignInStep(s: SignInStep): () => void {
  if (step !== undefined) throw new Error("a sign-in step is already registered");
  step = s;
  return () => {
    if (step === s) step = undefined;
  };
}
export const signInStep = (): SignInStep | undefined => step;

// ---------------------------------------------------------------- version 2 connection kinds (svc-ai-cost, svc-sync, svc-notices)
/** The body of POST /v1/connections for a version 2 kind: entityId absent at organisation level; the part checks the rest. */
export type V2ConnectionStart = { kind: string; provider: string; entityId?: string | undefined } & Record<string, unknown>;
export interface ConnectionKindHandler {
  /** Starts (or connects again) a link of this kind; answers the connection as the part shows it, and a consent page or null. */
  start(ctx: UseCaseContext, body: V2ConnectionStart): Promise<{ connection: { id: string } & Record<string, unknown>; authorise: { url: string } | null }>;
}
const connectionKinds = keyed<ConnectionKindHandler>("a connection kind");
/** One part per kind (ai_provider: svc-ai-cost's connectAiProvider). startConnection hands every version 2 kind here. */
export const registerConnectionKind = (kind: string, handler: ConnectionKindHandler): (() => void) => connectionKinds.add(kind, handler);
export const connectionKindOf = (kind: string): ConnectionKindHandler | undefined => connectionKinds.get(kind);

// ---------------------------------------------------------------- version 2 POSTs that only compute (svc-reports)
/**
 * The core's ONE list of non-GET requests that compute an answer and change nothing: they file no event-log row.
 * Every other non-GET request files its row, whatever its right says (a `read_*` right does not make a write a read:
 * removeShare, createCreditNote). exportReport is not here: data leaves, so it is logged. Adding an operation is a
 * change of this list (core-seams), never a registration.
 */
export const COMPUTE_ONLY_OPERATIONS: ReadonlySet<string> = new Set(["runReport", "drillReport", "previewExport", "evalExcelFormula", "suggestTableFilters", "checkWorkbook"]);

/**
 * Kept for the parts that call it: accepts a GET operation or one of COMPUTE_ONLY_OPERATIONS (both already file no row)
 * and THROWS for any other operation, so a write can never be marked read-only to skip its event row.
 */
export function registerReadOnlyOperation(operationId: string): () => void {
  const route = V2.V2_ROUTES.find((r) => r.operationId === operationId);
  if (route === undefined) throw new Error(`registerReadOnlyOperation: ${operationId} is not in the version 2 route table`);
  if (route.method !== "GET" && !COMPUTE_ONLY_OPERATIONS.has(operationId)) {
    throw new Error(`registerReadOnlyOperation: ${operationId} (${route.method}) is a write and files its event-log row; only the core's COMPUTE_ONLY_OPERATIONS skip it`);
  }
  return () => undefined;
}
/** True for the compute-only operations: the core files no event-log row for them. */
export function readOnlyOperation(route: { operationId: string; action?: string | null }): boolean {
  return COMPUTE_ONLY_OPERATIONS.has(route.operationId);
}
