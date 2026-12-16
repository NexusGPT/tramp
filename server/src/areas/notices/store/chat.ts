import type pg from "pg";
import type { ChatChannelName } from "../channels/registry.js";

type Db = Pick<pg.Pool | pg.PoolClient, "query">;

/** The person column that holds each chat tool's id for that person (notifications.md 5.7, 0004). */
const TARGET_COLUMN: Record<ChatChannelName, string> = { slack: "slack_user_id", teams: "teams_conversation_id", google_chat: "google_chat_user_id" };
const USER_COLUMN: Record<ChatChannelName, string> = { slack: "slack_user_id", teams: "teams_user_id", google_chat: "google_chat_user_id" };

/** Where a chat tool reaches a person: their linked chat id, else null (no link, no message: NOTE-27). */
export async function chatTargetOf(db: Db, q: { channel: ChatChannelName; organisationId: string; personId: string }): Promise<string | null> {
  const r = await db.query<{ target: string | null }>(
    `SELECT ${TARGET_COLUMN[q.channel]} AS target FROM person WHERE organisation_id = $1 AND id = $2 AND status = 'active'`,
    [q.organisationId, q.personId],
  );
  return r.rows[0]?.target ?? null;
}

/** The active person linked to a chat user of a workspace's organisation (rule 7.10), else null. */
export async function personOfChatUser(db: Db, q: { channel: ChatChannelName; chatUserId: string; organisationId?: string | null }): Promise<{ organisationId: string; personId: string } | null> {
  const r = await db.query<{ organisationId: string; personId: string }>(
    `SELECT organisation_id AS "organisationId", id AS "personId" FROM person
     WHERE ${USER_COLUMN[q.channel]} = $1 AND status = 'active' AND ($2::text IS NULL OR organisation_id = $2) ORDER BY id`,
    [q.chatUserId, q.organisationId ?? null],
  );
  // A chat id belongs to one person of an organisation (unique key, 0004); across organisations only the workspace's counts.
  return r.rows.length === 1 ? (r.rows[0] ?? null) : null;
}

/** The organisation's connection of a chat tool (one per organisation, 5.5), with the fields the screens show. */
export interface ChatConnection {
  id: string;
  kind: ChatChannelName;
  state: string;
  workspaceId: string | null;
  workspaceName: string | null;
  teamsAppInstalled: boolean | null;
}
export async function chatConnectionsOf(db: Db, organisationId: string): Promise<ChatConnection[]> {
  const r = await db.query<ChatConnection>(
    `SELECT id, kind, state, workspace_id AS "workspaceId", workspace_name AS "workspaceName", teams_app_installed AS "teamsAppInstalled"
     FROM connection WHERE organisation_id = $1 AND kind IN ('slack', 'teams', 'google_chat') AND disconnected_at IS NULL ORDER BY kind, id`,
    [organisationId],
  );
  return r.rows;
}
export async function chatConnection(db: Db, q: { organisationId: string; id: string }): Promise<ChatConnection | null> {
  return (await chatConnectionsOf(db, q.organisationId)).find((c) => c.id === q.id) ?? null;
}

/** Writes the link of each person to a chat user (Sync people, NOTE-27); answers how many were linked. */
export async function linkChatUsers(db: Db, q: { channel: ChatChannelName; organisationId: string; links: ReadonlyArray<{ personId: string; chatUserId: string }> }): Promise<number> {
  let n = 0;
  for (const l of q.links) {
    const r = await db.query(`UPDATE person SET ${USER_COLUMN[q.channel]} = $3 WHERE organisation_id = $1 AND id = $2`, [q.organisationId, l.personId, l.chatUserId]);
    n += r.rowCount ?? 0;
  }
  return n;
}
