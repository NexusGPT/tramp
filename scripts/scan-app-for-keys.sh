#!/usr/bin/env bash
# Searches a built iPhone app for keys (high-risk row "a key visible in the phone app"): 0 hits = exit 0.
#
# Usage: scripts/scan-app-for-keys.sh <Tramp.app | Tramp.ipa | Tramp.xcarchive | any folder or file>
# Exit:  0 = scanned at least one file, no key found
#        1 = a key pattern or a known key value was found (one line per hit: pattern and file, never the key)
#        2 = nothing to scan (missing path, empty folder, unreadable archive): a scan that read nothing is no pass
#
# What it looks for, in every file (binaries included, read as bytes):
#   - key PATTERNS of every service tramp talks to: our platform (nxs_…), MyBanx, Apple push (.p8 private key,
#     APNS key settings), AI models (OpenAI sk-…, Anthropic sk-ant-…, Google AIza…), the mail-sending account
#     (SMTP password settings), file storage (AWS-style access keys), and any PEM private key;
#   - key VALUES: every key setting of server/src/ports/env.ts that is set in THIS shell's environment
#     (NEXUS_API_KEY, SMTP_PASSWORD, READER_MODEL_KEY, APNS_KEY_P8, S3_SECRET_ACCESS_KEY, S3_ACCESS_KEY_ID),
#     searched literally. Run it in the release shell that holds the real values.
set -u

target="${1:-}"
if [ -z "$target" ] || [ ! -e "$target" ]; then
  echo "scan-app-for-keys: nothing to scan: '${target}' does not exist" >&2
  exit 2
fi

work="$(mktemp -d "${TMPDIR:-/tmp}/scan-app-for-keys.XXXXXX")"
trap 'rm -rf "$work"' EXIT

root="$target"
case "$target" in
  *.ipa|*.zip)
    if ! unzip -qq -o "$target" -d "$work/unzipped" >/dev/null 2>&1; then
      echo "scan-app-for-keys: cannot open the archive $target" >&2
      exit 2
    fi
    root="$work/unzipped"
    ;;
esac

files="$work/files.txt"
if [ -d "$root" ]; then
  find "$root" -type f > "$files"
else
  printf '%s\n' "$root" > "$files"
fi
scanned="$(wc -l < "$files" | tr -d ' ')"
if [ "$scanned" -eq 0 ]; then
  echo "scan-app-for-keys: nothing to scan: no file under $target" >&2
  exit 2
fi

# name<TAB>extended regex. Bytes are read as text by grep -a.
patterns="$work/patterns.txt"
cat > "$patterns" <<'EOF'
nexus platform key	nxs_[A-Za-z0-9_-]{16,}
private key (PEM, Apple .p8)	-----BEGIN ([A-Z]+ )?PRIVATE KEY-----
anthropic key	sk-ant-[A-Za-z0-9_-]{20,}
openai key	sk-(proj-)?[A-Za-z0-9_-]{32,}
google key	AIza[0-9A-Za-z_-]{35}
aws-style access key	(AKIA|ASIA)[0-9A-Z]{16}
mybanx secret	[Mm][Yy][Bb][Aa][Nn][Xx][A-Za-z_-]{0,20}([Ss][Ee][Cc][Rr][Ee][Tt]|[Kk][Ee][Yy]|[Tt][Oo][Kk][Ee][Nn])["'= :]+[A-Za-z0-9+/_-]{16,}
key setting with a value	(NEXUS_API_KEY|SMTP_PASSWORD|READER_MODEL_KEY|APNS_KEY_P8|S3_SECRET_ACCESS_KEY|S3_ACCESS_KEY_ID)["']?[ ]*[=:][ ]*["']?[A-Za-z0-9+/_-]{8,}
EOF

hits=0
while IFS= read -r f; do
  while IFS="$(printf '\t')" read -r name regex; do
    if LC_ALL=C grep -a -E -q -e "$regex" "$f" 2>/dev/null; then
      echo "KEY FOUND: $name in ${f#"$root"/}"
      hits=$((hits + 1))
    fi
  done < "$patterns"
  for var in NEXUS_API_KEY SMTP_PASSWORD READER_MODEL_KEY APNS_KEY_P8 S3_SECRET_ACCESS_KEY S3_ACCESS_KEY_ID; do
    # a multi-line value (a .p8 key) is searched by its longest line: grep -F would read each line as a
    # pattern, and an empty line matches every file
    value="$(printf '%s\n' "${!var:-}" | awk '{ if (length($0) > length(m)) m = $0 } END { print m }')"
    [ "${#value}" -ge 8 ] || continue
    if LC_ALL=C grep -a -F -q -e "$value" "$f" 2>/dev/null; then
      echo "KEY FOUND: the value of $var in ${f#"$root"/}"
      hits=$((hits + 1))
    fi
  done
done < "$files"

echo "scan-app-for-keys: scanned $scanned files of $target, $hits hits"
[ "$hits" -eq 0 ] || exit 1
exit 0
