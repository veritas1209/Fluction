#!/usr/bin/env bash
set -Eeuo pipefail

LIVE=/home/ubuntu/lb
STAGE=/home/ubuntu/lb-stage-credits-20260908T1608KST
DB=/var/lib/fluction-lb/broker.db
PYTHON=/home/ubuntu/lb/venv/bin/python
SERVICE=lb
READY_MARKER=/run/fluction-lb-credit-ready
CUTOVER_ARMED=0
CUTOVER_BACKUP=''

declare -A BASELINE=(
  [main.py]=b8e83cfc9926caabb032777ce923fd063b54cad2e10b6eeee5437e4b2868ff49
  [broker.py]=095181efd06e0cd4abaa1ef0428abf68a41aac668ff8c88593dcb9084738bb7f
  [test_main.py]=41eee2cfb0ab4814d2365128ee80a850ac5ba84eb0cdcdad10027be9853b32fa
  [test_broker.py]=33baf3b20ea2c71f4d38f1c046fcf8644d0f6c1bdb2c5ea1fbb58a92f58eb0a2
)
declare -A RELEASE=(
  [main.py]=181dbfa24bacdb089559cd9455ee6db84821da09e07889a441687c4ca26d4204
  [broker.py]=826c95da41ca1adf61a43e69043a23273c296afa04697c436426d36c069f3942
  [test_main.py]=ed4f62be8c0a2e8cab70c46816791ba693ccd853b52d0065e78c5b28b795e788
  [test_broker.py]=19b0dbf2663fa233b3f7de9ec67ece305631c3463bab4f667c5c56d9142f6091
)
FILES=(main.py broker.py test_main.py test_broker.py)

