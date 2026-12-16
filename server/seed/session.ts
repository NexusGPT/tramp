/**
 * `npm run --silent session -- camille|marc` (docs/CONTRACT.md JR4, TRAMP_SESSION_CMD): prints ONE session token
 * on stdout and nothing else, for a person of the demo seed. The journeys open the app signed in with it.
 *
 * The token is a row of the sign-in library's own tables (Better Auth 1.7.30 `user` + `session`, created by
 * migrations/0001_stores.sql): the person's sign-in user, found or created by email (a person links to a sign-in
 * user by email, docs/lanes/migrations.result.md), and a new session of 30 days (docs/CONSTANTS.md C16). It is
 * what a code sign-in writes, without the code: the sender sink of a running service is not reachable from here.
 * Runs only on a database of this machine (seed/db.ts). Errors go to stderr, with exit 1.
 */
import { randomBytes } from "node:crypto";
import { openSeedDatabase, seedEnv } from "./db.js";

/** Who may be asked for, by first name: the people of the demo seed who sign in. */
const PEOPLE: Record<string, string> = {
  camille: "per_camille1",
  marc: "per_marc0001",
  sofia: "per_sofia001",
  yann: "per_yann0001",
  accountant: "per_account1",
  lotte: "per_teamlead1",
  jonas: "per_teammem1",
  ines: "per_solo0001",
};

/** docs/CONSTANTS.md C16 SESSION_DAYS. */
const SESSION_DAYS = 30;
const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** 32 characters of [a-zA-Z0-9], the shape of the sign-in library's own ids and tokens. */
function randomId(): string {
  return [...randomBytes(32)].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}

async function main(): Promise<void> {
  const who = (process.argv[2] ?? "").toLowerCase();
  const personId = PEOPLE[who];
  if (!personId) throw new Error(`usage: npm run --silent session -- <${Object.keys(PEOPLE).join("|")}>`);
  const client = await openSeedDatabase(seedEnv());
  try {
    const person = (await client.query<{ name: string; email: string; status: string }>(`SELECT name, email, status FROM person WHERE id = $1`, [personId])).rows[0];
    if (!person) throw new Error(`no ${personId} in the database: run \`npm run seed\` first`);
    if (person.status === "removed") throw new Error(`${personId} is removed: no session`);
    await client.query("BEGIN");
    const user = await client.query<{ id: string }>(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, $2, lower($3), true, now(), now())
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, "updatedAt" = now() RETURNING id`,
      [randomId(), person.name, person.email],
    );
    const token = randomId();
    await client.query(
      `INSERT INTO "session" (id, "expiresAt", token, "createdAt", "updatedAt", "ipAddress", "userAgent", "userId")
       VALUES ($1, now() + make_interval(days => $2), $3, now(), now(), NULL, 'tramp seed session', $4)`,
      [randomId(), SESSION_DAYS, token, user.rows[0]!.id],
    );
    await client.query("COMMIT");
    process.stdout.write(`${token}\n`);
  } catch (err) {
    await client.query("ROLLBACK").catch((e: unknown) => console.error(`rollback failed: ${e instanceof Error ? e.message : String(e)}`));
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error(`session failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
