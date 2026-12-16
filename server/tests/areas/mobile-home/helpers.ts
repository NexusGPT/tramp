import { createHash } from "node:crypto";
import pg from "pg";
import type { Rig } from "../../high-risk/rig.js";

/** Shared by the served-service tests of mobile-home: a photo, its sha256, a send, and a body reader. */
export const photo = (text: string) => ({ fileName: "receipt.jpg", contentType: "image/jpeg" as const, contentBase64: Buffer.from(text).toString("base64") });
export const sha256Of = (text: string) => createHash("sha256").update(Buffer.from(text)).digest("hex");
export const body = (a: { body: unknown }) => a.body as Record<string, unknown> & { error?: { code?: string; message?: string } };
export function sendCapture(rig: Rig, token: string, clientCaptureId: string, text = `receipt ${clientCaptureId}`) {
  return rig.call("POST", "/v1/captures", { token, body: { file: photo(text), clientCaptureId, source: "home_camera", takenAt: "2026-11-17T08:55:00+01:00" } });
}
/** One cell of a one-row query. */
export const cell = (rig: Rig, sql: string) => String(rig.sql(sql)[0]?.[0] ?? "");
/** A pause inside a stand-in port, so two taps meet inside the request. */
export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Two requests made to meet without counting on timing: the test holds a table lock in its own transaction, sends
 * both requests, waits until BOTH stand blocked on a lock (pg_stat_activity), then lets go. Each request has then done
 * its reads before either writes, whatever the machine's speed. `meet` fails loudly if they never meet.
 */
export async function holdLock(rig: Rig, lockSql: string): Promise<{ meet(n: number): Promise<void>; release(): Promise<void> }> {
  if (rig.dbUrl === null) throw new Error("holdLock needs the rig's database");
  const client = new pg.Client({ connectionString: rig.dbUrl });
  await client.connect();
  await client.query("BEGIN");
  await client.query(lockSql);
  let open = true;
  const release = async () => {
    if (!open) return;
    open = false;
    try {
      await client.query("COMMIT");
    } finally {
      await client.end();
    }
  };
  const meet = async (n: number) => {
    for (let i = 0; i < 500; i += 1) {
      // inside a transaction pg_stat_activity is a snapshot taken once: clear it before each look
      await client.query("SELECT pg_stat_clear_snapshot()");
      const waiting = await client.query<{ n: string }>(`SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`);
      if (Number(waiting.rows[0]?.n ?? 0) >= n) return;
      await pause(20);
    }
    await client.query("SELECT pg_stat_clear_snapshot()");
    const seen = await client.query<{ s: string }>(`SELECT pid || ' ' || coalesce(state, '') || ' ' || coalesce(wait_event_type, '-') || '/' || coalesce(wait_event, '-') || ' blocked by ' || pg_blocking_pids(pid)::text || ' ' || left(query, 60) AS s FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND backend_type = 'client backend'`);
    throw new Error(`the ${n} requests never met at the lock (${lockSql}); the other sessions: ${seen.rows.map((r) => r.s).join(" | ")}`);
  };
  return { meet, release };
}

/** A stand-in port call the test holds open: `entered` resolves when the call starts, `open()` lets it finish. */
export function gate(): { entered: Promise<void>; enter(): void; wait: Promise<void>; open(): void } {
  let enter = () => undefined as void;
  let open = () => undefined as void;
  const entered = new Promise<void>((resolve) => (enter = resolve));
  const wait = new Promise<void>((resolve) => (open = resolve));
  return { entered, enter, wait, open };
}
