import net from "node:net";
import tls from "node:tls";

/** One sending account, as the live sender reads it from the server settings. */
export interface SmtpSettings {
  host: string;
  port: number;
  user: string;
  password: string;
  /** The name tramp gives itself in EHLO: the domain of the from address. */
  heloName: string;
  timeoutMs: number;
  /** Extra TLS options. Only tests pass one (their own certificate authority); settings never do. */
  tls?: tls.ConnectionOptions;
}

export interface SmtpEnvelope {
  from: string;
  to: string;
  /** The whole message, headers and body, lines ended by CRLF. */
  data: string;
}

/** A refusal or a failure of the SMTP server. The message carries the server's own reply, never the password. */
export class SmtpError extends Error {
  readonly step: string;
  constructor(step: string, detail: string) {
    super(`SMTP ${step}: ${detail}`);
    this.name = "SmtpError";
    this.step = step;
  }
}

/** A password is never sent in clear: plain text is allowed only to this machine (the test server). */
export function plaintextAllowed(host: string): boolean {
  return ["127.0.0.1", "::1", "localhost"].includes(host.toLowerCase());
}

/** Doubles a leading dot on each line, so a line holding one dot never ends the message early (RFC 5321 4.5.2). */
export function dotStuff(data: string): string {
  return data
    .replace(/\r?\n/g, "\r\n")
    .split("\r\n")
    .map((line) => (line.startsWith(".") ? `.${line}` : line))
    .join("\r\n");
}

interface Reply {
  code: number;
  lines: string[];
}

/** Reads whole SMTP replies (one or more lines, the last with a space after the code) from the current socket. */
class Conversation {
  private buffer = "";
  private lines: string[] = [];
  private readonly replies: Reply[] = [];
  private waiter: { resolve: (r: Reply) => void; reject: (e: Error) => void } | null = null;
  private failure: Error | null = null;
  socket: net.Socket;

  constructor(socket: net.Socket, private readonly timeoutMs: number) {
    this.socket = socket;
    this.attach(socket);
  }

  attach(socket: net.Socket): void {
    this.socket = socket;
    socket.on("data", (chunk: Buffer) => {
      this.buffer += chunk.toString("utf8");
      this.drain();
    });
    socket.on("error", (error: Error) => this.fail(new SmtpError("connection", error.message)));
    socket.on("close", () => this.fail(new SmtpError("connection", "closed by the server")));
    socket.setTimeout(this.timeoutMs, () => {
      this.fail(new SmtpError("connection", `no answer in ${this.timeoutMs} ms`));
      socket.destroy();
    });
  }

  /** Stops listening on the plain socket before it is wrapped in TLS. */
  detach(): void {
    for (const event of ["data", "error", "close", "timeout"]) this.socket.removeAllListeners(event);
    this.socket.setTimeout(0);
  }

  private drain(): void {
    let end = this.buffer.indexOf("\r\n");
    while (end >= 0) {
      const line = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 2);
      this.lines.push(line);
      if (/^\d{3}(?: |$)/.test(line)) {
        this.replies.push({ code: Number(line.slice(0, 3)), lines: this.lines });
        this.lines = [];
      }
      end = this.buffer.indexOf("\r\n");
    }
    this.settle();
  }

  private settle(): void {
    if (!this.waiter) return;
    const next = this.replies.shift();
    if (next) {
      this.waiter.resolve(next);
      this.waiter = null;
    } else if (this.failure) {
      this.waiter.reject(this.failure);
      this.waiter = null;
    }
  }

  private fail(error: Error): void {
    this.failure ??= error;
    this.settle();
  }

  reply(): Promise<Reply> {
    return new Promise((resolve, reject) => {
      this.waiter = { resolve, reject };
      this.settle();
    });
  }

  /** Sends one command (or none, for the greeting) and demands one of the expected reply codes. */
  async expect(step: string, command: string | null, codes: number[]): Promise<Reply> {
    if (command !== null) this.socket.write(`${command}\r\n`);
    const reply = await this.reply();
    if (!codes.includes(reply.code)) throw new SmtpError(step, reply.lines.join(" | "));
    return reply;
  }
}

