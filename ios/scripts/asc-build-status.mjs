#!/usr/bin/env node
// Lane ios-release. Reads one build back from App Store Connect and waits until Apple has processed it.
// Node built-ins only. The key never leaves its file: it is read from ASC_KEY_PATH and only a signed
// short-lived token goes on the wire; neither the key nor the token is printed.
//
// Usage:
//   node ios/scripts/asc-build-status.mjs --bundle-id org.tramp.Tramp --version 0.1.0 --build 202612151430 \
//        [--timeout-s 2700] [--interval-s 30] [--once]
// Env: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_PATH (the .p8 file, outside the repository),
//      ASC_APP_ID (optional: skips the look-up by bundle id), ASC_BASE_URL (tests only; default Apple's).
// Exit: 0 VALID · 2 FAILED or INVALID · 3 not found with --once · 4 still processing with --once · 124 time limit · 1 any other error.
// Last line of stdout on exit 0/2: one JSON object {state, appId, buildId, version, build, uploadedDate}.

import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";

const args = parseArgs(process.argv.slice(2));
const BASE = (process.env.ASC_BASE_URL || "https://api.appstoreconnect.apple.com").replace(/\/$/, "");

function parseArgs(argv) {
  const out = { "timeout-s": "2700", "interval-s": "30" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) fail(`unexpected argument: ${a}`);
    const name = a.slice(2);
    if (name === "once") { out.once = true; continue; }
    if (i + 1 >= argv.length) fail(`missing value for ${a}`);
    out[name] = argv[++i];
  }
  for (const k of ["bundle-id", "version", "build"]) if (!out[k]) fail(`--${k} is required`);
  return out;
}

function fail(msg, code = 1) {
  process.stderr.write(`asc-build-status: ${msg}\n`);
  process.exit(code);
}

function need(name) {
  const v = process.env[name];
  if (!v) fail(`${name} is not set`);
  return v;
}

const b64url = (buf) => Buffer.from(buf).toString("base64url");

let keyObject;
function token() {
  if (!keyObject) {
    const pem = readFileSync(need("ASC_KEY_PATH"), "utf8");
    keyObject = createPrivateKey(pem);
  }
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "ES256", kid: need("ASC_KEY_ID"), typ: "JWT" };
  const payload = { iss: need("ASC_ISSUER_ID"), iat: now, exp: now + 900, aud: "appstoreconnect-v1" };
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = sign("sha256", Buffer.from(input), { key: keyObject, dsaEncoding: "ieee-p1363" });
  return `${input}.${b64url(sig)}`;
}

async function get(path, query) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token()}`, Accept: "application/json" } });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = null; }
  if (!res.ok) {
    const details = body?.errors?.map((e) => `${e.code || ""} ${e.title || ""}: ${e.detail || ""}`.trim()).join(" | ");
    fail(`GET ${url.pathname} answered ${res.status}: ${details || text.slice(0, 500)}`);
  }
  if (!body || !Array.isArray(body.data)) fail(`GET ${url.pathname} answered no data list: ${text.slice(0, 300)}`);
  return body;
}

async function appId() {
  if (process.env.ASC_APP_ID) return process.env.ASC_APP_ID;
  const body = await get("/v1/apps", { "filter[bundleId]": args["bundle-id"], "fields[apps]": "bundleId" });
  const rows = body.data.filter((r) => r?.attributes?.bundleId === args["bundle-id"]);
  if (rows.length !== 1) fail(`expected one app with bundle id ${args["bundle-id"]}, found ${rows.length}`);
  return rows[0].id;
}

async function findBuild(app) {
  const body = await get("/v1/builds", {
    "filter[app]": app,
    "filter[version]": args.build,
    "filter[preReleaseVersion.version]": args.version,
    "fields[builds]": "version,processingState,uploadedDate",
    limit: "5",
  });
  const rows = body.data.filter((r) => r?.attributes?.version === args.build);
  if (rows.length > 1) fail(`found ${rows.length} builds ${args.version} (${args.build}); expected one`);
  return rows[0] || null;
}

const app = await appId();
const deadline = Date.now() + Number(args["timeout-s"]) * 1000;
const interval = Number(args["interval-s"]) * 1000;
let last = "";
for (;;) {
  const build = await findBuild(app);
  const state = build ? build.attributes.processingState : "NOT_VISIBLE_YET";
  if (state !== last) {
    process.stderr.write(`asc-build-status: ${new Date().toISOString()} ${args.version} (${args.build}): ${state}\n`);
    last = state;
  }
  if (build && (state === "VALID" || state === "FAILED" || state === "INVALID")) {
    const row = { state, appId: app, buildId: build.id, version: args.version, build: build.attributes.version, uploadedDate: build.attributes.uploadedDate ?? null };
    process.stdout.write(JSON.stringify(row) + "\n");
    process.exit(state === "VALID" ? 0 : 2);
  }
  if (args.once) process.exit(build ? 4 : 3);
  if (Date.now() + interval > deadline) fail(`time limit reached; last state ${state}`, 124);
  await new Promise((r) => setTimeout(r, interval));
}
