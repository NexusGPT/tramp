#!/usr/bin/env bash
# Smoke check of a running tramp service: GET /health and GET /openapi.json.
#
#   deploy/smoke.sh <base-url> [--expect-status ok|degraded] [--expect-data-mode full|photos_and_files_only]
#                              [--expect-version <text>] [--expect-missing bank,mail,reader] [--timeout <s>]
#
# It waits up to --timeout seconds (default 60) for /health to answer, then checks:
#   - /health answers 200 with the contract shape (status, version, dataMode, the 7 connectors);
#   - status is "degraded" exactly when a connector is "missing", and every missing one is named;
#   - each --expect-* value, when given;
#   - /openapi.json answers 200 with an "openapi" field (the routes are loaded, not only /health).
# Prints one line per fact and exits 0 only when every check holds. Nothing is ever printed from a
# setting: /health carries no key, and this script reads no environment variable.
set -euo pipefail

usage() { sed -n '2,12p' "$0" >&2; exit 2; }
[ $# -ge 1 ] || usage
BASE="${1%/}"; shift
EXPECT_STATUS=""; EXPECT_MODE=""; EXPECT_VERSION=""; EXPECT_MISSING=""; TIMEOUT=60
while [ $# -gt 0 ]; do
  case "$1" in
    --expect-status) EXPECT_STATUS="$2"; shift 2 ;;
    --expect-data-mode) EXPECT_MODE="$2"; shift 2 ;;
    --expect-version) EXPECT_VERSION="$2"; shift 2 ;;
    --expect-missing) EXPECT_MISSING="$2"; shift 2 ;;
    --timeout) TIMEOUT="$2"; shift 2 ;;
    *) echo "smoke: unknown option $1" >&2; usage ;;
  esac
done

WORK="$(mktemp -d "${TMPDIR:-/tmp}/tramp-smoke.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

# Wait for the service to answer at all (a container takes a few seconds to boot).
deadline=$(( $(date +%s) + TIMEOUT ))
code="000"
while :; do
  code="$(curl -s -o "$WORK/health.json" -w '%{http_code}' -m 10 "$BASE/health?cb=$(date +%s)" || true)"
  [ "$code" != "000" ] && break
  if [ "$(date +%s)" -ge "$deadline" ]; then
    echo "smoke: FAIL no answer from $BASE/health within ${TIMEOUT}s" >&2
    exit 1
  fi
  sleep 1
done
echo "smoke: GET /health -> HTTP $code"
if [ "$code" != "200" ]; then
  echo "smoke: FAIL /health answered $code; body: $(head -c 400 "$WORK/health.json")" >&2
  exit 1
fi

openapi_code="$(curl -s -o "$WORK/openapi.json" -w '%{http_code}' -m 20 "$BASE/openapi.json")"
echo "smoke: GET /openapi.json -> HTTP $openapi_code"

node - "$WORK/health.json" "$WORK/openapi.json" "$openapi_code" \
  "$EXPECT_STATUS" "$EXPECT_MODE" "$EXPECT_VERSION" "$EXPECT_MISSING" <<'NODE'
const fs = require("node:fs");
const [healthFile, openapiFile, openapiCode, expStatus, expMode, expVersion, expMissing] = process.argv.slice(2);
const NAMES = ["bank", "mail", "reader", "sender", "push", "files", "pdf"];
const STATES = ["live", "fake", "sink", "missing"];
const fails = [];
let h;
try { h = JSON.parse(fs.readFileSync(healthFile, "utf8")); } catch (e) { fails.push(`/health body is not JSON: ${e.message}`); }
if (h) {
  if (!["ok", "degraded"].includes(h.status)) fails.push(`status is ${JSON.stringify(h.status)}, not ok|degraded`);
  if (typeof h.version !== "string") fails.push("version is not a string");
  if (!["full", "photos_and_files_only"].includes(h.dataMode)) fails.push(`dataMode is ${JSON.stringify(h.dataMode)}`);
  const c = h.connectors || {};
  for (const n of NAMES) {
    if (!c[n] || !STATES.includes(c[n].state)) fails.push(`connector ${n} absent or with an unknown state`);
  }
  const missing = NAMES.filter((n) => c[n] && c[n].state === "missing");
  const shouldBe = missing.length > 0 ? "degraded" : "ok";
  if (h.status !== shouldBe) fails.push(`status ${h.status} but ${missing.length} connector(s) missing: should be ${shouldBe}`);
  console.log(`smoke: status=${h.status} version=${h.version} dataMode=${h.dataMode}`);
  console.log(`smoke: missing connectors (${missing.length}): ${missing.join(", ") || "none"}`);
  for (const n of NAMES) if (c[n]) console.log(`smoke:   ${n.padEnd(6)} ${c[n].state.padEnd(7)} ${c[n].note}`);
  if (expStatus && h.status !== expStatus) fails.push(`expected status ${expStatus}, got ${h.status}`);
  if (expMode && h.dataMode !== expMode) fails.push(`expected dataMode ${expMode}, got ${h.dataMode}`);
  if (expVersion && h.version !== expVersion) fails.push(`expected version ${expVersion}, got ${h.version}`);
  if (expMissing) {
    for (const n of expMissing.split(",").map((s) => s.trim()).filter(Boolean)) {
      if (!missing.includes(n)) fails.push(`expected connector ${n} to be named missing; its state is ${c[n] ? c[n].state : "absent"}`);
    }
  }
  // A key never rides a response: the body must not carry any field that looks like one.
  const flat = JSON.stringify(h);
  if (/(api[_-]?key|secret|password|token)"\s*:/i.test(flat)) fails.push("/health carries a key-like field");
}
if (openapiCode !== "200") fails.push(`/openapi.json answered ${openapiCode}`);
else {
  try {
    const o = JSON.parse(fs.readFileSync(openapiFile, "utf8"));
    if (typeof o.openapi !== "string") fails.push("/openapi.json has no openapi field");
    else console.log(`smoke: openapi ${o.openapi}, ${Object.keys(o.paths || {}).length} paths`);
  } catch (e) { fails.push(`/openapi.json is not JSON: ${e.message}`); }
}
for (const f of fails) console.error(`smoke: FAIL ${f}`);
console.log(fails.length ? `smoke: RESULT FAIL (${fails.length})` : "smoke: RESULT PASS");
process.exitCode = fails.length ? 1 : 0;
NODE
