#!/usr/bin/env bash
# Deploys this repository to the Nexus platform as a hosted app, in one command.
#
#   deploy/deploy.sh --profile <nexus-profile> [--app <name>] [--yes] [--forward NAME,NAME,...]
#                    [--timeout <s> (wait for the platform, 900)] [--health-wait <s> (wait for /health, 180)]
#
# Without --yes it only READS the platform and prints what it would do (nothing is created or changed).
# With --yes it does, in order:
#   1. finds the app by name, or creates it (public: the iPhone app calls it from outside the platform);
#   2. gives it a repository on the platform's git host when it has none, and waits until it can deploy;
#   3. copies each setting named in --forward from YOUR environment to the app (names are printed,
#      values never);
#   4. pushes the committed tree of HEAD, plus deploy/VERSION holding HEAD's commit id, as ONE new commit
#      on top of the app's repository (its history is kept, your local branch is not rewritten). The
#      push starts the platform's build and deploy. deploy/VERSION goes into the image, so /health
#      reports the right version after a rollback too (an app setting would not: it outlives the image);
#   5. waits until the platform serves that commit, then runs deploy/smoke.sh on the app's address and
#      checks that /health reports the version just deployed.
# It exits 0 only when step 5 passed. Rollback: deploy/rollback.sh --profile <p> --app <name> --yes.
#
# Keys: none is read from a file and none is written anywhere. The push credential is fetched at run
# time and handed to git through its askpass hook, in memory; it never enters a URL or .git/config.
# NEXUS_BIN overrides the nexus command (the script test points it at a stand-in).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(git -C "$HERE" rev-parse --show-toplevel)"
NEXUS="${NEXUS_BIN:-nexus}"
PROFILE=""; APP="tramp"; YES=0; FORWARD=""; TIMEOUT=900; HEALTH_WAIT=180
while [ $# -gt 0 ]; do
  case "$1" in
    --profile) PROFILE="$2"; shift 2 ;;
    --app) APP="$2"; shift 2 ;;
    --yes) YES=1; shift ;;
    --forward) FORWARD="$2"; shift 2 ;;
    --timeout) TIMEOUT="$2"; shift 2 ;;
    --health-wait) HEALTH_WAIT="$2"; shift 2 ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    *) echo "deploy: unknown option $1" >&2; exit 2 ;;
  esac
done
say() { echo "deploy: $*"; }
die() { echo "deploy: STOP $*" >&2; exit 1; }

[ -n "$PROFILE" ] || die "--profile is required: it names the organisation that will host and pay for the app"
[[ "$APP" =~ ^[a-z][a-z0-9-]{0,62}$ ]] || die "--app must be a DNS label (lowercase letter first, then lowercase letters, digits, hyphens)"
for tool in git jq curl node "$NEXUS"; do command -v "$tool" >/dev/null 2>&1 || die "$tool is not installed"; done

# --- what is deployed: the committed HEAD, never uncommitted edits
SRC_SHA="$(git -C "$REPO" rev-parse HEAD)"
SRC_TREE="$(git -C "$REPO" rev-parse 'HEAD^{tree}')"
if [ -n "$(git -C "$REPO" status --porcelain --untracked-files=no)" ]; then
  die "the working tree has uncommitted changes to tracked files; commit them first (only HEAD is deployed)"
fi
git -C "$REPO" cat-file -e "HEAD:Dockerfile" || die "HEAD has no Dockerfile"
say "source commit $SRC_SHA"

FWD_NAMES=()
if [ -n "$FORWARD" ]; then
  IFS=',' read -r -a FWD_NAMES <<< "$FORWARD"
  for n in "${FWD_NAMES[@]}"; do
    [[ "$n" =~ ^[A-Z][A-Z0-9_]*$ ]] || die "--forward: $n is not a SCREAMING_SNAKE_CASE name"
    [ -n "${!n:-}" ] || die "--forward: $n is not set in your environment"
  done
fi

nx() { "$NEXUS" --profile "$PROFILE" --json "$@"; }

