#!/usr/bin/env bash
# Drives the screen checks that waited on the service (ios/TrampUITests/ServiceScreens/) on the iOS simulator
# against the seeded local service, with the same settings and safety rules as journeys/run.sh.
# One line per check: GREEN or RED. Each check: reseed -> data check before (cases/screens/<Class>.pre.sql, when
# present) -> the UI test class alone -> data check after (cases/screens/<Class>.post.sql, when present).
# Exit 0 only when every check is GREEN. Optional: TRAMP_SCREEN_CHECKS="ClassA ClassB" runs only those.
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CASES="$ROOT/journeys/cases/screens"
IOS="$ROOT/ios"
SCHEME="${TRAMP_SCHEME:-Tramp}"
UITESTS="${TRAMP_UITEST_TARGET:-TrampUITests}"
SIM_NAME="tramp-journeys"
BUNDLE_ID="org.tramp.Tramp"
CHECKS=(${TRAMP_SCREEN_CHECKS:-SignUpHandOverCheck MatchedOpensPaymentCheck PaidTwiceDecisionCheck GroupCompanyAndRenewCheck RulesPeopleCheck})

for v in TRAMP_API_URL TRAMP_DATABASE_URL TRAMP_SEED_CMD TRAMP_SESSION_CMD; do
  [ -n "${!v:-}" ] || { echo "RED: screens — blocked: $v not set (journeys/README.md)"; exit 2; }
done
if [ "${TRAMP_MAIL_LIVE:-}" = "yes" ] || [ "${TRAMP_SENDER_LIVE:-}" = "yes" ]; then
  echo "RED: screens — refused: a live mail switch is on"; exit 3
fi
case "$TRAMP_DATABASE_URL" in
  *@localhost[:/]*|*@127.0.0.1[:/]*|*://localhost[:/]*|*://127.0.0.1[:/]*|*host=/tmp*|*host=localhost*) ;;
  *) echo "RED: screens — refused: TRAMP_DATABASE_URL is not on this machine"; exit 3 ;;
esac

LOGS="$ROOT/_captures/tests-journeys/screens/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$LOGS"
curl -fsS --max-time 5 "$TRAMP_API_URL/health" > "$LOGS/health.txt" 2>&1 || { echo "RED: screens — the service does not answer /health"; exit 2; }
[ -d "$IOS/Tramp.xcodeproj" ] || (cd "$IOS" && xcodegen generate > "$LOGS/xcodegen.log" 2>&1) || { echo "RED: screens — xcodegen failed"; exit 2; }
UDID="$(xcrun simctl list devices available | grep " $SIM_NAME (" | head -1 | sed -E 's/.*\(([0-9A-F-]{36})\).*/\1/')"
[ -n "$UDID" ] || { echo "RED: screens — no simulator named $SIM_NAME (journeys/run.sh creates it)"; exit 2; }
DEST="platform=iOS Simulator,id=$UDID"
DERIVED="$LOGS/derived"
xcodebuild build-for-testing -project "$IOS/Tramp.xcodeproj" -scheme "$SCHEME" -destination "$DEST" \
  -derivedDataPath "$DERIVED" > "$LOGS/build.log" 2>&1 || { echo "RED: screens — the app does not build (log: $LOGS/build.log)"; exit 1; }

sql_check() { # $1 = file, $2 = log
  psql "$TRAMP_DATABASE_URL" -X -q -At -F '|' -v ON_ERROR_STOP=1 -f "$1" > "$2" 2>&1 || { echo "SQL error in $(basename "$1")"; return 1; }
  [ -s "$2" ] || { echo "$(basename "$1") read no rows"; return 1; }
  local bad; bad="$(grep -v '|t$' "$2" | sed 's/|f$//' | paste -sd ';' -)"
  [ -z "$bad" ] || { echo "$bad"; return 1; }
}

# The sign-up check needs the code the sink holds in memory only. While it runs, this loop rewrites the stored
# code of the test address (hash of address and code, request-code.ts) to the known test code.
plant_code() { # runs until killed
  local email="test.signup@journeys.example" code="246810"
  while true; do
    psql "$TRAMP_DATABASE_URL" -X -q -At -c "UPDATE verification SET value = encode(sha256(convert_to('$email:$code','UTF8')),'hex') WHERE identifier = 'sign-in-code:$email' AND value <> encode(sha256(convert_to('$email:$code','UTF8')),'hex')" > /dev/null
    sleep 0.3
  done
}

failed=0
for cls in "${CHECKS[@]}"; do
  line=""; planter=""
  if ! bash -c "$TRAMP_SEED_CMD" > "$LOGS/$cls.seed.log" 2>&1; then
    line="RED: $cls — reseed failed (log: $LOGS/$cls.seed.log)"
  elif [ -f "$CASES/$cls.pre.sql" ] && ! why="$(sql_check "$CASES/$cls.pre.sql" "$LOGS/$cls.pre.txt")"; then
    line="RED: $cls — seed not as the check starts: $why"
  else
    camille="$(bash -c "$TRAMP_SESSION_CMD camille" 2> "$LOGS/$cls.session.log")"
    marc="$(bash -c "$TRAMP_SESSION_CMD marc" 2>> "$LOGS/$cls.session.log")"
    if [ "$cls" = "SignUpHandOverCheck" ]; then
      xcrun simctl uninstall "$UDID" "$BUNDLE_ID" > "$LOGS/$cls.uninstall.log" 2>&1
      plant_code & planter=$!
    fi
    TEST_RUNNER_TRAMP_API_URL="$TRAMP_API_URL" TEST_RUNNER_TRAMP_SESSION_CAMILLE="$camille" TEST_RUNNER_TRAMP_SESSION_MARC="$marc" \
    xcodebuild test-without-building -project "$IOS/Tramp.xcodeproj" -scheme "$SCHEME" -destination "$DEST" \
      -derivedDataPath "$DERIVED" -only-testing:"$UITESTS/$cls" -resultBundlePath "$LOGS/$cls.xcresult" > "$LOGS/$cls.test.log" 2>&1
    trc=$?
    [ -n "$planter" ] && kill "$planter"
    if [ $trc -ne 0 ]; then
      first="$(grep -m1 -E 'error: ' "$LOGS/$cls.test.log" | sed -E 's/.*error: -?\[?[^]]*\]? ?: ?//' | cut -c1-220)"
      line="RED: $cls — screen check failed (exit $trc): ${first:-see $LOGS/$cls.test.log}"
    elif [ -f "$CASES/$cls.post.sql" ] && ! why="$(sql_check "$CASES/$cls.post.sql" "$LOGS/$cls.post.txt")"; then
      line="RED: $cls — data written is wrong: $why"
    else
      line="GREEN: $cls"
    fi
  fi
  echo "$line" | tee -a "$LOGS/result.txt"
  case "$line" in GREEN:*) ;; *) failed=1 ;; esac
done
# The build folder is about 260 MB a run and is rebuilt every run: keep the logs and result bundles only.
rm -rf "$DERIVED"
echo "logs: $LOGS"
exit $failed
