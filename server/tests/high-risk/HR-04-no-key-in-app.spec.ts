/**
 * High-risk row 4 (PRD test plan): a key visible in the phone app.
 * (docs/BUILD-PLAN.md "How each risk is proven") The finished app file is searched for every key pattern (our
 * platform, MyBanx, Apple, AI models, the mail-sending account): 0 hits. No answer from the service carries a
 * key field.
 *
 * The app file: TRAMP_APP_ARCHIVE (the release lane's .xcarchive, .ipa or .app), else ios/build/Tramp.xcarchive.
 * Fails first on: no app file built yet; the stub service (501 not_built) for the answers.
 * Fails on the built service / app if: the scanner finds a key pattern or a key value in the app file; any
 * answer of the service contains the value of a key setting; a response schema gains a key field.
 * Positive controls: the scanner itself goes red on a planted key of each family (scanner self-test below),
 * and the canary finder finds a canary planted in a string.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROUTES } from "@tramp/contracts";
import { afterAll, beforeAll, expect, it } from "vitest";
import { z } from "zod";
import { expectStatus, MARC, RIG_TIMEOUT_MS, SERVER_DIR, startRig, TEST_TIMEOUT_MS } from "./rig.js";
import type { Rig } from "./rig.js";

const REPO = join(SERVER_DIR, "..");
const SCANNER = join(REPO, "scripts", "scan-app-for-keys.sh");

/** Canary values for every key setting of server/src/ports/env.ts; none may come back in an answer. */
const CANARIES: Record<string, string> = {
  NEXUS_API_KEY: "nxs_canaryHR4nexus0000000000000",
  SMTP_PASSWORD: "canaryHR4smtpPassword000",
  READER_MODEL_KEY: "sk-ant-canaryHR4reader000000000000",
  APNS_KEY_ID: "CANARYHR4K",
  APNS_KEY_P8: "canaryHR4p8body0000000000000000",
  S3_ACCESS_KEY_ID: "AKIACANARYHR4000000",
  S3_SECRET_ACCESS_KEY: "canaryHR4s3secret00000000000",
};

function scan(target: string, env: NodeJS.ProcessEnv = {}) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !(k in CANARIES)));
  const r = spawnSync("bash", [SCANNER, target], { encoding: "utf8", env: { ...clean, ...env } });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

export function canariesIn(text: string): string[] {
  return Object.entries(CANARIES)
    .filter(([, v]) => text.includes(v))
    .map(([k]) => k);
}

let rig: Rig;
beforeAll(async () => {
  rig = await startRig({ name: "keys", seed: true, envExtra: CANARIES });
}, RIG_TIMEOUT_MS);
afterAll(async () => {
  await rig?.close();
}, RIG_TIMEOUT_MS);

it("HR-04 the finished app file holds no key, and no answer of the service carries a key", { timeout: TEST_TIMEOUT_MS }, async () => {
  // --- the app file ---
  const archive = process.env.TRAMP_APP_ARCHIVE ?? join(REPO, "ios", "build", "Tramp.xcarchive");
  expect(existsSync(archive), `the finished app file must exist to be scanned: ${archive} (set TRAMP_APP_ARCHIVE)`).toBe(true);
  const r = scan(archive);
  expect(r.out, "the scanner read at least one file").toMatch(/scanned [1-9]\d* files/);
  expect(r.code, `0 keys in the app file:\n${r.out}`).toBe(0);

  // --- the service's answers: no key value anywhere ---
  expect(canariesIn(`x ${CANARIES.SMTP_PASSWORD} y`), "control: the finder finds a planted canary").toEqual(["SMTP_PASSWORD"]);
  expect(rig.env.NEXUS_API_KEY, "control: the service under test holds the canary keys").toBe(CANARIES.NEXUS_API_KEY);
  const leaks: string[] = [];
  const look = (label: string, text: string) => {
    const found = canariesIn(text);
    if (found.length) leaks.push(`${label}: ${found.join(", ")}`);
  };
  const health = await rig.call("GET", "/health");
  expectStatus(health, 200, "health");
  look("GET /health", health.text);
  look("GET /openapi.json", (await rig.call("GET", "/openapi.json")).text);
  const codeAnswer = await rig.call("POST", "/v1/auth/code", { body: { email: MARC, purpose: "sign_in" } });
  look("POST /v1/auth/code", codeAnswer.text);
  const marc = await rig.signIn(MARC);
  look("sign-in answer", JSON.stringify(marc.me) + marc.token);

  const entityId = marc.me.entitiesInScope[0]?.id ?? "ent_zz00000000hr";
  const movementId = rig.sql("SELECT id FROM movement ORDER BY date DESC LIMIT 1")[0]?.[0] ?? "mv_zz00000000hr";
  const billId = rig.sql("SELECT id FROM bill ORDER BY due_on LIMIT 1")[0]?.[0] ?? "bill_zz00000000hr";
  // getDocumentCheck (contract 0.2.2) reads one document of the movement's entity: a pair found in the seed.
  const docPair = rig.sql("SELECT d.id, m.id FROM document d JOIN movement m ON m.entity_id = d.entity_id WHERE d.read IS NOT NULL ORDER BY d.id LIMIT 1")[0];
  const documentId = docPair?.[0] ?? "doc_zz00000000hr";
  const fill = (path: string) =>
    path.includes("{documentId}")
      ? path.replace("{movementId}", docPair?.[1] ?? movementId).replace("{documentId}", documentId)
      : path.replace("{entityId}", entityId).replace("{movementId}", movementId).replace("{billId}", billId).replace("{month}", "2026-11");
  const gets = ROUTES.filter((x) => x.method === "GET" && x.auth === "session");
  expect(gets.length, "control: the route table lists session reads").toBeGreaterThan(5);
  const statuses: string[] = [];
  for (const route of gets) {
    const a = await rig.call("GET", fill(route.path), { token: marc.token });
    statuses.push(`${route.operationId} ${a.status}`);
    look(`GET ${route.path}`, a.text);
  }
  expect(statuses.filter((s) => !s.endsWith(" 200")), "every read answered (else its answer was not inspected)").toEqual([]);
  expect(leaks, "answers that carry a key value").toEqual([]);
});

