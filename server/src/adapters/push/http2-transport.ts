import { connect } from "node:http2";
import type { ClientHttp2Session } from "node:http2";
import type { ApnsTransport } from "./apns.js";

export const APNS_TIMEOUT_MS = 10_000;

/**
 * The real transport: Apple's service speaks HTTP/2 only. One session per origin, reopened when it closes.
 * TLS comes from the https origin; the tests drive it against a local cleartext HTTP/2 server.
 */
export function http2Transport(options: { timeoutMs?: number } = {}): ApnsTransport & { close(): void } {
  const timeoutMs = options.timeoutMs ?? APNS_TIMEOUT_MS;
  const sessions = new Map<string, ClientHttp2Session>();

  function sessionFor(origin: string): ClientHttp2Session {
    const open = sessions.get(origin);
    if (open !== undefined && !open.closed && !open.destroyed) return open;
    const session = connect(origin);
    session.on("error", () => sessions.delete(origin));
    session.on("close", () => sessions.delete(origin));
    session.on("goaway", () => sessions.delete(origin));
    sessions.set(origin, session);
    return session;
  }

  const send: ApnsTransport = (request) =>
    new Promise((resolve, reject) => {
      let session: ClientHttp2Session;
      try {
        session = sessionFor(request.origin);
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      const stream = session.request({ ":method": "POST", ":path": request.path, ...request.headers });
      const chunks: Buffer[] = [];
      let status = 0;
      const timer = setTimeout(() => {
        stream.close();
        reject(new Error(`no answer within ${timeoutMs} ms`));
      }, timeoutMs);
      stream.on("response", (headers) => {
        status = Number(headers[":status"] ?? 0);
      });
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.on("end", () => {
        clearTimeout(timer);
        resolve({ status, body: Buffer.concat(chunks).toString("utf8") });
      });
      stream.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      stream.end(request.body);
    });

  return Object.assign(send, {
    close(): void {
      for (const session of sessions.values()) session.close();
      sessions.clear();
    },
  });
}