# --- 1. the app
APPS_JSON="$(nx apps list)" || die "could not list the apps of profile $PROFILE"
APP_ID="$(jq -r --arg n "$APP" '.apps[]? | select(.name == $n) | .id' <<< "$APPS_JSON" | head -1)"
if [ -z "$APP_ID" ]; then
  PROJECTS_JSON="$(nx apps git-project list)" || die "could not list the git projects"
  if jq -e --arg n "$APP" '.gitProjects[]? | select(.name == $n)' <<< "$PROJECTS_JSON" >/dev/null; then
    die "a git project named '$APP' already exists and project names can never be freed: pick another --app"
  fi
  if [ "$YES" != 1 ]; then
    say "PLAN create public app '$APP', give it a repository${FORWARD:+, forward $FORWARD}, push $SRC_SHA, wait, smoke-check"
    say "PLAN nothing was changed; add --yes to do it"
    exit 0
  fi
  CREATE_ERR="$(mktemp)"
  CREATED="$(nx apps create "$APP" --public --description "tramp service: bank movements matched to documents" 2>"$CREATE_ERR")" \
    || { cat "$CREATE_ERR" >&2; rm -f "$CREATE_ERR"; die "apps create failed"; }
  [ -s "$CREATE_ERR" ] && sed 's/^/deploy: create said: /' "$CREATE_ERR" >&2
  rm -f "$CREATE_ERR"
  APP_ID="$(jq -r '.id // .app.id // empty' <<< "$CREATED")"
  [ -n "$APP_ID" ] || die "apps create answered without an id: $(head -c 300 <<< "$CREATED")"
  say "created app $APP ($APP_ID)"
else
  say "found app $APP ($APP_ID)"
  if [ "$YES" != 1 ]; then
    say "PLAN ${FORWARD:+forward $FORWARD, }push $SRC_SHA, wait, smoke-check"
    say "PLAN nothing was changed; add --yes to do it"
    exit 0
  fi
fi

# --- 2. its repository
app_get() { nx apps get "$APP_ID"; }
DEPLOYABILITY="$(app_get | jq -r '.deployability // empty')"
if [ "$DEPLOYABILITY" = "NO_SOURCE_ATTACHED" ]; then
  nx apps provision-repo "$APP_ID" > /dev/null || die "apps provision-repo failed"
  say "repository requested"
fi
deadline=$(( $(date +%s) + 180 ))
until [ "$(app_get | jq -r '.deployability // empty')" = "DEPLOYABLE" ]; do
  [ "$(date +%s)" -lt "$deadline" ] || die "the app is not DEPLOYABLE after 180s ($(app_get | jq -r '.deployability')); 'nexus apps cluster status' says whether the org's git host is ready"
  sleep 5
done
PROJECT_ID="$(app_get | jq -r '.gitProject.id // empty')"
[ -n "$PROJECT_ID" ] || die "the app is DEPLOYABLE but names no git project"
say "repository ready (project $PROJECT_ID)"

# --- 3. settings: each forwarded name (values never printed)
set_env() {  # set_env NAME VALUE
  local out
  if ! out="$(nx apps env set "$APP_ID" "$1=$2" 2>&1)"; then
    echo "deploy: env set $1 failed: ${out//"$2"/***}" >&2
    return 1
  fi
}
for n in "${FWD_NAMES[@]+"${FWD_NAMES[@]}"}"; do
  set_env "$n" "${!n}" || die "could not set $n"
  say "setting $n copied to the app"
done

# --- 4. push HEAD's tree as one commit on top of the app's repository
CREDS="$(nx apps git-credentials "$PROJECT_ID")" || die "could not fetch the push credential"
CLONE_URL="$(jq -r '.cloneUrl // empty' <<< "$CREDS")"
[ -n "$CLONE_URL" ] || CLONE_URL="$(jq -r '(.cloneUrlBase // "") | sub("/$"; "")' <<< "$CREDS")/$APP.git"
ASKDIR="$(mktemp -d)"
cleanup() {
  rm -rf "$ASKDIR"
  if git -C "$REPO" show-ref --verify --quiet refs/tramp-deploy/remote-main; then
    git -C "$REPO" update-ref -d refs/tramp-deploy/remote-main
  fi
}
trap cleanup EXIT
# The helper holds no key: it prints the two values git asks for from its own environment.
cat > "$ASKDIR/askpass" <<'SH'
#!/bin/sh
case "$1" in Username*) printf '%s\n' "$TRAMP_GIT_USERNAME" ;; *) printf '%s\n' "$TRAMP_GIT_PASSWORD" ;; esac
SH
chmod 700 "$ASKDIR/askpass"
gitc() {
  TRAMP_GIT_USERNAME="$(jq -r '.username // empty' <<< "$CREDS")" \
  TRAMP_GIT_PASSWORD="$(jq -r '.pushToken // empty' <<< "$CREDS")" \
  GIT_ASKPASS="$ASKDIR/askpass" GIT_TERMINAL_PROMPT=0 \
    git -C "$REPO" -c credential.helper= "$@"
}
PARENT=""
if gitc fetch --quiet --no-tags "$CLONE_URL" "+refs/heads/main:refs/tramp-deploy/remote-main"; then
  PARENT="$(git -C "$REPO" rev-parse refs/tramp-deploy/remote-main)"