function connect(settings: SmtpSettings, implicitTls: boolean): net.Socket {
  const servername = net.isIP(settings.host) === 0 ? settings.host : undefined;
  return implicitTls
    ? tls.connect({ ...settings.tls, host: settings.host, port: settings.port, servername })
    : net.connect({ host: settings.host, port: settings.port });
}

function upgrade(plain: net.Socket, settings: SmtpSettings): Promise<tls.TLSSocket> {
  const servername = net.isIP(settings.host) === 0 ? settings.host : undefined;
  return new Promise((resolve, reject) => {
    const secure = tls.connect({ ...settings.tls, socket: plain, servername }, () => resolve(secure));
    secure.once("error", (error: Error) => reject(new SmtpError("STARTTLS", error.message)));
  });
}

function offers(ehlo: Reply, word: string): boolean {
  return ehlo.lines.some((line) => line.slice(4).toUpperCase().split(/[\s=]+/).includes(word));
}

function authMechanisms(ehlo: Reply): string[] {
  const line = ehlo.lines.map((l) => l.slice(4).toUpperCase()).find((l) => /^AUTH[\s=]/.test(l));
  return line ? line.slice(5).split(/\s+/) : [];
}

const b64 = (text: string): string => Buffer.from(text, "utf8").toString("base64");

/**
 * Sends ONE message through the account: implicit TLS on port 465, otherwise STARTTLS, which is demanded
 * unless the host is this machine. Throws SmtpError with the server's reply on any refusal.
 */
export async function smtpSend(settings: SmtpSettings, envelope: SmtpEnvelope): Promise<void> {
  const implicitTls = settings.port === 465;
  const talk = new Conversation(connect(settings, implicitTls), settings.timeoutMs);
  try {
    await talk.expect("greeting", null, [220]);
    let ehlo = await talk.expect("EHLO", `EHLO ${settings.heloName}`, [250]);
    if (!implicitTls) {
      if (offers(ehlo, "STARTTLS")) {
        await talk.expect("STARTTLS", "STARTTLS", [220]);
        talk.detach();
        talk.attach(await upgrade(talk.socket, settings));
        ehlo = await talk.expect("EHLO", `EHLO ${settings.heloName}`, [250]);
      } else if (!plaintextAllowed(settings.host)) {
        throw new SmtpError("STARTTLS", "the server offers no STARTTLS; tramp never sends a password in clear");
      }
    }
    const mechanisms = authMechanisms(ehlo);
    if (mechanisms.includes("PLAIN")) {
      await talk.expect("AUTH", `AUTH PLAIN ${b64(`\u0000${settings.user}\u0000${settings.password}`)}`, [235]);
    } else if (mechanisms.includes("LOGIN")) {
      await talk.expect("AUTH", "AUTH LOGIN", [334]);
      await talk.expect("AUTH", b64(settings.user), [334]);
      await talk.expect("AUTH", b64(settings.password), [235]);
    } else {
      throw new SmtpError("AUTH", `the server offers neither PLAIN nor LOGIN (offers: ${mechanisms.join(" ") || "none"})`);
    }
    await talk.expect("MAIL FROM", `MAIL FROM:<${envelope.from}>`, [250]);
    await talk.expect("RCPT TO", `RCPT TO:<${envelope.to}>`, [250, 251]);
    await talk.expect("DATA", "DATA", [354]);
    await talk.expect("DATA", `${dotStuff(envelope.data)}\r\n.`, [250]);
    await talk.expect("QUIT", "QUIT", [221]).catch(() => undefined);
  } finally {
    talk.detach();
    talk.socket.destroy();
  }
}
