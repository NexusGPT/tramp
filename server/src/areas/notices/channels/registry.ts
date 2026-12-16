import type pg from "pg";

type Db = Pick<pg.Pool | pg.PoolClient, "query">;
export type ChatChannelName = "slack" | "teams" | "google_chat";

/** What a chat adapter gets for one delivery: the fixed text and the one signed link (rule 7.9, 7.15). */
export interface ChatMessage {
  target: string;
  title: string;
  body: string;
  linkUrl: string;
  kind: string;
  noticeId: string;
}

/**
 * The seam of the Slack, Teams and Google Chat adapters (lanes slack-channel and teams-channel, rule 7.1): the
 * adapter says which chat user or conversation reaches a person, and sends one message. This area never talks to
 * a chat service itself. With no adapter registered, the channel has no target and its delivery is skipped.
 */
export interface ChatChannel {
  channel: ChatChannelName;
  /** Optional: by default the person's chat id of 0004 (store/chat.ts chatTargetOf). */
  targetOf?(db: Db, q: { organisationId: string; personId: string }): Promise<string | null>;
  send(message: ChatMessage): Promise<{ providerMessageId: string }>;
  /** The channels the app can post in (listChatChannels, NOTE-28, NOTE-33). */
  listChannels?(q: { connectionId: string; refresh: boolean }): Promise<Array<{ id: string; name: string; private: boolean; sharedWithOtherCompany: boolean }>>;
  /** The workspace's users with their email (Sync people, NOTE-27). */
  listUsers?(q: { connectionId: string }): Promise<Array<{ id: string; email: string | null; name: string }>>;
}

/**
 * The inbound side of a chat tool (POST /v1/inbound/slack, /v1/inbound/teams): its signing secret or token check,
 * and the person linked to a chat user (rule 7.10). Registered by the same adapter lane.
 */
export interface ChatInbound {
  channel: "slack" | "teams";
  /** Slack: the signing secret; Teams: null (it checks the bearer token with `tokenValid`). */
  signingSecret(): string | null;
  tokenValid?(authorization: string | undefined): Promise<boolean>;
  /** Optional: by default the active person whose chat id of 0004 is this user (store/chat.ts personOfChatUser). */
  personOf?(db: Db, q: { chatUserId: string }): Promise<{ organisationId: string; personId: string } | null>;
}

const chats = new Map<ChatChannelName, ChatChannel>();
const inbounds = new Map<"slack" | "teams", ChatInbound>();

export function registerChatChannel(c: ChatChannel): () => void {
  if (chats.has(c.channel)) throw new Error(`a chat channel '${c.channel}' is already registered`);
  chats.set(c.channel, c);
  return () => {
    if (chats.get(c.channel) === c) chats.delete(c.channel);
  };
}
export function chatChannel(name: ChatChannelName): ChatChannel | undefined {
  return chats.get(name);
}

export function registerChatInbound(i: ChatInbound): () => void {
  if (inbounds.has(i.channel)) throw new Error(`a chat inbound '${i.channel}' is already registered`);
  inbounds.set(i.channel, i);
  return () => {
    if (inbounds.get(i.channel) === i) inbounds.delete(i.channel);
  };
}
export function chatInbound(name: "slack" | "teams"): ChatInbound | undefined {
  return inbounds.get(name);
}