die() { echo "ERROR: $*" >&2; exit 1; }
hash_of() { sha256sum -- "$1" | awk '{print $1}'; }
assert_hashes() {
  local root=$1 map_name=$2 file actual expected
  declare -n expected_map=$map_name
  for file in "${FILES[@]}"; do
    [[ -f "$root/$file" ]] || die "missing $root/$file"
    actual=$(hash_of "$root/$file")
    expected=${expected_map[$file]}
    [[ "$actual" == "$expected" ]] || die "hash mismatch: $root/$file"
  done
}
wait_healthy() {
  local attempt
  for attempt in {1..30}; do
    if curl --fail --silent --max-time 2 http://127.0.0.1:8000/healthz >/dev/null; then
      systemctl is-active --quiet "$SERVICE"
      return
    fi
    sleep 1
  done
  return 1
}
install_from() {
  local source=$1 file
  for file in "${FILES[@]}"; do
    install -o ubuntu -g ubuntu -m 0644 -- "$source/$file" "$LIVE/$file"
  done
}
assert_drained() {
  "$PYTHON" - "$DB" <<'PY'
import sqlite3
import sys

db = sys.argv[1]
connection = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
active = connection.execute(
    "SELECT COUNT(*) FROM jobs WHERE state IN ('queued', 'running')"
).fetchone()[0]
connection.close()
if active:
    raise SystemExit(f"LB is not drained: {active} queued/running jobs")
PY
}
verify_live_schema() {
  "$PYTHON" - "$DB" <<'PY'
import sqlite3
import sys

connection = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
columns = {row[1] for row in connection.execute("PRAGMA table_info(jobs)")}
required = {"request_key", "request_fingerprint"}
if not required.issubset(columns):
    raise SystemExit(f"missing idempotency columns: {sorted(required - columns)}")
indexes = {row[1]: row for row in connection.execute("PRAGMA index_list(jobs)")}
index = indexes.get("idx_jobs_request_key")
if not index or index[2] != 1 or index[4] != 1:
    raise SystemExit("idx_jobs_request_key must be a unique partial index")
indexed_columns = [row[2] for row in connection.execute("PRAGMA index_info(idx_jobs_request_key)")]
if indexed_columns != ["request_key"]:
    raise SystemExit(f"unexpected request-key index columns: {indexed_columns}")
if connection.execute("PRAGMA quick_check").fetchone()[0] != "ok":
    raise SystemExit("SQLite quick_check failed")
connection.close()
PY
}
write_ready_marker() {
  local temporary="${READY_MARKER}.$$"
  printf 'main.py=%s\nbroker.py=%s\nutc=%s\n' \
    "${RELEASE[main.py]}" "${RELEASE[broker.py]}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$temporary"
  chmod 0644 "$temporary"
  mv -f -- "$temporary" "$READY_MARKER"
}
test_stage() {
  local test_root
  test_root=$(mktemp -d /tmp/fluction-lb-credit-cutover.XXXXXX)
  [[ "$test_root" == /tmp/fluction-lb-credit-cutover.* ]] || die "unsafe test path"
  (
    trap 'rm -rf -- "$test_root"' EXIT
    export BROKER_PATH="$test_root/broker.db"
    export ASSET_DIR="$test_root/assets"
    export GPU_SERVERS=""
    [[ "$BROKER_PATH" != "$DB" ]] || exit 91
    mkdir -p "$ASSET_DIR"
    cd "$STAGE"
    "$PYTHON" -m unittest -v test_broker.py test_main.py
  )
}
backup_sources() {
  local backup=$1 file
  for file in "${FILES[@]}"; do
    cp --preserve=mode,ownership,timestamps -- "$LIVE/$file" "$backup/$file"
  done
}
rollback_on_exit() {
  local status=$?
  if [[ "$CUTOVER_ARMED" -eq 1 && "$status" -ne 0 ]]; then
    CUTOVER_ARMED=0
    set +e
    echo "Cutover failed; restoring source files from $CUTOVER_BACKUP" >&2
    rm -f -- "$READY_MARKER"
    systemctl stop "$SERVICE"
    install_from "$CUTOVER_BACKUP"
    systemctl start "$SERVICE"
    if wait_healthy; then
      echo "Automatic source rollback completed" >&2
    else
      echo "CRITICAL: automatic source rollback health failed" >&2
    fi
  fi
  exit "$status"
}
trap rollback_on_exit EXIT
rollback() {
  local backup=$1 resolved
  [[ "${EUID:-999}" -eq 0 ]] || die "run as root"
  [[ "$backup" =~ ^/home/ubuntu/lb-backup-credits-[0-9]{8}T[0-9]{6}Z$ ]] || die "invalid backup path"
  [[ -d "$backup" ]] || die "backup not found"
  resolved=$(realpath -e -- "$backup")
  [[ "$resolved" == "$backup" ]] || die "backup path must be canonical"
  for file in "${FILES[@]}"; do [[ -f "$backup/$file" ]] || die "incomplete backup"; done
  (cd "$backup" && sha256sum -c -- source.sha256)
  rm -f -- "$READY_MARKER"
  systemctl stop "$SERVICE"
  install_from "$backup"
  systemctl start "$SERVICE"
  wait_healthy || die "rollback service health failed"
  echo "Rollback completed from $backup"
}
cutover() {
  [[ "${EUID:-999}" -eq 0 ]] || die "run as root"
  [[ "$(realpath "$LIVE")" == "$LIVE" ]] || die "unexpected live path"
  [[ "$(realpath "$STAGE")" == "$STAGE" ]] || die "unexpected stage path"
  assert_hashes "$LIVE" BASELINE
  assert_hashes "$STAGE" RELEASE
  systemctl is-active --quiet "$SERVICE" || die "service is not active"
  assert_drained
  test_stage

  local backup="/home/ubuntu/lb-backup-credits-$(date -u +%Y%m%dT%H%M%SZ)"
  [[ ! -e "$backup" ]] || die "backup already exists"
  install -d -o ubuntu -g ubuntu -m 0750 "$backup"
  backup_sources "$backup"
  (cd "$backup" && sha256sum -- "${FILES[@]}" > source.sha256)
  "$PYTHON" - "$DB" "$backup/broker.db.pre-cutover" <<'PY'
import sqlite3
import sys

source = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
target = sqlite3.connect(sys.argv[2])
source.backup(target)
target.close()
source.close()
PY
  chown ubuntu:ubuntu "$backup/broker.db.pre-cutover"
  chmod 0640 "$backup/broker.db.pre-cutover"

  CUTOVER_BACKUP=$backup
  CUTOVER_ARMED=1
  rm -f -- "$READY_MARKER"
  systemctl stop "$SERVICE"
  install_from "$STAGE"
  systemctl start "$SERVICE"
  wait_healthy
  assert_hashes "$LIVE" RELEASE
  verify_live_schema
  write_ready_marker
  CUTOVER_ARMED=0
  echo "Cutover completed; source rollback directory: $backup"
  echo "The SQLite backup is forensic only and is not restored automatically."
}

case "${1:-}" in
  cutover) cutover ;;
  rollback) [[ $# -eq 2 ]] || die "usage: $0 rollback BACKUP_DIR"; rollback "$2" ;;
  *) die "usage: $0 {cutover|rollback BACKUP_DIR}" ;;
esac
