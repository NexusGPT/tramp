#!/usr/bin/env bash
# Runs the iPhone steps of the version 2 journeys (docs/JOURNEYS.md, "Version 2") on the iOS simulator,
# one XCUITest per step (P2J-STEPS.tsv), each on its own seed checkpoint, against the seeded local service.
# Prints one line per step, "GREEN: P2J-nnn <step>" or "RED: P2J-nnn <step> — <reason>", and exits 0 only when all are GREEN.
# Per step: reseed to the step's checkpoint -> mint a session per person the step needs -> the one test method alone.
# It never sends an email and never touches a real bank or mailbox: it refuses a live mail switch and a remote database.
#
# Settings (JOURNEYS-V2-PHONE.md "Run"):
#   TRAMP_API_URL        the seeded local service (with TRAMP_TODAY=2026-11-17)
#   TRAMP_DATABASE_URL   its database, on this machine (checked for safety only)
#   TRAMP_SEED_V2_CMD    a command that resets the database to a checkpoint: it is run as `$TRAMP_SEED_V2_CMD <step id>`,
#                        and leaves the state "as the step starts" (every earlier step of the journey applied)
#   TRAMP_SESSION_CMD    a command that prints a session token: `$TRAMP_SESSION_CMD <camille|marc|lucas|ines|nora|julie>`
# Options: --only P2J-001,P2J-007 (a subset) · --list (print the steps, run nothing)
set -u

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
IOS="$ROOT/ios"
STEPS="$HERE/P2J-STEPS.tsv"
SCHEME="${TRAMP_SCHEME:-Tramp}"
UITESTS="${TRAMP_UITEST_TARGET:-TrampUITests}"
SIM_NAME="tramp-journeys"
# One part at a time on the simulator: every build and test run holds this lock (lead, 15 Dec 2026).
SIM_LOCK="${TRAMP_SIM_LOCK:-/private/tmp/tramp-sim.lock}"

ONLY=""
LIST=0
while [ $# -gt 0 ]; do
  case "$1" in
    --only) ONLY=",${2:-},"; shift 2 ;;
    --list) LIST=1; shift ;;
    *) echo "unknown option: $1" >&2; exit 64 ;;
  esac
done

if [ ! -f "$STEPS" ]; then echo "RED: P2J — the step list $STEPS is missing"; exit 1; fi

# id step class method people checkpoint (tab-separated, header skipped)
ROWS=()
while IFS=$'\t' read -r id step cls method people checkpoint _arrival _screen; do
  [ "$id" = "id" ] && continue
  [ -z "$id" ] && continue
  if [ -n "$ONLY" ] && [[ "$ONLY" != *",$id,"* ]]; then continue; fi
  ROWS+=("$id"$'\t'"$step"$'\t'"$cls"$'\t'"$method"$'\t'"$people"$'\t'"$checkpoint")
done < "$STEPS"

