#!/usr/bin/env bash
# shellcheck disable=SC2034  # the checks run as strings through eval: shellcheck cannot see their variables
# Script test of the one-command deploy and the rollback, against deploy/test/fake-nexus.mjs.
# No platform call is made: NEXUS_BIN points every nexus call at the stand-in.
#
#   deploy/replay-dockerfile.sh --then deploy/test/deploy-fake.sh
#
# Needs TRAMP_REPLAY_URL (a running tramp service; the stand-in reports it as the app's address) and
# TRAMP_REPLAY_SHA (the commit that service runs). replay-dockerfile.sh sets both.
# Cases: plan only · first deploy (create, repository, settings, push on top of the seed, served, smoke)
# · second deploy of the same tree (nothing pushed) · a new commit whose served version is wrong (the
# deploy must exit non-zero) · rollback to the first deploy (smoke passes on the old version) ·
# the push token and a forwarded setting's value never appear in any output, file or git config.
set -uo pipefail

: "${TRAMP_REPLAY_URL:?run me through deploy/replay-dockerfile.sh --then}"
: "${TRAMP_REPLAY_SHA:?run me through deploy/replay-dockerfile.sh --then}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(git -C "$HERE" rev-parse --show-toplevel)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/tramp-deploy-test.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

FAILS=0
check() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; FAILS=$((FAILS+1)); fi; }

# A throwaway clone at the commit the service runs, so the test can add commits without touching yours.
git clone --quiet --no-hardlinks "$REPO" "$WORK/clone"
git -C "$WORK/clone" checkout --quiet --detach "$TRAMP_REPLAY_SHA"
git -C "$WORK/clone" config user.name "deploy test"
git -C "$WORK/clone" config user.email "deploy-test@example.invalid"

export FAKE_NEXUS_STATE="$WORK/fake" FAKE_NEXUS_PROFILE="test-profile" FAKE_NEXUS_PUBLIC_URL="$TRAMP_REPLAY_URL"
mkdir -p "$WORK/bin"
printf '#!/bin/sh\nexec node "%s" "$@"\n' "$HERE/fake-nexus.mjs" > "$WORK/bin/nexus-fake"
chmod +x "$WORK/bin/nexus-fake"
export NEXUS_BIN="$WORK/bin/nexus-fake"
SECRET_VALUE="reader-key-value-4d1e8b"
TOKEN="fake-push-token-7f3c9a"
D="$WORK/clone/deploy"
run() { local name="$1"; shift; "$@" > "$WORK/$name.out" 2>&1; echo $? > "$WORK/$name.rc"; sed "s/^/  [$name] /" "$WORK/$name.out"; }
rc() { cat "$WORK/$1.rc"; }
calls_with() { grep -c -- "$1" "$FAKE_NEXUS_STATE/calls.log"; }
remote() { git --git-dir "$FAKE_NEXUS_STATE/tramp.git" "$@"; }

echo "== 1. plan only"
run plan "$D/deploy.sh" --profile test-profile
check "plan exits 0" '[ "$(rc plan)" = 0 ]'
check "plan prints the plan" 'grep -q "PLAN create public app" "$WORK/plan.out"'
check "plan creates nothing" '[ "$(calls_with " apps create")" = 0 ]'

echo "== 2. first deploy"
READER_MODEL_KEY="$SECRET_VALUE" run first "$D/deploy.sh" --profile test-profile --yes --forward READER_MODEL_KEY --timeout 60 --health-wait 20
check "first deploy exits 0" '[ "$(rc first)" = 0 ]'
check "first deploy says LIVE with the source commit" 'grep -q "LIVE $TRAMP_REPLAY_SHA" "$WORK/first.out"'
FIRST_DEPLOY="$(remote rev-parse refs/heads/main)"
check "the app's repository has a main branch" '[ -n "$FIRST_DEPLOY" ]'
check "the pushed commit sits on top of the platform's seed commit" '[ "$(remote log --format=%s -1 "$FIRST_DEPLOY^")" = "Initial commit" ]'
check "the pushed tree = the source tree plus deploy/VERSION only" '[ "$(git -C "$WORK/clone" diff --name-status "$TRAMP_REPLAY_SHA" "$FIRST_DEPLOY")" = "$(printf "A\tdeploy/VERSION")" ]'
check "deploy/VERSION holds the source commit" '[ "$(remote show "$FIRST_DEPLOY:deploy/VERSION")" = "$TRAMP_REPLAY_SHA" ]'
check "the forwarded setting reached the app" '[ "$(jq -r ".apps[0].env.READER_MODEL_KEY" "$FAKE_NEXUS_STATE/state.json")" = "$SECRET_VALUE" ]'
check "the app was created public" '[ "$(jq -r ".apps[0].public" "$FAKE_NEXUS_STATE/state.json")" = true ]'
check "the local branch was not rewritten" '[ "$(git -C "$WORK/clone" rev-parse HEAD)" = "$TRAMP_REPLAY_SHA" ]'
check "no deploy ref left behind" '! git -C "$WORK/clone" show-ref --verify --quiet refs/tramp-deploy/remote-main'

