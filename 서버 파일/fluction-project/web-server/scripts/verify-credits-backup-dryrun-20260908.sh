#!/usr/bin/env bash
set -euo pipefail

# Run only on the DB host after the separately approved backup service creates
# one fresh encrypted artifact. Decrypted bytes stay in the pipe.

test "$(id -u)" -eq 0 || { echo 'CREDIT_BACKUP_VERIFY_ERROR must run as root' >&2; exit 1; }
test "${CREDITS_BACKUP_VERIFY_CONFIRM:-}" = VERIFY_ENCRYPTED_BACKUP_DRYRUN_20260908 \
  || { echo 'CREDIT_BACKUP_VERIFY_ERROR exact confirmation required' >&2; exit 1; }

readonly BACKUP_FILE=${1:?encrypted backup path required}
readonly EXPECTED_SHA256=${2:?expected backup SHA-256 required}
readonly EXPECTED_DB=${3:?expected database name required}
readonly EXPECTED_USERS_COUNT=${4:?expected backup-time users count required}
readonly ENV_FILE=${CREDITS_BACKUP_ENV_FILE:?protected backup environment path required}
readonly MAX_AGE_SECONDS=${CREDITS_BACKUP_MAX_AGE_SECONDS:-3600}

[[ "$EXPECTED_SHA256" =~ ^[0-9a-f]{64}$ ]] || { echo 'CREDIT_BACKUP_VERIFY_ERROR invalid checksum' >&2; exit 1; }
[[ "$EXPECTED_DB" =~ ^[A-Za-z0-9_-]{1,63}$ ]] || { echo 'CREDIT_BACKUP_VERIFY_ERROR invalid expected database' >&2; exit 1; }
[[ "$EXPECTED_USERS_COUNT" =~ ^[0-9]+$ ]] || { echo 'CREDIT_BACKUP_VERIFY_ERROR invalid expected users count' >&2; exit 1; }
[[ "$MAX_AGE_SECONDS" =~ ^[0-9]+$ ]] || { echo 'CREDIT_BACKUP_VERIFY_ERROR invalid max age' >&2; exit 1; }

