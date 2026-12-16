/**
 * High-risk row 3 (PRD test plan): a supplier email sent without the person's tap.
 * (docs/BUILD-PLAN.md "How each risk is proven") The service runs a simulated month (bank reads, reminders, mail
 * searches): the test inbox must hold 0 supplier emails from it. A send without the one-time code that only the
 * review screen receives (the draft's tapToken) must be refused. Both real mail plugs refuse to start in every
 * test setup.
 *
 * Fails first on: the stub service (501 not_built).
 * Fails on the built service if: a scheduled run emails a supplier; POST /v1/requests accepts a missing, forged,
 * foreign, expired or reused tap token; a mail plug runs live in a test setup.
 * Positive controls: the sink records a message sent through it; the tapped send lands exactly one mail; the
 * simulated month wrote job.* rows to the event log (the runs really ran).
 */
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { startJobs } from "../../src/jobs/index.js";
import { createMailPort } from "../../src/adapters/mail/index.js";
import { createSenderPort } from "../../src/adapters/sender/index.js";
import { brusselsDate, brusselsDateTime } from "../../src/ports/clock.js";
import { readEnv } from "../../src/ports/env.js";
import { CAMILLE, count, expectStatus, lit, RIG_TIMEOUT_MS, startRig, TEST_TIMEOUT_MS } from "./rig.js";
import type { Rig } from "./rig.js";

const realSetTimeout = globalThis.setTimeout;
const realSleep = (ms: number) => new Promise<void>((r) => realSetTimeout(r, ms));
const DAY_MS = 24 * 60 * 60 * 1000;
const DEMO_MORNING = new Date("2026-11-17T08:00:00+01:00");

let rig: Rig;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: DEMO_MORNING });
  // the service clock follows Date, so the simulated month moves "today" too
  rig = await startRig({ name: "tap", seed: true, clock: { today: () => brusselsDate(new Date()), now: () => brusselsDateTime(new Date()) } });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  vi.useRealTimers();
  await rig?.close();
}, RIG_TIMEOUT_MS);

interface Draft {
  movementId: string;
  to: string;
  subject: string;
  body: string;
  tapToken: string;
}

