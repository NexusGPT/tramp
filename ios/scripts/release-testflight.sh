#!/bin/bash
# Lane ios-release. One script from source to a processed TestFlight build.
#
#   bash ios/scripts/release-testflight.sh --local    archive a Release build unsigned, read its stamp back,
#                                                     run the key scan. Touches nothing outside this Mac.
#   bash ios/scripts/release-testflight.sh --upload   the same archive signed for the App Store, the key scan,
#                                                     export + upload to App Store Connect, then wait until
#                                                     Apple reads the build back as VALID.
#
# Steps, in order (each stops the release on failure):
#   1 preflight   tools present; for --upload the clean git tree and the four Apple settings below
#   2 project     xcodegen generate (a stale project is never reused)
#   3 archive     Release, generic iOS device, build number + stamp passed on the command line
#   4 stamp       version, build number, bundle id and TrampBuildStamp read back OUT of the archived app
#   5 key scan    scripts/scan-app-for-keys.sh <archive> (written by lane tests-high-risk) must exit 0
#   6 upload      (--upload) xcodebuild -exportArchive with ios/exportOptions.plist (destination: upload)
#   7 read-back   (--upload) ios/scripts/asc-build-status.mjs waits for VALID on the same version + build
#
# Settings for --upload (environment; the key stays in its own file OUTSIDE the repository):
#   TRAMP_TEAM_ID     Apple developer team id (10 characters)
#   ASC_KEY_ID        App Store Connect API key id
#   ASC_ISSUER_ID     App Store Connect issuer id
#   ASC_KEY_PATH      path to the AuthKey_<id>.p8 file, e.g. ~/.tramp-secrets/AuthKey_<id>.p8
# Optional:
#   TRAMP_BUNDLE_ID       default org.tramp.Tramp (must exist as an app in App Store Connect)
#   TRAMP_BUILD_NUMBER    default the UTC time yyyymmddHHMM (each upload needs a higher number)
#   TRAMP_PROFILE_NAME    manual signing with this App Store profile; unset = automatic signing
#   TRAMP_SIGN_IDENTITY   manual signing identity, default "iPhone Distribution"
#   TRAMP_OUT             where the archive and the result file go, default ios/build/release
#   TRAMP_KEY_SCAN        the key scan to run, default scripts/scan-app-for-keys.sh
#   ASC_TIMEOUT_S         read-back time limit in seconds, default 2700
#   TRAMP_KEEP_DERIVED=1  keep the DerivedData folder (deleted by default: the disk is small)
#
# Exit: 0 done · 1 a step failed · 2 Apple marked the build FAILED or INVALID · 124 read-back time limit.
set -euo pipefail

MODE="${1:-}"
case "$MODE" in
  --local|--upload) ;;
  *) echo "usage: bash ios/scripts/release-testflight.sh --local | --upload" >&2; exit 1 ;;
esac

# A sleeping Mac stalls an archive and reads as a hang (docs/DIGEST.md trap 4).
if [ -z "${TRAMP_CAFFEINATED:-}" ] && command -v caffeinate >/dev/null 2>&1; then
  export TRAMP_CAFFEINATED=1
  exec caffeinate -i /bin/bash "$0" "$@"
fi

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
IOS="$REPO/ios"
PB=/usr/libexec/PlistBuddy
say() { printf 'release: %s\n' "$*"; }
die() { printf 'release: FAILED at %s\n' "$*" >&2; exit 1; }

# ---------- 1 preflight ----------
for t in xcodebuild xcodegen node git; do command -v "$t" >/dev/null 2>&1 || die "preflight: $t is missing"; done
[ -x "$PB" ] || die "preflight: $PB is missing"
KEY_SCAN="${TRAMP_KEY_SCAN:-$REPO/scripts/scan-app-for-keys.sh}"
[ -f "$KEY_SCAN" ] || die "preflight: the key scan $KEY_SCAN is absent (lane tests-high-risk writes it); no release without it"
BUNDLE_ID="${TRAMP_BUNDLE_ID:-org.tramp.Tramp}"