backup_real=$(realpath -e -- "$BACKUP_FILE")
env_real=$(realpath -e -- "$ENV_FILE")
[[ "$backup_real" == /var/backups/mongodb/*.gpg ]] || { echo 'CREDIT_BACKUP_VERIFY_ERROR backup path/suffix rejected' >&2; exit 1; }
[[ "$env_real" == /etc/fluction/* ]] || { echo 'CREDIT_BACKUP_VERIFY_ERROR environment path rejected' >&2; exit 1; }
test -f "$backup_real" && test -s "$backup_real" || { echo 'CREDIT_BACKUP_VERIFY_ERROR backup empty' >&2; exit 1; }
test "$(stat -c %u "$backup_real")" -eq 0 && test "$(stat -c %a "$backup_real")" = 600 \
  || { echo 'CREDIT_BACKUP_VERIFY_ERROR backup ownership/mode rejected' >&2; exit 1; }
test "$(stat -c %u "$env_real")" -eq 0 && test "$(stat -c %a "$env_real")" = 600 \
  || { echo 'CREDIT_BACKUP_VERIFY_ERROR environment ownership/mode rejected' >&2; exit 1; }
age=$(( $(date +%s) - $(stat -c %Y "$backup_real") ))
test "$age" -ge 0 && test "$age" -le "$MAX_AGE_SECONDS" \
  || { echo 'CREDIT_BACKUP_VERIFY_ERROR backup is not fresh' >&2; exit 1; }
actual_sha256=$(sha256sum "$backup_real" | awk '{print $1}')
test "$actual_sha256" = "$EXPECTED_SHA256" || { echo 'CREDIT_BACKUP_VERIFY_ERROR checksum mismatch' >&2; exit 1; }

set -a
# shellcheck disable=SC1090 -- exact root-owned file is validated above.
source "$env_real"
set +a
: "${MONGODB_URI:?protected environment must define MONGODB_URI}"
: "${KEY_FILE:?protected environment must define KEY_FILE}"
key_real=$(realpath -e -- "$KEY_FILE")
key_mode=$(stat -c %a "$key_real")
if [[ "$key_real" == /etc/fluction/* ]]; then
  test "$key_mode" = 600 || { echo 'CREDIT_BACKUP_VERIFY_ERROR key mode rejected' >&2; exit 1; }
elif [[ "$key_real" == /etc/mongodb-backup.key ]]; then
  test "$key_mode" = 400 || { echo 'CREDIT_BACKUP_VERIFY_ERROR legacy key mode rejected' >&2; exit 1; }
else
  echo 'CREDIT_BACKUP_VERIFY_ERROR key path rejected' >&2
  exit 1
fi
test "$(stat -c %u "$key_real")" -eq 0 \
  || { echo 'CREDIT_BACKUP_VERIFY_ERROR key ownership rejected' >&2; exit 1; }

python3 - "$EXPECTED_DB" <<'PY'
import os
import sys
from urllib.parse import unquote, urlsplit

expected = sys.argv[1]
uri = os.environ.get('MONGODB_URI', '')
scheme = ''
database = ''
try:
    parsed = urlsplit(uri)
    scheme = parsed.scheme
    database = unquote(parsed.path.removeprefix('/'))
except Exception:
    pass
if scheme not in {'mongodb', 'mongodb+srv'} or database != expected:
    raise SystemExit('CREDIT_BACKUP_VERIFY_ERROR Mongo namespace mismatch')
PY

work=$(mktemp -d /tmp/fluction-credit-backup-dryrun.XXXXXX)
[[ "$work" == /tmp/fluction-credit-backup-dryrun.* ]] \
  || { echo 'CREDIT_BACKUP_VERIFY_ERROR unsafe temporary path' >&2; exit 1; }
trap 'rm -rf -- "$work"' EXIT

set +e
gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$key_real" --decrypt "$backup_real" \
  2> "$work/gpg-integrity.err" | gzip -t 2> "$work/gzip-integrity.err"
integrity_status=("${PIPESTATUS[@]}")
set -e
test "${integrity_status[0]}" -eq 0 && test "${integrity_status[1]}" -eq 0 \
  || { echo 'CREDIT_BACKUP_VERIFY_ERROR full stream integrity failed' >&2; exit 1; }

set +e
gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$key_real" --decrypt "$backup_real" \
  2> "$work/gpg-dryrun.err" \
  | mongorestore --uri "$MONGODB_URI" --archive --gzip --dryRun --verbose \
      --nsInclude "${EXPECTED_DB}.*" 2> "$work/mongorestore.err"
dryrun_status=("${PIPESTATUS[@]}")
set -e
test "${dryrun_status[1]}" -eq 0 \
  || { echo 'CREDIT_BACKUP_VERIFY_ERROR mongorestore dry-run failed' >&2; exit 1; }
grep -Fq -- "archive prelude \`${EXPECTED_DB}.users\`" "$work/mongorestore.err" \
  || { echo 'CREDIT_BACKUP_VERIFY_ERROR users namespace prelude missing' >&2; exit 1; }
grep -Fq -- "found collection \`${EXPECTED_DB}.users\` bson" "$work/mongorestore.err" \
  || { echo 'CREDIT_BACKUP_VERIFY_ERROR users BSON metadata missing' >&2; exit 1; }
if test "${dryrun_status[0]}" -ne 0; then
  test "${dryrun_status[0]}" -eq 2 \
    || { echo 'CREDIT_BACKUP_VERIFY_ERROR unexpected GPG dry-run status' >&2; exit 1; }
  test "$(wc -l < "$work/gpg-dryrun.err")" -eq 2 \
    || { echo 'CREDIT_BACKUP_VERIFY_ERROR unexpected GPG dry-run diagnostic count' >&2; exit 1; }
  grep -Fxq -- "gpg: error writing to '-': Broken pipe" "$work/gpg-dryrun.err" \
    || { echo 'CREDIT_BACKUP_VERIFY_ERROR expected GPG broken pipe missing' >&2; exit 1; }
  grep -Fxq -- 'gpg: handle plaintext failed: Broken pipe' "$work/gpg-dryrun.err" \
    || { echo 'CREDIT_BACKUP_VERIFY_ERROR unexpected GPG dry-run failure' >&2; exit 1; }
fi

after_sha256=$(sha256sum "$backup_real" | awk '{print $1}')
test "$after_sha256" = "$actual_sha256" \
  || { echo 'CREDIT_BACKUP_VERIFY_ERROR artifact changed during verification' >&2; exit 1; }
printf 'CREDIT_BACKUP_DRYRUN_OK backup_id=%s sha256=%s expected_users=%s users_namespace=yes full_stream_integrity=yes mongorestore_dryrun=yes plaintext_persisted=no\n' \
  "$(basename -- "$backup_real")" "$actual_sha256" "$EXPECTED_USERS_COUNT"
