#!/usr/bin/env bash
# Puts the previous healthy version of the hosted app back, then smoke-checks it.
#
#   deploy/rollback.sh --profile <nexus-profile> [--app <name>] [--to-version <n>] [--yes] [--timeout <s>]
#
# Uses the platform's own rollback: the previous (or the named) already-built version is switched back
# on, with no rebuild, and the version serving now keeps answering until the restored one is healthy.
# Without --yes it only prints which version is serving and what it would restore.
# NEXUS_BIN overrides the nexus command (the script test points it at a stand-in).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
NEXUS="${NEXUS_BIN:-nexus}"
PROFILE=""; APP="tramp"; YES=0; TO_VERSION=""; TIMEOUT=600
while [ $# -gt 0 ]; do
  case "$1" in
    --profile) PROFILE="$2"; shift 2 ;;
    --app) APP="$2"; shift 2 ;;
    --to-version) TO_VERSION="$2"; shift 2 ;;
    --yes) YES=1; shift ;;
    --timeout) TIMEOUT="$2"; shift 2 ;;
    -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
    *) echo "rollback: unknown option $1" >&2; exit 2 ;;
  esac
done
say() { echo "rollback: $*"; }
die() { echo "rollback: STOP $*" >&2; exit 1; }
[ -n "$PROFILE" ] || die "--profile is required"
nx() { "$NEXUS" --profile "$PROFILE" --json "$@"; }

row() { nx apps list | jq -c --arg n "$APP" '.apps[]? | select(.name == $n)'; }
ROW="$(row)"
[ -n "$ROW" ] || die "no app named $APP in profile $PROFILE"
APP_ID="$(jq -r '.id' <<< "$ROW")"
BEFORE="$(jq -r '.servingDeployment.triggerSha // empty' <<< "$ROW")"
URL="$(jq -r '.publicUrl // empty' <<< "$ROW")"
say "app $APP ($APP_ID) serves ${BEFORE:-nothing}"
if [ "$YES" != 1 ]; then
  say "PLAN nexus apps rollback $APP_ID${TO_VERSION:+ --to-version $TO_VERSION}, wait until another commit is served, smoke-check"
  say "PLAN nothing was changed; add --yes to do it"
  exit 0
fi

nx apps rollback "$APP_ID" ${TO_VERSION:+--to-version "$TO_VERSION"} > /dev/null || die "apps rollback was refused (409 = nothing to roll back to, or a deploy is in flight)"
deadline=$(( $(date +%s) + TIMEOUT ))
while :; do
  AFTER="$(row | jq -r '.servingDeployment.triggerSha // empty')"
  [ -n "$AFTER" ] && [ "$AFTER" != "$BEFORE" ] && break
  [ "$(date +%s)" -lt "$deadline" ] || die "after ${TIMEOUT}s the app still serves ${AFTER:-nothing}"
  sleep 10
done
say "the platform now serves $AFTER (was $BEFORE)"
"$HERE/smoke.sh" "$URL" --timeout 120 || die "the restored version at $URL fails the smoke check"
say "ROLLED BACK to $AFTER at $URL"