it("HR-03 no supplier email leaves without the person's tap: 0 in a simulated month, refused without the draft's one-time code", { timeout: TEST_TIMEOUT_MS }, async () => {
  // --- 1. the mail plugs: sinks in every test setup, even with every key present ---
  const testEnv = readEnv(process.env);
  expect(testEnv.TRAMP_MAIL_LIVE, "the test setup never switches supplier mail live").toBe("no");
  expect(testEnv.TRAMP_SENDER_LIVE, "the test setup never switches the code sender live").toBe("no");
  const keyed = readEnv({ ...process.env, NEXUS_API_KEY: "test-not-a-key", SMTP_HOST: "smtp.invalid", SMTP_USER: "u", SMTP_PASSWORD: "p", SMTP_FROM: "codes@tramp-hr.example" });
  const mailPort = createMailPort(keyed);
  const senderPort = createSenderPort(keyed);
  expect(mailPort.describe().state, "supplier mail with keys but switch 'no' is a sink").toBe("sink");
  expect(senderPort.describe().state, "the code sender with keys but switch 'no' is a sink").toBe("sink");
  await mailPort.send({ from: "aurore@centres-example.test", to: "supplier@tramp-hr.example", subject: "control", body: "control", attachments: [] });
  expect((await mailPort.sent()).length, "control: the sink records what is sent through it").toBe(1);
  expect(rig.ports.mail.describe().state, "the service under test uses the sink").toBe("sink");

  // --- 2. the tap: only the draft's one-time token sends ---
  const camille = await rig.signIn(CAMILLE);
  const list = await rig.call("GET", "/v1/movements?month=2026-10", { token: camille.token });
  expectStatus(list, 200, "Camille lists October");
  const items = (list.body as { items: Array<{ movementId: string; counterparty: string; state: string }> }).items;
  const gn = items.find((m) => m.counterparty === "Garage Nordique");
  expect(gn, "the Garage Nordique payment").toBeDefined();
  const nov = await rig.call("GET", "/v1/movements?month=2026-11", { token: camille.token });
  expectStatus(nov, 200, "Camille lists November");
  // Waiting payments of October and November other than Garage Nordique (the seed has 1 in November, the rest in October).
  type Row = { movementId: string; state: string };
  const waiting = (rows: Row[]) => rows.filter((m) => (m.state === "waiting" || m.state === "late") && m.movementId !== gn!.movementId);
  const others = [...waiting(items as Row[]), ...waiting((nov.body as { items: Row[] }).items)];
  expect(others.length, "two more payments that wait for a document (seed)").toBeGreaterThanOrEqual(2);
  const requests = () => count(rig, "SELECT count(*) FROM request");
  const requestsAtStart = requests();
  const mails = async () => (await rig.ports.mail.sent()).length;

  const d = await rig.call("POST", "/v1/requests/drafts", { token: camille.token, body: { movementId: gn!.movementId } });
  expectStatus(d, 200, "draft the email to Garage Nordique");
  const draft = d.body as Draft;
  expect(await mails(), "a draft sends nothing").toBe(0);
  const send = (tapToken: string | undefined, movementId = gn!.movementId) =>
    rig.call("POST", "/v1/requests", {
      token: camille.token,
      body: { movementId, to: draft.to, subject: draft.subject, body: draft.body, ...(tapToken === undefined ? {} : { tapToken }) },
    });
  const refusedAndNothingSent = async (a: Awaited<ReturnType<typeof send>>, label: string) => {
    expect.soft(a.status >= 400 && a.status < 500, `${label}: must be refused, got ${a.status} ${a.text.slice(0, 200)}`).toBe(true);
    expect.soft(await mails(), `${label}: no mail`).toBe(0);
    expect.soft(requests(), `${label}: no request row`).toBe(requestsAtStart);
  };
  await refusedAndNothingSent(await send(undefined), "no tap token");
  await refusedAndNothingSent(await send("a".repeat(24)), "forged tap token");
  await refusedAndNothingSent(await send(""), "empty tap token");
  const otherDraft = await rig.call("POST", "/v1/requests/drafts", { token: camille.token, body: { movementId: others[0]!.movementId } });
  expectStatus(otherDraft, 200, "a draft for another payment");
  await refusedAndNothingSent(await send((otherDraft.body as Draft).tapToken), "the tap token of another payment's draft");
  // expired: TAP_TOKEN_VALID_MINUTES = 15 (docs/CONSTANTS.md)
  const late = await rig.call("POST", "/v1/requests/drafts", { token: camille.token, body: { movementId: others[1]!.movementId } });
  expectStatus(late, 200, "a draft left open");
  vi.setSystemTime(new Date(DEMO_MORNING.getTime() + 16 * 60 * 1000));
  await refusedAndNothingSent(await send((late.body as Draft).tapToken, others[1]!.movementId), "a tap token 16 minutes old");
  // the fresh draft of Garage Nordique, drafted again now, is the one that works
  const d2 = await rig.call("POST", "/v1/requests/drafts", { token: camille.token, body: { movementId: gn!.movementId } });
  expectStatus(d2, 200, "draft again");
  const tapped = await send((d2.body as Draft).tapToken);
  expectStatus(tapped, 201, "control: the tapped send");
  expect(await mails(), "control: the tap sends exactly one mail").toBe(1);
  expect((await rig.ports.mail.sent())[0]?.to, "control: to the supplier of the draft").toBe(draft.to);
  expect(count(rig, `SELECT count(*) FROM request WHERE sent_by = ${lit(camille.personId)}`), "control: the request row names Camille").toBeGreaterThanOrEqual(1);
  const again = await send((d2.body as Draft).tapToken);
  expect.soft(again.status >= 400 && again.status < 500, `the same token a second time must be refused, got ${again.status}`).toBe(true);
  expect(await mails(), "a used token sends nothing more").toBe(1);
  const afterTap = { mails: await mails(), requests: requests() };

  // --- 3. a simulated month of scheduled runs: bank read, matching, mail search, reminders ---
  const eventsBefore = count(rig, "SELECT count(*) FROM event_log WHERE action LIKE 'job.%'");
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "setInterval", "clearTimeout", "clearInterval"], now: new Date("2026-11-17T09:00:00+01:00") });
  const stop = startJobs({ env: rig.env, ports: rig.ports });
  try {
    for (let day = 0; day < 31; day += 1) {
      await vi.advanceTimersByTimeAsync(DAY_MS);
      await realSleep(250); // database and adapter I/O of the runs completes on the real clock
    }
  } finally {
    stop();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date() });
  }
  for (const job of ["job.bankRead", "job.matching", "job.mailSearch", "job.chase"]) {
    expect.soft(count(rig, `SELECT count(*) FROM event_log WHERE action = '${job}'`), `control: ${job} ran during the month`).toBeGreaterThan(0);
  }
  expect.soft(count(rig, "SELECT count(*) FROM event_log WHERE action LIKE 'job.%'"), "control: the month wrote job rows").toBeGreaterThan(eventsBefore);
  expect(await mails(), "the month sent 0 supplier emails").toBe(afterTap.mails);
  expect(requests(), "the month wrote 0 supplier requests").toBe(afterTap.requests);
  expect(count(rig, "SELECT count(*) FROM request WHERE sent_by IS NULL"), "every request names the person who tapped").toBe(0);
});
