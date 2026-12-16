#!/usr/bin/env bash
# Runs the version 2 web journeys of docs/JOURNEYS.md as ONE command: every file journeys/v2/web/*.spec.ts,
# one Playwright case per web step (W2J-001..W2J-199), against the web app at TRAMP_WEB_URL.
# Prints one line per case (GREEN or RED) and exits 0 only when every case is GREEN.
# Order: settings -> safety -> the case list matches docs/JOURNEYS.md -> the runner -> the cases.
# It never sends an email and never touches a real bank or mailbox: it refuses to run when a live mail switch is on
# or when the database it is told about is not on this machine. Settings and builder duties: journeys/v2/web/README.md.
set -u

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WEB="$ROOT/journeys/v2/web"

# 1. The case list covers every web step of docs/JOURNEYS.md, one to one.
if ! node "$WEB/check-cases.mjs"; then
  echo "RED: the case list does not match docs/JOURNEYS.md (journeys/v2/web/check-cases.mjs)"
  exit 1
fi

# 2. Settings the run needs.
missing=""
for v in TRAMP_WEB_URL TRAMP_SEED_CMD TRAMP_SESSION_CMD TRAMP_STEP_CMD TRAMP_LINK_CMD TRAMP_CODE_CMD; do
  [ -n "${!v:-}" ] || missing="$missing $v"
done
if [ -n "$missing" ]; then
  echo "RED: blocked: not set:$missing (journeys/v2/web/README.md)"
  exit 2
fi

# 3. Safety: no live mail, local database only (when one is named).
if [ "${TRAMP_MAIL_LIVE:-}" = "yes" ] || [ "${TRAMP_SENDER_LIVE:-}" = "yes" ]; then
  echo "RED: refused: a live mail switch is on (TRAMP_MAIL_LIVE / TRAMP_SENDER_LIVE)"
  exit 3
fi
if [ -n "${TRAMP_DATABASE_URL:-}" ]; then
  case "$TRAMP_DATABASE_URL" in
    *@localhost[:/]*|*@127.0.0.1[:/]*|*://localhost[:/]*|*://127.0.0.1[:/]*|*host=/tmp*|*host=localhost*) ;;
    *) echo "RED: refused: TRAMP_DATABASE_URL is not on this machine"; exit 3 ;;
  esac
fi

# 4. The runner: the Playwright of the repository (the web app's own install), or TRAMP_PW_MODULES.
MODULES=""
for m in "${TRAMP_PW_MODULES:-}" "$ROOT/web/node_modules" "$ROOT/node_modules"; do
  if [ -n "$m" ] && [ -f "$m/@playwright/test/cli.js" ]; then MODULES="$m"; break; fi
done
if [ -z "$MODULES" ]; then
  echo "RED: blocked: no Playwright test runner installed (looked in web/node_modules and node_modules; or set TRAMP_PW_MODULES)"
  exit 2
fi

STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$ROOT/_captures/tests-journeys-web/runs/$STAMP"
mkdir -p "$OUT"

# 5. The cases, as one Playwright run. Extra arguments go to Playwright (e.g. a file or --grep W2J-013).
NODE_PATH="$MODULES" TRAMP_JOURNEY_OUT="$OUT" \
  node "$MODULES/@playwright/test/cli.js" test -c "$WEB/playwright.config.ts" "$@" > "$OUT/run.log" 2>&1
rc=$?

# 6. One line per case, from the run's own results file.
if [ ! -s "$OUT/results.json" ]; then
  echo "RED: the run wrote no results (exit $rc, log: $OUT/run.log)"
  tail -20 "$OUT/run.log"
  exit 1
fi
node - "$OUT/results.json" <<'NODE'
const r = JSON.parse(require('node:fs').readFileSync(process.argv[2], 'utf8'));
const lines = [];
const walk = (s) => {
  for (const sp of s.specs ?? []) for (const t of sp.tests ?? []) {
    const res = t.results?.[t.results.length - 1];
    const ok = t.status === 'expected';
    let why = '';
    if (!ok) {
      const where = (res?.steps ?? []).find((x) => x.error)?.title;
      const err = (res?.error?.message ?? res?.errors?.[0]?.message ?? t.status ?? '').replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0];
      why = ` — ${where ? `at "${where}": ` : ''}${err.slice(0, 220)}`;
    }
    lines.push(`${ok ? 'GREEN' : 'RED'}: ${sp.title}${why}`);
  }
  for (const c of s.suites ?? []) walk(c);
};
for (const s of r.suites ?? []) walk(s);
lines.sort((a, b) => (a.match(/W2J-\d+/)?.[0] ?? '').localeCompare(b.match(/W2J-\d+/)?.[0] ?? ''));
for (const l of lines) console.log(l);
const red = lines.filter((l) => l.startsWith('RED')).length;
console.log(`cases: ${lines.length} · green: ${lines.length - red} · red: ${red}`);
NODE
echo "logs: $OUT"
if [ "$rc" -eq 0 ]; then
  printf '%s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(git -C "$ROOT" rev-parse --short HEAD)" "$OUT" > "$ROOT/_captures/tests-journeys-web/.last-pass"
fi
exit $rc
