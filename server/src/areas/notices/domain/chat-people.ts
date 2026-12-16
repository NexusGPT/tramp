/**
 * Sync people (NOTE-27, line 42): each chat user is linked to the active person whose tramp email, or whose own
 * "Slack email address", equals the chat user's email (case ignored). A chat user with no such person stays
 * unlinked and gets no message; two people matching one chat user link neither (a chat id belongs to one person).
 */
export interface ChatUser {
  id: string;
  email: string | null;
  name: string;
}
export interface PersonForLink {
  personId: string;
  email: string;
  slackEmail: string | null;
}

export function linkByEmail(users: readonly ChatUser[], people: readonly PersonForLink[]): { links: Array<{ personId: string; chatUserId: string }>; notFound: ChatUser[] } {
  const links: Array<{ personId: string; chatUserId: string }> = [];
  const notFound: ChatUser[] = [];
  const taken = new Set<string>();
  for (const u of users) {
    const mail = u.email?.toLowerCase() ?? null;
    const matches = mail === null ? [] : people.filter((p) => p.email.toLowerCase() === mail || p.slackEmail?.toLowerCase() === mail);
    const only = matches.length === 1 ? matches[0] : undefined;
    if (only === undefined || taken.has(only.personId)) {
      notFound.push(u);
      continue;
    }
    taken.add(only.personId);
    links.push({ personId: only.personId, chatUserId: u.id });
  }
  return { links, notFound };
}
