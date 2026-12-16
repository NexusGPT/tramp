import { V2 } from "@tramp/contracts";
import { loadSession, withTransaction, type CoreDatabase } from "../../../core/index.js";
import { randomBody } from "../../../core/ids.js";
import { ApiFailure, type Ports, type ServerEnv } from "../../../ports/index.js";
import type { AreaPorts } from "../../../ports/v2/index.js";
import { attempt, byChannelOrder, targetsOf } from "../channels/deliver.js";
import { kindOf, type Channel } from "../domain/catalogue.js";
import { NOTICE_LINK_VALID_DAYS } from "../domain/constants.js";
import { channelsFor, groupsForRole } from "../domain/preferences.js";
import { subjectOwner } from "../store/subjects.js";
import { channelsOff } from "../store/organisation.js";
import { deliveriesOf, insertDeliveries } from "../store/deliveries.js";
import { insertNoticeOnce } from "../store/notices.js";
import { savedPreferences } from "../store/preferences.js";

export type SendInput = Parameters<AreaPorts["notices"]["send"]>[0];
export interface SendDeps {
  db: CoreDatabase;
  ports: Ports;
  env: ServerEnv;
  log?: (event: string, fields: Record<string, unknown>) => void;
  sentByArea?: string;
  /** A test notice (sendTestNotice) goes on the one channel the person asked to test, never on the others. */
  onlyChannel?: Channel;
}

const SUBJECT_PATH: Record<string, string> = {
  movement: "/movements/", document: "/documents/", bill: "/bills/", supplier: "/suppliers/", approval: "/approvals/",
  pay_back: "/pay-backs/", purchase_request: "/purchase-requests/", budget_line: "/budget-lines/", payment_order: "/payments/",
  comment: "/comments/", person: "/people/", outside_message: "/outside-messages/", spend_limit: "/limits/", expense: "/expenses/",
  trip: "/trips/", purchase_order: "/purchase-orders/", cash_account: "/cash/accounts/", contract: "/contracts/", export_run: "/exports/",
};
/** The item's path in the apps (5.1 link_path): the screen a tap on the notice opens. */
export const linkPathOf = (subjectType: string, subjectId: string | null): string =>
  subjectId !== null && SUBJECT_PATH[subjectType] ? `${SUBJECT_PATH[subjectType]}${subjectId}` : "/notices";

const newId = (prefix: string) => `${prefix}_${randomBody(20)}`;

/**
 * The one notice port (rule 7.1, NOTE-01): writes one `notice` per dedupe key, one `notice_delivery` per channel
 * of the catalogue (kept, skipped with its reason, or held for the digest), then calls each kept channel once.
 * A recipient who may not read the subject's entity gets nothing (rule 7.12): no notice, no delivery, a log line.
 */
export async function sendNotice(deps: SendDeps, input: SendInput): Promise<{ noticeId: string; created: boolean }> {
  const kind = kindOf(input.kind);
  // A subject type the contract's list lacks (an approval flow's supplier_change, a coding line) is kept in the facts
  // and the link path; the stored subject_type is then `none`.
  const storedType = V2.Notice.shape.subjectType.safeParse(input.subjectType).success ? input.subjectType : "none";
  const facts = storedType === input.subjectType ? input.facts : { ...input.facts, subjectType: input.subjectType };
  const { db, ports, env } = deps;
  const recipient = await loadSession(db, input.recipientPersonId);
  if (recipient === null || recipient.session.organisationId !== input.organisationId) {
    deps.log?.("notice.no_recipient", { kind: input.kind, personId: input.recipientPersonId });
    return { noticeId: "none", created: false };
  }
  // The subject's own entity wins over the caller's word (rule 7.12): a subject of another organisation, or of an
  // entity outside the recipient's scope, gives nothing, whatever entityId the caller sent.
  // A subject id its table does not hold, or a subject type with no table, is refused: never the caller's word instead.
  const owner = await subjectOwner(db.pool, { subjectType: input.subjectType, subjectId: input.subjectId });
  if (owner.kind === "refused") {
    deps.log?.("notice.subject_refused", { kind: input.kind, subjectType: input.subjectType, subjectId: input.subjectId, why: owner.why });
    return { noticeId: "none", created: false };
  }
  const entityId = owner.kind === "found" && owner.entityId !== null ? owner.entityId : input.entityId;
  const otherOrganisation = owner.kind === "found" && owner.organisationId !== input.organisationId;
  if (otherOrganisation || (entityId !== null && !recipient.session.entityIds.includes(entityId))) {
    deps.log?.("notice.out_of_scope", { kind: input.kind, personId: input.recipientPersonId, entityId });
    return { noticeId: "none", created: false };
  }
  // Groups by role (rule 7.3): a kind of a group the recipient's role does not receive gives nothing (a mandatory kind always goes).
  if (!kind.mandatory && !groupsForRole(recipient.session.access).includes(kind.group)) {
    deps.log?.("notice.group_not_for_role", { kind: input.kind, personId: input.recipientPersonId, group: kind.group });
    return { noticeId: "none", created: false };
  }
  const now = ports.clock.now();
  const written = await withTransaction(db, async (client) => {
    const { row, created } = await insertNoticeOnce(client, {
      id: newId("ntc"), organisationId: input.organisationId, entityId, recipientPersonId: input.recipientPersonId, kind: kind.kind,
      group: kind.group, subjectType: storedType, subjectId: input.subjectId, facts, linkPath: linkPathOf(input.subjectType, input.subjectId),
      linkExpiresAt: new Date(Date.parse(now) + NOTICE_LINK_VALID_DAYS * 86_400_000).toISOString(), mandatory: kind.mandatory,
      dedupeKey: input.dedupeKey, sentByArea: deps.sentByArea ?? "NOTE", createdAt: now,
    });
    if (!created) return { row, created };
    const [prefs, targets] = await Promise.all([
      savedPreferences(client, { organisationId: input.organisationId, personId: input.recipientPersonId }),
      targetsOf(client, { organisationId: input.organisationId, personId: input.recipientPersonId, subjectType: input.subjectType, subjectId: input.subjectId }),
    ]);
    const all = channelsFor({ kind, prefs, orgOff: await channelsOff(client, input.organisationId), targets });
    const verdicts = deps.onlyChannel === undefined ? all : all.filter((v) => v.channel === deps.onlyChannel);
    await insertDeliveries(client, verdicts.map((v) => ({ id: newId("ndl"), organisationId: input.organisationId, noticeId: row.id, channel: v.channel, target: v.target ?? "none", state: v.state, attempts: 0 })));
    return { row, created };
  });
  if (!written.created) return { noticeId: written.row.id, created: false };
  const deliveries = (await deliveriesOf(db.pool, { organisationId: input.organisationId, noticeId: written.row.id })).filter((d) => d.state === "queued").sort(byChannelOrder);
  for (const d of deliveries) await attempt(db.pool, { ports, env, ...(deps.log ? { log: deps.log } : {}) }, written.row, d);
  return { noticeId: written.row.id, created: true };
}
