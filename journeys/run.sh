#!/usr/bin/env bash
# Runs the three version 1 journeys (journeys/cases/J1.md, J2.md, J3.md) on the iOS simulator against the seeded local service.
# Prints one line per journey (GREEN or RED) and exits 0 only when all three are GREEN.
# Then runs the iPhone seam checks (ios/TrampUITests/Seams/, the seams lane) on a fresh seed, as one more line
# (SEAMS GREEN, RED, or SKIP while that folder holds no test); a red seam line also makes the exit non-zero.
# Each journey: reseed -> database check before (cases/J<n>.pre.sql) -> XCUITest -> database check after (cases/J<n>.post.sql).
# It never sends an email and never touches a real bank or mailbox: it refuses to run when a live mail switch is on
# or when the database is not on this machine.
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CASES="$ROOT/journeys/cases"
IOS="$ROOT/ios"
SCHEME="${TRAMP_SCHEME:-Tramp}"
UITESTS="${TRAMP_UITEST_TARGET:-TrampUITests}"
SIM_NAME="tramp-journeys"

IDS=(J1 J2 J3)
NAMES=("A payment with no invoice" "The same payment, ask the supplier" "A supplier bill to approve and pay")
CLASSES=(J1PaymentNoInvoiceTests J2AskSupplierTests J3BillApproveAndPayTests)

all_red() { # $1 = reason
  local i
  for i in 0 1 2; do echo "RED: ${IDS[$i]} ${NAMES[$i]} — $1"; done
}

# 1. No app project yet: every journey is red.
if [ ! -d "$IOS/Tramp.xcodeproj" ] && [ ! -f "$IOS/project.yml" ]; then
  all_red "app not built yet"
  exit 1
fi

# 2. Settings the run needs (see journeys/README.md).
missing=""
for v in TRAMP_API_URL TRAMP_DATABASE_URL TRAMP_SEED_CMD TRAMP_SESSION_CMD; do
  [ -n "${!v:-}" ] || missing="$missing $v"
done
if [ -n "$missing" ]; then
  all_red "blocked: not set:$missing (journeys/README.md)"
  exit 2
fi

# 3. Safety: no live mail, local database only.
if [ "${TRAMP_MAIL_LIVE:-}" = "yes" ] || [ "${TRAMP_SENDER_LIVE:-}" = "yes" ]; then
  all_red "refused: a live mail switch is on (TRAMP_MAIL_LIVE / TRAMP_SENDER_LIVE)"
  exit 3
fi
case "$TRAMP_DATABASE_URL" in
  *@localhost[:/]*|*@127.0.0.1[:/]*|*://localhost[:/]*|*://127.0.0.1[:/]*|*host=/tmp*|*host=localhost*) ;;
  *) all_red "refused: TRAMP_DATABASE_URL is not on this machine"; exit 3 ;;
esac

STAMP="$(date +%Y%m%d-%H%M%S)"
LOGS="$ROOT/_captures/tests-journeys/runs/$STAMP"
mkdir -p "$LOGS"

# 4. The service must answer.
if ! curl -fsS --max-time 5 "$TRAMP_API_URL/health" > "$LOGS/health.txt" 2>&1; then
  all_red "blocked: the service at $TRAMP_API_URL does not answer /health (log: $LOGS/health.txt)"
  exit 2
fi

# 5. The Xcode project (generated from ios/project.yml when only the spec exists).
if [ ! -d "$IOS/Tramp.xcodeproj" ]; then
  if ! (cd "$IOS" && xcodegen generate > "$LOGS/xcodegen.log" 2>&1); then
    all_red "blocked: xcodegen failed (log: $LOGS/xcodegen.log)"
    exit 2
  fi
fi

