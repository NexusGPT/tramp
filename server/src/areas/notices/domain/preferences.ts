import type { Access } from "@tramp/contracts";
import { CHANNEL_ORDER, CHANNELS, GROUPS, type Channel, type Group, type NoticeKind } from "./catalogue.js";

export type Rhythm = "immediate" | "daily" | "weekly";
export interface PreferenceRow {
  group: Group;
  channel: Channel;
  on: boolean;
  rhythm: Rhythm;
}

/**
 * Groups by role (rule 7.3): personal and security for everyone; approvals and bills for anyone who may approve
 * (a member approves bills of their entities in version 1); company activity for finance leads and accountants;
 * bank and cash for finance leads. Version 1 has no admin role: the finance lead holds the admin's groups.
 */
export function groupsForRole(access: Pick<Access, "role">): Group[] {
  if (access.role === "finance_lead") return [...GROUPS];
  if (access.role === "accountant") return ["personal", "company", "security"];
  return ["personal", "approvals_bills", "security"];
}

/** Defaults (rule 7.6): push on for every group; email on for approvals, security and digests; chat on once linked. */
export function defaultOn(group: Group, channel: Channel): boolean {
  if (channel === "push") return true;
  if (channel === "email") return group === "approvals_bills" || group === "security";
  return true;
}

/** The person's choices merged over the defaults, one row per group the role sees and channel (screen 4.2). */
export function effectivePreferences(access: Pick<Access, "role">, saved: readonly PreferenceRow[]): PreferenceRow[] {
  const out: PreferenceRow[] = [];
  for (const group of groupsForRole(access)) {
    for (const channel of CHANNELS) {
      const own = saved.find((s) => s.group === group && s.channel === channel);
      out.push(own ?? { group, channel, on: defaultOn(group, channel), rhythm: "immediate" });
    }
  }
  return out;
}

export type Verdict = { channel: Channel; state: "queued" | "held_for_digest" | "skipped_person_off" | "skipped_org_off" | "skipped_no_target"; target: string | null };

/**
 * The channels one notice uses for one person (rules 7.4 to 7.7, NOTE-03, NOTE-04, NOTE-42):
 * - a channel the organisation turned off is skipped, except email for a mandatory kind;
 * - a channel the person turned off is skipped; a mandatory kind ignores the person's choice;
 * - a channel with no target (no phone, no chat link) is skipped;
 * - when none of the kept channels can reach the person, the notice goes by email (the fallback);
 * - a group on a daily or weekly rhythm holds the delivery for the digest (rule 7.17).
 */
export function channelsFor(input: {
  kind: NoticeKind;
  prefs: readonly PreferenceRow[];
  orgOff: readonly Channel[];
  targets: Partial<Record<Channel, string | null>>;
}): Verdict[] {
  const { kind, prefs, orgOff, targets } = input;
  const out: Verdict[] = [];
  for (const channel of CHANNEL_ORDER) {
    if (!kind.defaults.includes(channel)) continue;
    const target = targets[channel] ?? null;
    const pref = prefs.find((p) => p.group === kind.group && p.channel === channel);
    const personOn = kind.mandatory || (pref ? pref.on : defaultOn(kind.group, channel));
    if (orgOff.includes(channel) && !(kind.mandatory && channel === "email")) out.push({ channel, state: "skipped_org_off", target });
    else if (!personOn) out.push({ channel, state: "skipped_person_off", target });
    else if (target === null) out.push({ channel, state: "skipped_no_target", target });
    else out.push({ channel, state: pref && pref.rhythm !== "immediate" && !kind.mandatory ? "held_for_digest" : "queued", target });
  }
  const reaches = out.some((v) => v.state === "queued" || v.state === "held_for_digest");
  const email = targets.email ?? null;
  if (!reaches && email !== null && !orgOff.includes("email")) {
    const i = out.findIndex((v) => v.channel === "email");
    const fallback: Verdict = { channel: "email", state: "queued", target: email };
    if (i >= 0) out[i] = fallback;
    else out.push(fallback);
  }
  if (kind.mandatory && email !== null && !out.some((v) => v.channel === "email" && v.state === "queued")) {
    const i = out.findIndex((v) => v.channel === "email");
    if (i >= 0) out[i] = { channel: "email", state: "queued", target: email };
  }
  return out;
}

/** A change a person may save (rule 7.4, 7.5): never a mandatory group, never a channel the organisation has off. */
export function refusalOf(change: { group: Group; channel: Channel; on?: boolean }, orgOff: readonly Channel[], access: Pick<Access, "role">): string | null {
  if (change.group === "security" && change.on === false) return "a security notice cannot be turned off";
  if (!groupsForRole(access).includes(change.group)) return `the group '${change.group}' is not one your role receives`;
  if (orgOff.includes(change.channel) && change.on === true) return `the organisation has ${change.channel} off`;
  return null;
}
