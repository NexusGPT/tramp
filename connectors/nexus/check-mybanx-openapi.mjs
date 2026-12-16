// Proves connectors/nexus/mybanx.openapi.json holds ONLY the allowed MyBanx calls, copied unchanged.
// Run: node connectors/nexus/check-mybanx-openapi.mjs [--file <path>]   (exit 1 on any failure)
// OpenAPI 3 validity is checked separately by openapi-spec-validator (see README.md).
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { HTTP_METHODS, OPERATIONS, OUTPUT_FILE, buildSubset, componentOf, readSource, refsIn, serialise } from "./mybanx-subset.mjs";

const argi = process.argv.indexOf("--file");
const file = argi > -1 ? process.argv[argi + 1] : OUTPUT_FILE;
const text = readFileSync(file, "utf8");
const doc = JSON.parse(text);
const { doc: source, sha256 } = readSource();

const results = [];
function check(id, what, fn) {
  let detail = "";
  let ok = false;
  try {
    detail = fn() ?? "";
    ok = true;
  } catch (e) {
    detail = e instanceof Error ? e.message : String(e);
  }
  results.push({ id, ok, what, detail });
}
function fail(msg) {
  throw new Error(msg);
}

check("NX-01", "file equals a fresh build from the source (not stale, not hand-edited)", () => {
  if (text !== serialise(buildSubset(source, sha256))) fail("differs from `node connectors/nexus/build-mybanx-openapi.mjs` output");
});

check("NX-02", "exactly the four allowed calls, no other method on any path", () => {
  const found = [];
  for (const [p, item] of Object.entries(doc.paths ?? {})) for (const m of Object.keys(item)) if (HTTP_METHODS.includes(m)) found.push(`${m.toUpperCase()} ${p} ${item[m].operationId}`);
  const want = OPERATIONS.map((op) => `${op.method.toUpperCase()} ${op.path} ${op.operationId}`);
  const extra = found.filter((f) => !want.includes(f));
  const missing = want.filter((w) => !found.includes(w));
  if (extra.length > 0 || missing.length > 0) fail(`extra: [${extra.join("; ")}] missing: [${missing.join("; ")}]`);
  return found.join(" | ");
});

check("NX-03", "each call is MyBanx's own operation, unchanged", () => {
  for (const op of OPERATIONS) if (!isDeepStrictEqual(doc.paths?.[op.path]?.[op.method], source.paths[op.path][op.method])) fail(`${op.operationId} differs from the source`);
});

check("NX-04", "every $ref resolves in the file, and every component is reached", () => {
  const reached = new Set();
  const queue = [...refsIn(doc.paths)];
  while (queue.length > 0) {
    const ref = queue.shift();
    if (reached.has(ref)) continue;
    reached.add(ref);
    const [kind, name] = componentOf(ref);
    const def = doc.components?.[kind]?.[name];
    if (def === undefined) fail(`unresolved ${ref}`);
    if (!isDeepStrictEqual(def, source.components[kind][name])) fail(`${ref} differs from the source`);
    queue.push(...refsIn(def));
  }
  for (const [kind, defs] of Object.entries(doc.components ?? {})) {
    if (kind === "securitySchemes") continue;
    for (const name of Object.keys(defs)) if (!reached.has(`#/components/${kind}/${name}`)) fail(`unreached component ${kind}/${name}`);
  }
  return `${reached.size} components reached`;
});

check("NX-05", "no call that moves money other than the single payment (no bulk, request-to-pay, indirect, renew, invite, export, auth)", () => {
  const banned = /bulk|requesttopay|indirect|renew|invitation|export|\/auth/i;
  const hits = Object.keys(doc.paths ?? {}).filter((p) => banned.test(p));
  if (hits.length > 0) fail(hits.join(", "));
  const posts = Object.entries(doc.paths ?? {}).filter(([, item]) => item.post !== undefined).map(([p]) => p);
  if (posts.length !== 1 || posts[0] !== "/v2/bankaccounts/{bankAccountId}/payment") fail(`POST paths: ${posts.join(", ")}`);
});

check("NX-06", "every call is authorised by the bearer scheme only, and the scheme is declared", () => {
  for (const op of OPERATIONS) {
    const sec = doc.paths[op.path][op.method].security;
    if (!isDeepStrictEqual(sec, [{ Bearer: [] }])) fail(`${op.operationId} security ${JSON.stringify(sec)}`);
  }
  if (doc.components?.securitySchemes?.Bearer?.scheme !== "bearer") fail("Bearer scheme missing");
});

check("NX-07", "no key, token or secret value anywhere in the file", () => {
  const patterns = [
    [/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, "a signed token"],
    [/nxs_[A-Za-z0-9]{8,}/, "a platform key"],
    [/"(applicationKey|clientKey|refreshToken|bearer|apiKey|password|secret)"\s*:\s*"[^"]+"/i, "a key field with a value"],
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key"],
  ];
  for (const [re, what] of patterns) if (re.test(text)) fail(`found ${what}`);
});

check("NX-08", "platform registration needs: server URL, operationId and a JSON 200 answer per call", () => {
  if (doc.servers?.[0]?.url !== "https://api.mybanx.io/") fail(`servers[0].url ${doc.servers?.[0]?.url}`);
  for (const op of OPERATIONS) {
    const item = doc.paths[op.path][op.method];
    if (typeof item.operationId !== "string") fail(`${op.path} has no operationId`);
    if (item.responses?.["200"]?.content?.["application/json"]?.schema === undefined) fail(`${op.operationId} has no JSON 200 schema`);
  }
});

let failed = 0;
for (const r of results) {
  if (!r.ok) failed += 1;
  console.log(`${r.ok ? "PASS" : "FAIL"} ${r.id} ${r.what}${r.detail ? ` :: ${r.detail}` : ""}`);
}
console.log(`${results.length - failed} of ${results.length} checks pass on ${file}`);
process.exit(failed === 0 ? 0 : 1);