# 6. One simulator for the journeys, created once.
UDID="$(xcrun simctl list devices available | grep " $SIM_NAME (" | head -1 | sed -E 's/.*\(([0-9A-F-]{36})\).*/\1/')"
if [ -z "$UDID" ]; then
  # The device list is not sorted by model: its last "iPhone N" row can be an iPhone 7 the runtime refuses.
  DTYPE="com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro"
  xcrun simctl list devicetypes | grep -q "($DTYPE)" || DTYPE="$(xcrun simctl list devicetypes | grep -E '^iPhone [0-9]+ Pro \(' | sort -t' ' -k2 -n | tail -1 | sed -E 's/.*\((com\.apple[^)]*)\).*/\1/')"
  RUNTIME="$(xcrun simctl list runtimes available | grep -E '^iOS ' | tail -1 | sed -E 's/.* - (com\.apple\.CoreSimulator\.SimRuntime\.[^ ]+).*/\1/')"
  if ! UDID="$(xcrun simctl create "$SIM_NAME" "$DTYPE" "$RUNTIME" 2>"$LOGS/simctl.log")"; then
    all_red "blocked: no simulator could be created (log: $LOGS/simctl.log)"
    exit 2
  fi
fi
DEST="platform=iOS Simulator,id=$UDID"

# 7. Build once for testing.
DERIVED="$LOGS/derived"
xcodebuild build-for-testing -project "$IOS/Tramp.xcodeproj" -scheme "$SCHEME" -destination "$DEST" \
  -derivedDataPath "$DERIVED" > "$LOGS/build.log" 2>&1
rc=$?
if [ $rc -ne 0 ]; then
  all_red "the app does not build (exit $rc, log: $LOGS/build.log)"
  exit 1
fi

# A database check: every row must read ok = t; an SQL error or zero rows is a failure.
sql_check() { # $1 = file, $2 = log ; prints the failing check names
  psql "$TRAMP_DATABASE_URL" -X -q -At -F '|' -v ON_ERROR_STOP=1 -f "$1" > "$2" 2>&1
  local rc=$?
  if [ $rc -ne 0 ]; then echo "SQL error in $(basename "$1") (exit $rc)"; return 1; fi
  if [ ! -s "$2" ]; then echo "$(basename "$1") read no rows"; return 1; fi
  local bad
  bad="$(grep -v '|t$' "$2" | sed 's/|f$//' | paste -sd ';' -)"
  if [ -n "$bad" ]; then echo "$bad"; return 1; fi
  return 0
}

failed=0
for i in 0 1 2; do
  id="${IDS[$i]}"; name="${NAMES[$i]}"; cls="${CLASSES[$i]}"
  line=""
  if ! bash -c "$TRAMP_SEED_CMD" > "$LOGS/$id.seed.log" 2>&1; then
    line="RED: $id $name — reseed failed (log: $LOGS/$id.seed.log)"
  elif ! why="$(sql_check "$CASES/$id.pre.sql" "$LOGS/$id.pre.txt")"; then
    line="RED: $id $name — seed not as the journey starts: $why"
  else
    camille="$(bash -c "$TRAMP_SESSION_CMD camille" 2> "$LOGS/$id.session.log")"; c1=$?
    marc="$(bash -c "$TRAMP_SESSION_CMD marc" 2>> "$LOGS/$id.session.log")"; c2=$?
    if [ $c1 -ne 0 ] || [ $c2 -ne 0 ] || [ -z "$camille" ] || [ -z "$marc" ]; then
      line="RED: $id $name — no session could be opened (log: $LOGS/$id.session.log)"
    else
      TEST_RUNNER_TRAMP_API_URL="$TRAMP_API_URL" \
      TEST_RUNNER_TRAMP_SESSION_CAMILLE="$camille" \
      TEST_RUNNER_TRAMP_SESSION_MARC="$marc" \
      xcodebuild test-without-building -project "$IOS/Tramp.xcodeproj" -scheme "$SCHEME" -destination "$DEST" \
        -derivedDataPath "$DERIVED" -only-testing:"$UITESTS/$cls" \
        -resultBundlePath "$LOGS/$id.xcresult" > "$LOGS/$id.test.log" 2>&1
      trc=$?
      if [ $trc -ne 0 ]; then
        first="$(grep -m1 -E 'error: .*(never appeared|XCTAssert|expected|not tappable|missing)' "$LOGS/$id.test.log" | sed -E 's/.*error: -?\[?[^]]*\]? ?: ?//' | cut -c1-200)"
        line="RED: $id $name — screen check failed (exit $trc): ${first:-see $LOGS/$id.test.log}"
      elif ! why="$(sql_check "$CASES/$id.post.sql" "$LOGS/$id.post.txt")"; then
        line="RED: $id $name — data written is wrong: $why"
      else
        line="GREEN: $id $name"
      fi
    fi
  fi
  echo "$line"
  case "$line" in GREEN:*) ;; *) failed=1 ;; esac
done

# The iPhone seam checks (docs/CONTRACT-DELTAS.md 16): every XCTestCase class under ios/TrampUITests/Seams/.
SEAM_CLASSES=()
if compgen -G "$IOS/TrampUITests/Seams/*.swift" > /dev/null; then
  while IFS= read -r cls; do SEAM_CLASSES+=("$cls"); done < <(grep -hoE 'class[[:space:]]+[A-Za-z0-9_]+[[:space:]]*:[[:space:]]*XCTestCase' "$IOS"/TrampUITests/Seams/*.swift | sed -E 's/class[[:space:]]+([A-Za-z0-9_]+).*/\1/' | sort -u)
fi
if [ ${#SEAM_CLASSES[@]} -eq 0 ]; then
  echo "SKIP: SEAMS iPhone seam checks — no test class in ios/TrampUITests/Seams/ yet"
else
  only=()
  for cls in "${SEAM_CLASSES[@]}"; do only+=("-only-testing:$UITESTS/$cls"); done
  if ! bash -c "$TRAMP_SEED_CMD" > "$LOGS/SEAMS.seed.log" 2>&1; then
    echo "RED: SEAMS iPhone seam checks — reseed failed (log: $LOGS/SEAMS.seed.log)"; failed=1
  else
    camille="$(bash -c "$TRAMP_SESSION_CMD camille" 2> "$LOGS/SEAMS.session.log")"
    marc="$(bash -c "$TRAMP_SESSION_CMD marc" 2>> "$LOGS/SEAMS.session.log")"
    TEST_RUNNER_TRAMP_API_URL="$TRAMP_API_URL" \
    TEST_RUNNER_TRAMP_SESSION_CAMILLE="$camille" \
    TEST_RUNNER_TRAMP_SESSION_MARC="$marc" \
    xcodebuild test-without-building -project "$IOS/Tramp.xcodeproj" -scheme "$SCHEME" -destination "$DEST" \
      -derivedDataPath "$DERIVED" "${only[@]}" -resultBundlePath "$LOGS/SEAMS.xcresult" > "$LOGS/SEAMS.test.log" 2>&1
    src=$?
    if [ $src -eq 0 ]; then echo "GREEN: SEAMS iPhone seam checks (${#SEAM_CLASSES[@]} classes)"; else echo "RED: SEAMS iPhone seam checks (exit $src, log: $LOGS/SEAMS.test.log)"; failed=1; fi
  fi
fi

# The build folder is about 260 MB a run and is rebuilt every run: keep the logs and result bundles only.
rm -rf "$DERIVED"
echo "logs: $LOGS"
# A green run stamps journeys/.last-pass (not tracked by git): the commit it ran on and its log folder.
if [ "$failed" -eq 0 ]; then
  printf '%s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(git -C "$ROOT" rev-parse --short HEAD)" "$LOGS" > "$ROOT/journeys/.last-pass"
fi
exit $failed
