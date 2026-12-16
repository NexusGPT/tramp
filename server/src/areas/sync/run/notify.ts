import { appendEvent } from "../../../core/index.js";
import type { CoreDatabase } from "../../../core/index.js";
import { areaPort } from "../../../ports/v2/index.js";

/**
 * After an item's synced state is COMMITTED: the event log row `accounting.synced` (DEV-26: every notice comes from one
 * event log write) and the developer notice through AreaPorts.webhooks.emit (CORE-SEAMS-V2 "Developer notices are sent
 * through one port", registered by svc-developer). Ids only in the notice, never a name or an amount. A notice that
 * cannot go out (the port not registered on this copy) never undoes the sync: it is logged with its reason.
 */
export async function notifySynced(db: CoreDatabase, n: { organisationId: string; entityId: string; personId: string | null; syncItemId: string; subjectType: string; subjectId: string; connectionId: string; at: string }): Promise<void> {
  const eventLogId = await appendEvent(db, { organisationId: n.organisationId, personId: n.personId, action: "accounting.synced", recordId: n.syncItemId, at: n.at });
  try {
    await areaPort("webhooks").emit({
      organisationId: n.organisationId,
      entityId: n.entityId,
      type: "accounting.synced",
      object: { syncItemId: n.syncItemId, subjectType: n.subjectType, subjectId: n.subjectId, connectionId: n.connectionId },
      eventLogId,
    });
  } catch (error) {
    console.error(JSON.stringify({ level: "warn", event: "sync.notice_not_sent", syncItemId: n.syncItemId, error: error instanceof Error ? error.message : String(error) }));
  }
}