MARKETING="$(sed -n 's/^[[:space:]]*MARKETING_VERSION:[[:space:]]*"\{0,1\}\([0-9.]*\)"\{0,1\}[[:space:]]*$/\1/p' "$IOS/project.yml" | head -1)"
[ -n "$MARKETING" ] || die "preflight: MARKETING_VERSION not found in ios/project.yml"
BUILD="${TRAMP_BUILD_NUMBER:-$(date -u +%Y%m%d%H%M)}"
[[ "$BUILD" =~ ^[0-9]+$ ]] || die "preflight: build number '$BUILD' must be digits only"
SHA="$(git -C "$REPO" rev-parse --short=12 HEAD)"
DIRTY=""
[ -z "$(git -C "$REPO" status --porcelain --untracked-files=no)" ] || DIRTY="-dirty"
STAMP="${MARKETING}+${BUILD}.${SHA}${DIRTY}"

if [ "$MODE" = "--upload" ]; then
  [ -z "$DIRTY" ] || die "preflight: the git tree has uncommitted changes; an upload ships committed code only"
  for v in TRAMP_TEAM_ID ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_PATH; do [ -n "${!v:-}" ] || die "preflight: $v is not set"; done
  [ -f "$ASC_KEY_PATH" ] || die "preflight: ASC_KEY_PATH does not name a file"
  KEY_REAL="$(cd "$(dirname "$ASC_KEY_PATH")" && pwd -P)/$(basename "$ASC_KEY_PATH")"
  REPO_REAL="$(cd "$REPO" && pwd -P)"
  case "$KEY_REAL" in "$REPO_REAL"/*) die "preflight: the API key sits inside the repository; move it out (e.g. ~/.tramp-secrets/)";; esac
fi

OUT="${TRAMP_OUT:-$IOS/build/release}"
mkdir -p "$OUT"
DERIVED="$(mktemp -d "${TMPDIR:-/tmp}/tramp-derived.XXXXXX")"
cleanup() { if [ "${TRAMP_KEEP_DERIVED:-}" != "1" ]; then rm -rf "$DERIVED"; fi; }
trap cleanup EXIT
ARCHIVE="$OUT/Tramp-${MARKETING}-${BUILD}.xcarchive"
[ ! -e "$ARCHIVE" ] || die "preflight: $ARCHIVE already exists; choose another build number"
LOG="$OUT/Tramp-${MARKETING}-${BUILD}"
say "mode $MODE · version $MARKETING · build $BUILD · stamp $STAMP · bundle $BUNDLE_ID"

AUTH=()
if [ "$MODE" = "--upload" ]; then
  AUTH=(-allowProvisioningUpdates -authenticationKeyPath "$ASC_KEY_PATH" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")
fi

# ---------- 2 project ----------
( cd "$IOS" && xcodegen generate --quiet ) > "$LOG.xcodegen.log" 2>&1 || { tail -20 "$LOG.xcodegen.log" >&2; die "project: xcodegen generate (log $LOG.xcodegen.log)"; }

# ---------- 3 archive ----------
SETTINGS=(CURRENT_PROJECT_VERSION="$BUILD" TRAMP_BUILD_STAMP="$STAMP" PRODUCT_BUNDLE_IDENTIFIER="$BUNDLE_ID")
if [ "$MODE" = "--local" ]; then
  SETTINGS+=(CODE_SIGNING_ALLOWED=NO)
elif [ -n "${TRAMP_PROFILE_NAME:-}" ]; then
  SETTINGS+=(DEVELOPMENT_TEAM="$TRAMP_TEAM_ID" CODE_SIGN_STYLE=Manual PROVISIONING_PROFILE_SPECIFIER="$TRAMP_PROFILE_NAME" CODE_SIGN_IDENTITY="${TRAMP_SIGN_IDENTITY:-iPhone Distribution}")
else
  SETTINGS+=(DEVELOPMENT_TEAM="$TRAMP_TEAM_ID" CODE_SIGN_STYLE=Automatic)
fi
say "archive: building (log $LOG.archive.log)"
set +e
xcodebuild archive -project "$IOS/Tramp.xcodeproj" -scheme Tramp -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCHIVE" -derivedDataPath "$DERIVED" \
  ${AUTH[@]+"${AUTH[@]}"} "${SETTINGS[@]}" > "$LOG.archive.log" 2>&1
rc=$?
set -e
if [ $rc -ne 0 ]; then grep -E 'error:|\*\* ARCHIVE FAILED' "$LOG.archive.log" | tail -20 >&2; die "archive: xcodebuild exit $rc (log $LOG.archive.log)"; fi

# ---------- 4 stamp read back from the archived app ----------
APP="$ARCHIVE/Products/Applications/Tramp.app"
[ -d "$APP" ] || die "stamp: no Tramp.app inside the archive"
got_version="$("$PB" -c 'Print :CFBundleShortVersionString' "$APP/Info.plist")"
got_build="$("$PB" -c 'Print :CFBundleVersion' "$APP/Info.plist")"
got_stamp="$("$PB" -c 'Print :TrampBuildStamp' "$APP/Info.plist")"
got_bundle="$("$PB" -c 'Print :CFBundleIdentifier' "$APP/Info.plist")"
say "stamp in archive: version $got_version · build $got_build · stamp $got_stamp · bundle $got_bundle"
[ "$got_version" = "$MARKETING" ] && [ "$got_build" = "$BUILD" ] && [ "$got_stamp" = "$STAMP" ] && [ "$got_bundle" = "$BUNDLE_ID" ] \
  || die "stamp: the archived app does not carry the intended version, build, stamp or bundle id"
if [ "$MODE" = "--upload" ]; then
  codesign --verify --strict "$APP" > "$LOG.codesign.log" 2>&1 || { cat "$LOG.codesign.log" >&2; die "stamp: codesign --verify"; }
fi

# ---------- 5 key scan ----------
say "key scan: bash $KEY_SCAN $ARCHIVE"
set +e
bash "$KEY_SCAN" "$ARCHIVE" > "$LOG.keyscan.log" 2>&1
rc=$?
set -e
cat "$LOG.keyscan.log"
[ $rc -eq 0 ] || die "key scan: exit $rc; nothing was uploaded"

RESULT="$OUT/Tramp-${MARKETING}-${BUILD}.result.json"
if [ "$MODE" = "--local" ]; then
  printf '{"mode":"local","version":"%s","build":"%s","stamp":"%s","bundle":"%s","archive":"%s","key_scan":"pass","uploaded":false}\n' \
    "$got_version" "$got_build" "$got_stamp" "$got_bundle" "$ARCHIVE" > "$RESULT"
  say "DONE (local): archive $ARCHIVE · stamp $got_stamp · key scan pass · nothing uploaded"
  exit 0
fi

# ---------- 6 export + upload ----------
OPTS="$DERIVED/exportOptions.plist"
cp "$IOS/exportOptions.plist" "$OPTS"
"$PB" -c "Add :teamID string $TRAMP_TEAM_ID" "$OPTS"
if [ -n "${TRAMP_PROFILE_NAME:-}" ]; then
  "$PB" -c "Set :signingStyle manual" "$OPTS"
  "$PB" -c "Add :signingCertificate string ${TRAMP_SIGN_IDENTITY:-iPhone Distribution}" "$OPTS"
  "$PB" -c "Add :provisioningProfiles dict" "$OPTS"
  "$PB" -c "Add :provisioningProfiles:$BUNDLE_ID string $TRAMP_PROFILE_NAME" "$OPTS"
fi
say "upload: exporting and sending to App Store Connect (log $LOG.upload.log)"
set +e
xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportOptionsPlist "$OPTS" -exportPath "$OUT/export-$BUILD" \
  ${AUTH[@]+"${AUTH[@]}"} > "$LOG.upload.log" 2>&1
rc=$?
set -e
if [ $rc -ne 0 ]; then grep -E 'error:|EXPORT FAILED|Upload failed' "$LOG.upload.log" | tail -20 >&2; die "upload: xcodebuild -exportArchive exit $rc (log $LOG.upload.log)"; fi

# ---------- 7 read-back ----------
say "read-back: waiting for App Store Connect to process $MARKETING ($BUILD)"
set +e
ROW="$(node "$HERE/asc-build-status.mjs" --bundle-id "$BUNDLE_ID" --version "$MARKETING" --build "$BUILD" --timeout-s "${ASC_TIMEOUT_S:-2700}")"
rc=$?
set -e
[ $rc -eq 0 ] || { [ -n "$ROW" ] && echo "$ROW"; say "FAILED at read-back: exit $rc"; exit $rc; }
printf '{"mode":"upload","version":"%s","build":"%s","stamp":"%s","bundle":"%s","archive":"%s","key_scan":"pass","uploaded":true,"app_store_connect":%s}\n' \
  "$got_version" "$got_build" "$got_stamp" "$got_bundle" "$ARCHIVE" "$ROW" > "$RESULT"
say "DONE (upload): App Store Connect reads $MARKETING ($BUILD) as VALID · stamp $got_stamp · result $RESULT"
