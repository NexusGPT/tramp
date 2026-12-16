#!/usr/bin/env node
// Lane ios-release. Proves ios/scripts/asc-build-status.mjs against a local fake of App Store Connect.
// No network, no Apple account: a throwaway P-256 key is made in a temp folder and deleted at the end.
// The fake checks each request's token the way Apple does (ES256 signature, kid, iss, aud, exp) and
// answers 401 on a bad one, so the token code is exercised too.
//
//   node ios/scripts/selftest-asc-build-status.mjs      exit 0 = every case behaved, 1 = a case failed
import { generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { spawn } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOL = join(HERE, "asc-build-status.mjs");
const dir = mkdtempSync(join(tmpdir(), "asc-selftest-"));
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const keyPath = join(dir, "AuthKey_TEST.p8");
writeFileSync(keyPath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
const { privateKey: wrongKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const wrongKeyPath = join(dir, "AuthKey_WRONG.p8");
writeFileSync(wrongKeyPath, wrongKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });

const KID = "TESTKID123", ISS = "00000000-test-issuer", APP = "6400000001", BUNDLE = "org.tramp.Tramp";
let scenario = null; // { states: [...], calls: 0 }
let lastAuthCheck = "";

function tokenOk(header) {
  const m = /^Bearer (.+)$/.exec(header || "");
  if (!m) return "no bearer";
  const [h, p, s] = m[1].split(".");
  if (!s) return "not a JWT";
  const hdr = JSON.parse(Buffer.from(h, "base64url"));
  const pay = JSON.parse(Buffer.from(p, "base64url"));
  if (hdr.alg !== "ES256" || hdr.kid !== KID || hdr.typ !== "JWT") return "bad header";
  if (pay.iss !== ISS || pay.aud !== "appstoreconnect-v1") return "bad claims";
  const now = Math.floor(Date.now() / 1000);
  if (!(pay.exp > now && pay.exp - pay.iat <= 1200)) return "bad lifetime";
  const ok = verify("sha256", Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"));
  return ok ? "" : "bad signature";
}

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  lastAuthCheck = tokenOk(req.headers.authorization);
  const send = (code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  if (lastAuthCheck) return send(401, { errors: [{ status: "401", code: "NOT_AUTHORIZED", title: "Authentication credentials are missing or invalid.", detail: lastAuthCheck }] });
  if (url.pathname === "/v1/apps") {
    const rows = url.searchParams.get("filter[bundleId]") === BUNDLE ? [{ id: APP, type: "apps", attributes: { bundleId: BUNDLE } }] : [];
    return send(200, { data: rows });
  }
  if (url.pathname === "/v1/builds") {
    if (url.searchParams.get("filter[app]") !== APP) return send(200, { data: [] });
    const i = Math.min(scenario.calls++, scenario.states.length - 1);
    const st = scenario.states[i];
    const want = url.searchParams.get("filter[version]");
    const pre = url.searchParams.get("filter[preReleaseVersion.version]");
    if (st === null || want !== scenario.build || pre !== scenario.version) return send(200, { data: [] });
    return send(200, { data: [{ id: "build-uuid-1", type: "builds", attributes: { version: scenario.build, processingState: st, uploadedDate: "2026-12-15T10:00:00Z" } }] });
  }
  send(404, { errors: [{ status: "404", code: "NOT_FOUND", title: "not found", detail: url.pathname }] });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

function run(extraArgs, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [TOOL, "--bundle-id", BUNDLE, "--version", "0.1.0", "--build", "202612151000", "--interval-s", "0.05", ...extraArgs], {
      env: { ...process.env, ASC_BASE_URL: BASE, ASC_KEY_ID: KID, ASC_ISSUER_ID: ISS, ASC_KEY_PATH: keyPath, ASC_APP_ID: "", ...env },
    });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => resolve({ code, out: out.trim(), err: err.trim() }));
  });
}

const cases = [
  { name: "positive control: not visible, then PROCESSING, then VALID -> exit 0 with the build row",
    states: [null, null, "PROCESSING", "PROCESSING", "VALID"], args: ["--timeout-s", "10"], env: {},
    expect: (r) => r.code === 0 && JSON.parse(r.out).state === "VALID" && JSON.parse(r.out).build === "202612151000" && JSON.parse(r.out).appId === APP },
  { name: "Apple marks it INVALID -> exit 2",
    states: ["PROCESSING", "INVALID"], args: ["--timeout-s", "10"], env: {},
    expect: (r) => r.code === 2 && JSON.parse(r.out).state === "INVALID" },
  { name: "another build number is VALID, ours never appears -> exit 124 at the time limit",
    states: [null], args: ["--timeout-s", "0.3"], env: {}, build: "202612150900",
    expect: (r) => r.code === 124 && /time limit/.test(r.err) },
  { name: "token signed with the wrong key -> exit 1 and Apple's error detail printed",
    states: ["VALID"], args: ["--timeout-s", "5"], env: { ASC_KEY_PATH: wrongKeyPath },
    expect: (r) => r.code === 1 && /401/.test(r.err) && /bad signature/.test(r.err) },
  { name: "--once while still PROCESSING -> exit 4",
    states: ["PROCESSING"], args: ["--once"], env: {},
    expect: (r) => r.code === 4 },
  { name: "unknown bundle id -> exit 1, no build polled",
    states: ["VALID"], args: ["--timeout-s", "5"], env: {}, swapBundle: true,
    expect: (r) => r.code === 1 && /expected one app/.test(r.err) },
];

let failed = 0;
for (const c of cases) {
  scenario = { states: c.states, calls: 0, build: c.build || "202612151000", version: "0.1.0" };
  let args = c.args;
  if (c.swapBundle) args = [...args, "--bundle-id", "org.example.Other"];
  const r = await run(args, c.env);
  let ok = false;
  try { ok = c.expect(r); } catch { ok = false; }
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${c.name}  [exit ${r.code}]${ok ? "" : `\n      stdout: ${r.out}\n      stderr: ${r.err}`}`);
  const leaked = (r.out + r.err).includes("PRIVATE KEY") || /eyJ[A-Za-z0-9_-]{10,}\./.test(r.out + r.err);
  if (leaked) { failed++; console.log("FAIL  the tool printed a key or a token"); }
}
server.close();
rmSync(dir, { recursive: true, force: true });
console.log(`${cases.length} cases, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