else
  say "the app's repository has no main branch yet: the first commit has no parent"
fi
# The deployed tree = HEAD's tree plus deploy/VERSION, built in a scratch index (yours is not touched).
VERSION_BLOB="$(printf '%s\n' "$SRC_SHA" | git -C "$REPO" hash-object -w --stdin)"
DEPLOY_TREE="$(
  export GIT_INDEX_FILE="$ASKDIR/index"
  git -C "$REPO" read-tree "$SRC_TREE" &&
  git -C "$REPO" update-index --add --cacheinfo "100644,$VERSION_BLOB,deploy/VERSION" &&
  git -C "$REPO" write-tree
)" || die "could not build the tree to deploy"
if [ -n "$PARENT" ] && [ "$(git -C "$REPO" rev-parse "$PARENT^{tree}")" = "$DEPLOY_TREE" ]; then
  DEPLOY_SHA="$PARENT"
  say "the app's repository already holds this tree ($DEPLOY_SHA): nothing to push"
else
  MSG="deploy tramp ${SRC_SHA:0:12}"$'\n\n'"source: $SRC_SHA"
  DEPLOY_SHA="$(git -C "$REPO" commit-tree "$DEPLOY_TREE" ${PARENT:+-p "$PARENT"} -m "$MSG")"
  gitc push --quiet "$CLONE_URL" "$DEPLOY_SHA:refs/heads/main" || die "git push was refused"
  say "pushed $DEPLOY_SHA (source $SRC_SHA) to the app's main branch"
fi

# --- 5. wait until the platform SERVES that commit, then smoke-check the address
state() { nx apps list | jq -c --arg id "$APP_ID" '.apps[]? | select(.id == $id)'; }
deadline=$(( $(date +%s) + TIMEOUT ))
while :; do
  ROW="$(state)"
  SERVING="$(jq -r '.servingDeployment.triggerSha // empty' <<< "$ROW")"
  LATEST_STATUS="$(jq -r '.latestDeployment.status // empty' <<< "$ROW")"
  LATEST_SHA="$(jq -r '.latestDeployment.triggerSha // empty' <<< "$ROW")"
  [ "$SERVING" = "$DEPLOY_SHA" ] && break
  if [ "$LATEST_SHA" = "$DEPLOY_SHA" ] && [ "$LATEST_STATUS" = "FAILED" ]; then
    die "the platform's build or deploy of $DEPLOY_SHA FAILED; 'nexus apps audit list --app $APP_ID' names the reason"
  fi
  [ "$(date +%s)" -lt "$deadline" ] || die "after ${TIMEOUT}s the app serves ${SERVING:-nothing}, not $DEPLOY_SHA (latest: ${LATEST_STATUS:-none})"
  sleep 10
done
URL="$(jq -r '.publicUrl // empty' <<< "$ROW")"
[ -n "$URL" ] || die "the app serves $DEPLOY_SHA but names no publicUrl"
say "the platform serves $DEPLOY_SHA at $URL"
ROLLBACK_HINT="roll back with: deploy/rollback.sh --profile $PROFILE --app $APP --yes"

MODE="photos_and_files_only"
for n in "${FWD_NAMES[@]+"${FWD_NAMES[@]}"}"; do [ "$n" = "NEXUS_API_KEY" ] && MODE="full"; done
# The serving field and the content can disagree for a while in either direction: wait until /health
# itself reports the version just pushed (a 401 here means the app is private: the iPhone app needs it public).
deadline=$(( $(date +%s) + HEALTH_WAIT ))
while :; do
  code="$(curl -s -o "$ASKDIR/health.json" -w '%{http_code}' -m 10 "$URL/health?cb=$(date +%s)")" || code="000"
  seen="$(jq -r '.version // empty' "$ASKDIR/health.json" 2>&1)" || seen=""
  [ "$code" = "200" ] && [ "$seen" = "$SRC_SHA" ] && break
  [ "$(date +%s)" -lt "$deadline" ] || die "after ${HEALTH_WAIT}s $URL/health answers HTTP $code with version '${seen:-none}', not $SRC_SHA; $ROLLBACK_HINT"
  sleep 5
done
"$HERE/smoke.sh" "$URL" --timeout 120 --expect-version "$SRC_SHA" --expect-data-mode "$MODE" \
  || die "the app at $URL does not pass the smoke check for $SRC_SHA; $ROLLBACK_HINT"
say "LIVE $SRC_SHA (pushed as $DEPLOY_SHA) at $URL"