echo "== 3. second deploy of the same tree"
run second "$D/deploy.sh" --profile test-profile --yes --timeout 60 --health-wait 20
check "second deploy exits 0" '[ "$(rc second)" = 0 ]'
check "second deploy pushes nothing" 'grep -q "nothing to push" "$WORK/second.out" && [ -n "$FIRST_DEPLOY" ] && [ "$(remote rev-parse refs/heads/main)" = "$FIRST_DEPLOY" ]'

echo "== 4. a new commit whose served version is not the one deployed"
echo "deploy test change" >> "$WORK/clone/README.md"
git -C "$WORK/clone" commit --quiet -am "test: a second version"
run third "$D/deploy.sh" --profile test-profile --yes --timeout 60 --health-wait 5
check "a wrong served version makes the deploy exit non-zero" '[ "$(rc third)" != 0 ] && grep -q "pushed .* to the app.s main branch" "$WORK/third.out"'
check "it names the version it saw" 'grep -q "version .$TRAMP_REPLAY_SHA., not $(git -C "$WORK/clone" rev-parse HEAD)" "$WORK/third.out"'
check "it prints the rollback command" 'grep -q "deploy/rollback.sh --profile test-profile --app tramp --yes" "$WORK/third.out"'
SECOND_DEPLOY="$(remote rev-parse refs/heads/main)"
check "the new commit was pushed on top of the first deploy" '[ -n "$FIRST_DEPLOY" ] && [ "$SECOND_DEPLOY" != "$FIRST_DEPLOY" ] && [ "$(remote rev-parse "$SECOND_DEPLOY^")" = "$FIRST_DEPLOY" ]'

echo "== 5. rollback"
run rbplan "$D/rollback.sh" --profile test-profile
check "rollback plan exits 0 and changes nothing" '[ "$(rc rbplan)" = 0 ] && [ "$(calls_with " apps rollback")" = 0 ]'
run rollback "$D/rollback.sh" --profile test-profile --yes --timeout 30
check "rollback exits 0" '[ "$(rc rollback)" = 0 ]'
check "the first deploy is served again" '[ -n "$FIRST_DEPLOY" ] && [ "$(jq -r ".apps[0].serving" "$FAKE_NEXUS_STATE/state.json")" = "$FIRST_DEPLOY" ]'
check "the restored service reports the first version" 'grep -q "version=$TRAMP_REPLAY_SHA" "$WORK/rollback.out"'
run rbagain "$D/rollback.sh" --profile test-profile --yes --timeout 10
check "a rollback with nothing older is refused" '[ "$(rc rbagain)" != 0 ] && grep -q "apps rollback was refused" "$WORK/rbagain.out"'

echo "== 6. secrets"
check "the stand-in was called (the secret checks below read real output)" '[ -s "$FAKE_NEXUS_STATE/calls.log" ] && [ "$(calls_with " apps git-credentials")" -ge 1 ]'
check "the push token is in no output" '! grep -rq "$TOKEN" "$WORK"/*.out'
check "the forwarded value is in no output" '! grep -rq "$SECRET_VALUE" "$WORK"/*.out'
check "the push token is not in the clone's git config" '! grep -q "$TOKEN" "$WORK/clone/.git/config"'
check "the call log masks setting values" '! grep -q "$SECRET_VALUE" "$FAKE_NEXUS_STATE/calls.log"'

echo "== calls made to the stand-in"
sed 's/^/  /' "$FAKE_NEXUS_STATE/calls.log"
echo "deploy-fake: $FAILS failure(s)"
[ "$FAILS" = 0 ]
