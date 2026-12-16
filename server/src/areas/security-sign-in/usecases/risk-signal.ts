import type { CoreDatabase } from "../../../core/index.js";
import type { UseCaseContext } from "../../../ports/index.js";
import { RISK_REFUSED_TRIES } from "../constants.js";
import { signInDeps } from "../deps.js";
import type { Origin } from "../device.js";
import type { SignInPerson } from "../stores/person-store.js";
import { placesSeen, refusedSince } from "../stores/sign-in-store.js";
import type { SignInRecord } from "../stores/sign-in-store.js";

const DAY_MS = 86_400_000;

/** Where a sign-in comes from, as its sign_in row keeps it: the proxy's country and network first, else the IP database's. */
export async function placed(ctx: UseCaseContext, origin: Origin): Promise<Pick<SignInRecord, "ip" | "place" | "network" | "device" | "deviceHash">> {
  const where = await signInDeps().placeOf(ctx.ports, origin.ip);
  return { ip: origin.ip, place: origin.country ?? where.place, network: origin.network ?? where.network, device: origin.device, deviceHash: origin.deviceHash };
}

/**
 * Rule R11's three risk signals `[proposed]`: RISK_REFUSED_TRIES refused tries in the last day; a country, or a
 * network provider, that none of the person's sign-ins that opened came from. A person with no known country (or
 * network) yet has nothing to compare: that signal stays off. Returns the signals that fired.
 */
export async function riskSignalsOf(ctx: UseCaseContext, db: CoreDatabase, person: SignInPerson, origin: Origin, now: string): Promise<Array<"refused_tries" | "new_country" | "new_network">> {
  const where = await placed(ctx, origin);
  const seen = await placesSeen(db, person.id);
  const out: Array<"refused_tries" | "new_country" | "new_network"> = [];
  if ((await refusedSince(db, person.id, new Date(Date.parse(now) - DAY_MS).toISOString())) >= RISK_REFUSED_TRIES) out.push("refused_tries");
  if (where.place !== null && seen.places.length > 0 && !seen.places.includes(where.place)) out.push("new_country");
  if (where.network !== null && seen.networks.length > 0 && !seen.networks.includes(where.network)) out.push("new_network");
  return out;
}