if [ ${#ROWS[@]} -eq 0 ]; then echo "RED: P2J — no step matches --only$ONLY"; exit 1; fi

if [ $LIST -eq 1 ]; then
  for r in "${ROWS[@]}"; do IFS=$'\t' read -r id step cls method people checkpoint <<< "$r"; echo "$id $step $cls/$method people=$people seed=$checkpoint"; done
  exit 0
fi

all_red() { # $1 = reason
  local r id step
  for r in "${ROWS[@]}"; do IFS=$'\t' read -r id step _ <<< "$r"; echo "RED: $id $step — $1"; done
}

# 1. Settings.
missing=""
for v in TRAMP_API_URL TRAMP_DATABASE_URL TRAMP_SEED_V2_CMD TRAMP_SESSION_CMD; do
  [ -n "${!v:-}" ] || missing="$missing $v"
done
if [ -n "$missing" ]; then all_red "blocked: not set:$missing (JOURNEYS-V2-PHONE.md \"Run\")"; exit 2; fi

# 2. Safety: no live mail, local database only.
if [ "${TRAMP_MAIL_LIVE:-}" = "yes" ] || [ "${TRAMP_SENDER_LIVE:-}" = "yes" ]; then
  all_red "refused: a live mail switch is on (TRAMP_MAIL_LIVE / TRAMP_SENDER_LIVE)"; exit 3
fi
case "$TRAMP_DATABASE_URL" in
  *@localhost[:/]*|*@127.0.0.1[:/]*|*://localhost[:/]*|*://127.0.0.1[:/]*|*host=/tmp*|*host=localhost*) ;;
  *) all_red "refused: TRAMP_DATABASE_URL is not on this machine"; exit 3 ;;
esac

STAMP="$(date +%Y%m%d-%H%M%S)"
LOGS="$ROOT/_captures/tests-journeys-phone/runs/$STAMP"
mkdir -p "$LOGS"

# 3. The service must answer.
if ! curl -fsS --max-time 5 "$TRAMP_API_URL/health" > "$LOGS/health.txt" 2>&1; then
  all_red "blocked: the service at $TRAMP_API_URL does not answer /health (log: $LOGS/health.txt)"; exit 2
fi

# 4. The Xcode project, generated from ios/project.yml (this folder is part of the UI test target's sources).
if ! (cd "$IOS" && xcodegen generate > "$LOGS/xcodegen.log" 2>&1); then
  all_red "blocked: xcodegen failed (log: $LOGS/xcodegen.log)"; exit 2
fi

# 5. The journeys simulator (journeys/run.sh creates it; this runner never creates one).
UDID="$(xcrun simctl list devices available | grep " $SIM_NAME (" | head -1 | sed -E 's/.*\(([0-9A-F-]{36})\).*/\1/')"
if [ -z "$UDID" ]; then all_red "blocked: no simulator named $SIM_NAME (journeys/run.sh creates it)"; exit 2; fi
DEST="platform=iOS Simulator,id=$UDID"

# 6. Build once for testing.
DERIVED="$LOGS/derived"
lockf -k "$SIM_LOCK" xcodebuild build-for-testing -project "$IOS/Tramp.xcodeproj" -scheme "$SCHEME" -destination "$DEST" \
  -derivedDataPath "$DERIVED" > "$LOGS/build.log" 2>&1
rc=$?
if [ $rc -ne 0 ]; then all_red "the app or its tests do not build (exit $rc, log: $LOGS/build.log)"; exit 1; fi

failed=0
for r in "${ROWS[@]}"; do
  IFS=$'\t' read -r id step cls method people checkpoint <<< "$r"
  line=""
  if ! bash -c "$TRAMP_SEED_V2_CMD $checkpoint" > "$LOGS/$id.seed.log" 2>&1; then
    line="RED: $id $step — reseed to checkpoint $checkpoint failed (log: $LOGS/$id.seed.log)"
  else
    envs=()
    ok=1
    IFS=',' read -r -a who <<< "$people"
    for p in "${who[@]}"; do
      tok="$(bash -c "$TRAMP_SESSION_CMD $p" 2>> "$LOGS/$id.session.log")"
      if [ $? -ne 0 ] || [ -z "$tok" ]; then ok=0; break; fi
      envs+=("TEST_RUNNER_TRAMP_SESSION_$(echo "$p" | tr '[:lower:]' '[:upper:]')=$tok")
    done
    if [ $ok -eq 0 ]; then
      line="RED: $id $step — no session could be opened for: $people (log: $LOGS/$id.session.log)"
    else
      env "${envs[@]}" TEST_RUNNER_TRAMP_API_URL="$TRAMP_API_URL" \
        lockf -k "$SIM_LOCK" xcodebuild test-without-building -project "$IOS/Tramp.xcodeproj" -scheme "$SCHEME" -destination "$DEST" \
          -derivedDataPath "$DERIVED" -only-testing:"$UITESTS/$cls/$method" \
          -resultBundlePath "$LOGS/$id.xcresult" > "$LOGS/$id.test.log" 2>&1
      trc=$?
      if [ $trc -ne 0 ]; then
        first="$(grep -m1 -E 'error: .*(never appeared|XCTAssert|expected|not tappable|missing|must be|state)' "$LOGS/$id.test.log" | sed -E 's/.*error: -?\[?[^]]*\]? ?: ?//' | cut -c1-200)"
        line="RED: $id $step — screen check failed (exit $trc): ${first:-see $LOGS/$id.test.log}"
      else
        line="GREEN: $id $step"
      fi
    fi
  fi
  echo "$line" | tee -a "$LOGS/lines.txt"
  case "$line" in GREEN:*) ;; *) failed=1 ;; esac
done

# The build folder is large: it goes at the end of every run; the logs and result bundles stay.
rm -rf "$DERIVED"
exit $failed
