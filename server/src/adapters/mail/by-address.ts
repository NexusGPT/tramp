import type { AddressedMail, FoundMail, IntakeRoute, ListByAddressInput, MailPort } from "../../ports/index.js";
import { ApiFailure } from "../../ports/index.js";

/** Every field of extension.md section 6 present: [] or null where the mail has none. */
export function addressed(m: FoundMail): AddressedMail {
  return { ...m, to: m.to ?? [], cc: m.cc ?? [], labels: m.labels ?? [], inReplyTo: m.inReplyTo ?? null, authenticationResults: m.authenticationResults ?? null };
}

/** The address part of `Name <a@b.c>` or `a@b.c`, lower case. */
export function bare(value: string): string {
  return (/<([^<>]+)>/.exec(value)?.[1] ?? value).trim().toLowerCase();
}

/** The mailbox an address reaches: `aurore+factures@x-mail.test` lands in `aurore@x-mail.test`; any other address in itself. */
export function mailboxOf(address: string): string {
  const a = bare(address);
  const at = a.lastIndexOf("@");
  const plus = a.indexOf("+");
  return plus > 0 && plus < at ? `${a.slice(0, plus)}${a.slice(at)}` : a;
}

export const ADDRESS_ROUTES: readonly IntakeRoute[] = ["alias", "plus_address", "shared_mailbox"];

/** Whether one mail reached one intake address by its route (the five ways of extension.md section 7). */
export function reachesByRoute(m: AddressedMail, input: Pick<ListByAddressInput, "route" | "value">): boolean {
  const value = input.value.trim().toLowerCase();
  if (value.length === 0) return false;
  if (ADDRESS_ROUTES.includes(input.route)) return [...m.to, ...m.cc].map(bare).includes(value);
  if (input.route === "label") return m.labels.some((l) => l.trim().toLowerCase() === value);
  return m.subject.toLowerCase().includes(value);
}

/**
 * The value put inside a mailbox search query: an address for the address routes, else a label or a word with no
 * quote, brace, colon or line break (a stored value never widens or breaks the query).
 */
export function queryValue(input: Pick<ListByAddressInput, "route" | "value">): string {
  const value = input.value.trim();
  const ok = ADDRESS_ROUTES.includes(input.route) ? /^[^\s@"{}():]+@[^\s@"{}():]+\.[a-z0-9-]+$/i.test(value) : /^[^"{}:\r\n]{1,100}$/.test(value);
  if (!ok) throw new ApiFailure("invalid", "the intake address value cannot be searched", { fields: [{ path: "value", problem: "an address, or a label or word with no quote, brace or colon" }] });
  return value;
}

/** What the intake area's job reads (areas/intake/mail-source.ts IntakeMailSource), built on the mail port. */
export interface IntakeSourceOfPort {
  describe(): { state: "missing" | "sink" | "live"; note: string };
  execute(input: { mailbox: string; route: IntakeRoute; routeValue: string | null; address: string; since: string }): Promise<AddressedMail[]>;
}

/** The intake job's mail source on `mail.listByAddress` (CS-2): an address route searches the address, the others their value. */
export function adaptIntakeSource(mail: MailPort): IntakeSourceOfPort {
  return {
    describe: () => {
      const d = mail.describe();
      return { state: d.state === "live" ? "live" : d.state === "sink" ? "sink" : "missing", note: `the mail port's listByAddress: ${d.note}` };
    },
    execute: async ({ mailbox, route, routeValue, address, since }) =>
      mail.listByAddress({ mailbox, route, value: ADDRESS_ROUTES.includes(route) ? address : (routeValue ?? ""), since }),
  };
}

let builtMail: MailPort | null = null;
/**
 * The intake source the service wires once (ports/build.ts): it reads the mail port of the LAST ports built, so a
 * test rig that builds its own ports reads its own sink. A source a test or demo sets itself replaces it.
 */
export const BUILT_PORT_SOURCE: IntakeSourceOfPort = {
  describe: () => (builtMail === null ? { state: "missing", note: "no mail port is built yet" } : adaptIntakeSource(builtMail).describe()),
  execute: async (input) => {
    if (builtMail === null) throw new ApiFailure("upstream_down", "no mail port is built yet");
    return adaptIntakeSource(builtMail).execute(input);
  },
};
export function useBuiltMailPort(mail: MailPort): void {
  builtMail = mail;
}
