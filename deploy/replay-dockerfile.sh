#!/usr/bin/env bash
# Replays the Dockerfile on a machine with no container runtime, then smoke-checks the service.
#
#   deploy/replay-dockerfile.sh [--ref <commit>] [--port <n>] [--set NAME=VALUE]... [--smoke "<smoke.sh options>"]
#                               [--then "<command>"] [--clean]
#
# What it does, in the Dockerfile's order:
#   1. exports the committed tree of <commit> (default HEAD) with `git archive`, keeping ONLY the paths
#      the Dockerfile COPYs, into a fresh folder (no working-tree file, no node_modules link);
#   2. runs the Dockerfile's install line (npm ci) there;
#   3. starts the Dockerfile's CMD (deploy/start.sh) from server/ with an EMPTY environment (env -i) plus the Dockerfile's
#      ENV values (TRAMP_VERSION = the commit, as `docker build --build-arg TRAMP_VERSION=<sha>`), plus each --set. Nothing from your shell reaches it, so a key in your shell cannot
#      turn on a connector by accident;
#   4. runs deploy/smoke.sh against it, stops the service it started (by its own pid), and exits with
#      the smoke check's exit code. With --then, it runs that command instead of the smoke check, with
#      TRAMP_REPLAY_URL and TRAMP_REPLAY_SHA set, and exits with that command's exit code.
# It refuses to run when the Dockerfile's install or start line differs from the one replayed here.
# Difference from a container, by design: HOST is 127.0.0.1, so the service is not open to your network.
# --clean removes the exported folder at the end (default: kept, so the next run skips the install).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(git -C "$HERE" rev-parse --show-toplevel)"
REF="HEAD"; PORT=3311; SMOKE_ARGS=""; THEN=""; CLEAN=0; SETS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --ref) REF="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --set) SETS+=("$2"); shift 2 ;;
    --smoke) SMOKE_ARGS="$2"; shift 2 ;;
    --then) THEN="$2"; shift 2 ;;
    --clean) CLEAN=1; shift ;;
    *) echo "replay: unknown option $1" >&2; sed -n '2,20p' "$0" >&2; exit 2 ;;
  esac
done

SHA="$(git -C "$REPO" rev-parse --verify "$REF^{commit}")"
SHORT="${SHA:0:12}"

# The lines this script replays. A Dockerfile change that breaks them stops the replay.
INSTALL_LINE='RUN npm ci --no-audit --no-fund \'
CMD_LINE='CMD ["/app/deploy/start.sh"]'
DOCKERFILE_AT_REF="$(git -C "$REPO" show "$SHA:Dockerfile")"
for line in "$INSTALL_LINE" "$CMD_LINE" 'ENV NODE_ENV=production \' '    HOST=0.0.0.0 \' '    PORT=3000 \' '    TRAMP_FILES_DIR=/data/files' 'WORKDIR /app/server'; do
  if ! printf '%s\n' "$DOCKERFILE_AT_REF" | grep -qxF -- "$line"; then
    echo "replay: REFUSED the Dockerfile at $SHORT no longer has the line: $line" >&2
    echo "replay: update deploy/replay-dockerfile.sh with the Dockerfile" >&2
    exit 3
  fi
done
# The paths the Dockerfile COPYs, read from the Dockerfile itself.
COPY_PATHS=()
while IFS= read -r p; do COPY_PATHS+=("$p"); done < <(
  printf '%s\n' "$DOCKERFILE_AT_REF" | awk '/^COPY /{for(i=2;i<NF;i++) print $i}' | sed 's#/$##'
)
echo "replay: commit $SHORT, paths copied by the Dockerfile: ${COPY_PATHS[*]}"

ROOT="${TRAMP_REPLAY_DIR:-${TMPDIR:-/tmp}}/tramp-replay-$SHORT"
CACHE="${TRAMP_NPM_CACHE:-${TMPDIR:-/tmp}/tramp-npm-cache}"
if [ ! -f "$ROOT/.installed" ]; then
  rm -rf "$ROOT"
  mkdir -p "$ROOT"
  git -C "$REPO" archive --format=tar "$SHA" -- "${COPY_PATHS[@]}" | tar -x -C "$ROOT"
  mkdir -p "$ROOT/data/files"
  echo "replay: npm ci in $ROOT (log: $ROOT/npm-ci.log)"
  ( cd "$ROOT" && npm ci --no-audit --no-fund --cache "$CACHE" > "$ROOT/npm-ci.log" 2>&1 ) || {
    rc=$?; tail -20 "$ROOT/npm-ci.log" >&2; exit $rc; }
  touch "$ROOT/.installed"
else
  echo "replay: reusing the install in $ROOT"
fi

ENVV=(PATH="$PATH" HOME="$HOME" NODE_ENV=production HOST=127.0.0.1 PORT="$PORT"
      TRAMP_VERSION="$SHA" TRAMP_FILES_DIR="$ROOT/data/files")
if [ ${#SETS[@]} -gt 0 ]; then ENVV+=("${SETS[@]}"); fi
names=""; if [ ${#SETS[@]} -gt 0 ]; then for s in "${SETS[@]}"; do names="$names ${s%%=*}"; done; fi
echo "replay: starting the service on 127.0.0.1:$PORT with an empty environment plus the Dockerfile's settings${names:+ and:$names}"

LOG="$ROOT/service-$PORT.log"
( cd "$ROOT/server" && exec env -i "${ENVV[@]}" "$ROOT/deploy/start.sh" ) > "$LOG" 2>&1 &
PID=$!
stop() {
  set +e
  if kill -0 "$PID" >/dev/null 2>&1; then
    kill -TERM "$PID"; wait "$PID"; echo "replay: service $PID stopped on SIGTERM (exit $?)"
  fi
  if [ "$CLEAN" = 1 ]; then rm -rf "$ROOT"; echo "replay: removed $ROOT"; fi
}
trap stop EXIT

set +e
if [ -n "$THEN" ]; then
  "$HERE/smoke.sh" "http://127.0.0.1:$PORT" --timeout 60 > "$ROOT/boot-smoke.log" 2>&1
  boot=$?
  if [ $boot -ne 0 ]; then cat "$ROOT/boot-smoke.log" >&2; echo "replay: the service did not come up" >&2; exit $boot; fi
  TRAMP_REPLAY_URL="http://127.0.0.1:$PORT" TRAMP_REPLAY_SHA="$SHA" bash -c "$THEN"
  rc=$?
else
  # shellcheck disable=SC2086
  "$HERE/smoke.sh" "http://127.0.0.1:$PORT" --timeout 60 $SMOKE_ARGS
  rc=$?
fi
set -e
if ! kill -0 "$PID" >/dev/null 2>&1; then
  echo "replay: the service stopped by itself; its log:" >&2; tail -30 "$LOG" >&2; exit 1
fi
echo "replay: service log, first lines:"; head -3 "$LOG"
exit $rc