/** Every property name of a JSON schema, at any depth. */
function propertyNames(schema: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(schema)) for (const s of schema) propertyNames(s, out);
  else if (schema && typeof schema === "object") {
    const o = schema as Record<string, unknown>;
    if (o.properties && typeof o.properties === "object") for (const k of Object.keys(o.properties)) out.add(k);
    for (const v of Object.values(o)) propertyNames(v, out);
  }
  return out;
}
/** Names that are not keys: the person's own session token, the one-time tap code, file storage paths, the device's push address, the 10-minute handle that finishes a sign-in at the second step (security-roles.md:470, 478). */
const NOT_KEYS = new Set(["token", "tapToken", "tapTokenExpiresAt", "fileKey", "attachmentFileKey", "pushToken", "pendingToken"]);
const KEYISH = /key|secret|password|passwd|credential|token|p8/i;
export function keyFields(schema: unknown): string[] {
  return [...propertyNames(schema)].filter((n) => KEYISH.test(n) && !NOT_KEYS.has(n)).sort();
}

it("HR-12 no response schema of the contract has a key field", () => {
  const planted = z.toJSONSchema(z.object({ amount: z.number(), nested: z.object({ apiKey: z.string(), smtpPassword: z.string() }) }));
  expect(keyFields(planted), "control: the walker finds planted key fields").toEqual(["apiKey", "smtpPassword"]);
  const found: string[] = [];
  for (const route of ROUTES) {
    const names = keyFields(z.toJSONSchema(route.response, { unrepresentable: "any" }));
    for (const n of names) found.push(`${route.operationId}.${n}`);
  }
  expect(found, "key-like fields in a response").toEqual([]);
});

it("HR-11 the app scanner goes red on a planted key of each family and green on a clean app", () => {
  const dir = mkdtempSync(join(tmpdir(), "hr-scan-"));
  const app = (name: string, files: Record<string, string>) => {
    const p = join(dir, `${name}.app`);
    mkdirSync(p, { recursive: true });
    for (const [f, body] of Object.entries(files)) writeFileSync(join(p, f), body);
    return p;
  };
  const clean = app("clean", { Tramp: "\u0000\u0001Tramp binary BE34 0019 9471 8821 session token in Keychain\u0000", "Info.plist": "<plist>com.example.tramp</plist>" });
  const c = scan(clean);
  expect(c.code, `a clean app scans green:\n${c.out}`).toBe(0);
  expect(scan(join(dir, "missing.app")).code, "a missing app is not a pass").toBe(2);
  mkdirSync(join(dir, "empty.app"));
  expect(scan(join(dir, "empty.app")).code, "an empty app is not a pass").toBe(2);
  const families: Array<[string, string]> = [
    ["nexus platform key", "nxs_AbCdEfGh0123456789xyz"],
    ["private key (PEM, Apple .p8)", "-----BEGIN PRIVATE KEY-----\nMIGTAgEAMBMG\n-----END PRIVATE KEY-----"],
    ["anthropic key", "sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv"],
    ["openai key", "sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"],
    ["google key", `AIza${"B".repeat(35)}`],
    ["aws-style access key", "AKIAABCDEFGHIJKLMNOP"],
    ["mybanx secret", 'mybanxClientSecret="AbCdEf0123456789xyz"'],
    ["key setting with a value", "SMTP_PASSWORD=hunter2hunter2"],
  ];
  for (const [family, planted] of families) {
    const p = app(`dirty-${family.replace(/[^a-z]/g, "")}`, { Tramp: `\u0000binary\u0000${planted}\u0000` });
    const r = scan(p);
    expect.soft(r.code, `${family}: planted key must turn the scan red`).toBe(1);
    expect.soft(r.out, `${family}: the hit names its family`).toContain(`KEY FOUND: ${family}`);
    expect.soft(r.out, `${family}: the scanner never prints the key itself`).not.toContain(planted.split("\n")[0]!.slice(8));
  }
  // a key value from the release shell, searched literally, including a multi-line .p8 value
  const valued = app("valued", { Tramp: "\u0000binary\u0000plainvalue-4242-not-a-pattern\u0000" });
  expect.soft(scan(valued, { READER_MODEL_KEY: "plainvalue-4242-not-a-pattern" }).code, "a known key value is found").toBe(1);
  const p8 = app("p8", { Tramp: "\u0000MIGTAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBHkwdwIBAQQg\u0000" });
  expect.soft(scan(p8, { APNS_KEY_P8: "-----BEGIN PRIVATE KEY-----\n\nMIGTAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBHkwdwIBAQQg\n-----END PRIVATE KEY-----" }).code, "a multi-line .p8 value is found by its body line").toBe(1);
  expect.soft(scan(clean, { APNS_KEY_P8: "-----BEGIN PRIVATE KEY-----\n\nMIGTAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBHkwdwIBAQQg\n-----END PRIVATE KEY-----" }).code, "its empty line does not match every file").toBe(0);
  // an .ipa (zip) is opened
  const zipped = join(dir, "dirty.ipa");
  const z1 = spawnSync("zip", ["-qr", zipped, "dirty-nexusplatformkey.app"], { cwd: dir, encoding: "utf8" });
  expect(z1.status, `zip: ${z1.stderr}`).toBe(0);
  expect.soft(scan(zipped).code, "a key inside an .ipa is found").toBe(1);
});
