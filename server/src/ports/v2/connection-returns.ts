import type { UseCaseContext } from "../context.js";

/**
 * The return of a provider's consent screen (security-roles.md:552, GET /v1/connections/return/{provider}: "finishes
 * the link"). The part that starts a provider's consent registers how its return finishes the link (svc-sync:
 * quickbooks_online); the route hands it the four query fields as given, null when absent, and answers what the
 * handler answers. A provider with no handler answers 404 not_found, like an unknown or used state. The handler
 * checks the signed `state` itself (it made it). Kept beside registries.ts, which is over its line limit.
 */
export interface ConnectionReturn {
  provider: string;
  code: string | null;
  state: string | null;
  /** QuickBooks Online's company id on its return; null for other providers. */
  realmId: string | null;
}
export type ConnectionReturnHandler = (input: ConnectionReturn & { ctx: UseCaseContext }) => Promise<unknown>;

const handlers = new Map<string, ConnectionReturnHandler>();

/** One handler per provider; a second registration of a provider throws. Returns its unregister. */
export function registerConnectionReturn(provider: string, handler: ConnectionReturnHandler): () => void {
  if (handlers.has(provider)) throw new Error(`a connection return for '${provider}' is already registered`);
  handlers.set(provider, handler);
  return () => {
    if (handlers.get(provider) === handler) handlers.delete(provider);
  };
}

/** The handler of a provider, or undefined (the route then answers not_found). */
export const connectionReturnOf = (provider: string): ConnectionReturnHandler | undefined => handlers.get(provider);
