#!/bin/bash
# MongoDB 암호화 백업 스크립트
#
# - mongodump → gzip 압축 → GPG 대칭 암호화 (AES-256 + 인증)
# - 매일 03:00 KST (= 18:00 UTC) 실행
# - 7일 보관, 자동 정리
#
# 키 파일: /etc/mongodb-backup.key (32바이트 base64, 권한 400)
# 출력 파일: /var/backups/mongodb/userdb_YYYYMMDD_HHMMSS.gz.gpg

set -e

# ─── 설정 ───
BACKUP_DIR="/var/backups/mongodb"
DB_NAME="userdb"
KEY_FILE="/etc/mongodb-backup.key"
RETENTION_COUNT=7
METRICS_DIR="${NODE_EXPORTER_TEXTFILE_DIR:-/var/lib/node_exporter/textfile_collector}"

# 서비스의 root 전용 EnvironmentFile에서 주입한다. 접속 정보는 소스에 기록하지 않는다.
: "${MONGODB_URI:?MONGODB_URI must be set in /etc/fluction/mongodb-backup.env}"

# ─── 키 확인 ───
if [ ! -f "$KEY_FILE" ]; then
    echo "[backup] ERROR: Key file not found: $KEY_FILE"
    echo "[backup] Generate with:"
    echo "  sudo bash -c 'openssl rand -base64 32 > $KEY_FILE'"
    echo "  sudo chmod 400 $KEY_FILE"
    exit 1
fi

# 키 파일 권한 검증 (400만 허용)
KEY_PERMS=$(stat -c "%a" "$KEY_FILE")
if [ "$KEY_PERMS" != "400" ]; then
    echo "[backup] ERROR: Key file permissions must be 400 (got $KEY_PERMS)"
    echo "[backup] Fix with: sudo chmod 400 $KEY_FILE"
    exit 1
fi

# ─── 디렉토리 준비 ───
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

# ─── 백업 파일명 ───
TIMESTAMP=$(date -u +"%Y%m%d_%H%M%S")
BACKUP_FILE="$BACKUP_DIR/${DB_NAME}_${TIMESTAMP}.gz.gpg"
TEMP_FILE="$(mktemp)"
trap "rm -f $TEMP_FILE" EXIT

echo "[backup] Starting at $(date -u +"%Y-%m-%d %H:%M:%S UTC")"
echo "[backup] Target: $BACKUP_FILE"

# ─── 1단계: mongodump → gzip 압축 ───
mongodump \
    --uri="$MONGODB_URI" \
    --gzip \
    --archive="$TEMP_FILE" \
    --quiet

if [ ! -s "$TEMP_FILE" ]; then
    echo "[backup] ERROR: mongodump produced empty file"
    exit 1
fi

# ─── 2단계: GPG 대칭 암호화 (AES-256) ───
# --batch --yes: 비대화형
# --passphrase-file: 키 파일 사용
# --cipher-algo AES256: AES-256
# --s2k-mode 3 --s2k-count 65011712: 키 강화 (PBKDF2 유사)
# --s2k-digest-algo SHA512: 키 유도 해시
gpg \
    --batch --yes \
    --symmetric \
    --cipher-algo AES256 \
    --s2k-mode 3 \
    --s2k-count 65011712 \
    --s2k-digest-algo SHA512 \
    --passphrase-file "$KEY_FILE" \
    --output "$BACKUP_FILE" \
    "$TEMP_FILE"

if [ ! -s "$BACKUP_FILE" ]; then
    echo "[backup] ERROR: Encryption failed"
    exit 1
fi

chmod 600 "$BACKUP_FILE"

# ─── 결과 ───
SIZE=$(du -h "$BACKUP_FILE" | cut -f1)
echo "[backup] Success: ${SIZE}"

# ─── 최신 백업을 정확히 7개만 보관 ───
DELETED=0
INDEX=0
while IFS= read -r -d '' EXISTING_BACKUP; do
    INDEX=$((INDEX + 1))
    if [ "$INDEX" -gt "$RETENTION_COUNT" ]; then
        rm -f -- "$EXISTING_BACKUP"
        DELETED=$((DELETED + 1))
    fi
done < <(
    find "$BACKUP_DIR" -maxdepth 1 -type f -name "${DB_NAME}_*.gz.gpg" -printf '%T@ %p\0' |
        sort -z -nr |
        cut -z -d ' ' -f 2-
)
if [ "$DELETED" -gt 0 ]; then
    echo "[backup] Deleted $DELETED old backup(s); keeping latest ${RETENTION_COUNT}"
fi

# ─── node_exporter textfile collector 메트릭 ───
if [ -d "$METRICS_DIR" ] && [ -w "$METRICS_DIR" ]; then
    METRICS_TEMP="$(mktemp "${METRICS_DIR}/mongodb_backup.prom.XXXXXX")"
    BACKUP_BYTES=$(stat -c '%s' "$BACKUP_FILE")
    BACKUP_COUNT=$(find "$BACKUP_DIR" -maxdepth 1 -type f -name "${DB_NAME}_*.gz.gpg" | wc -l)
    {
        echo '# HELP fluction_mongodb_backup_last_success_timestamp_seconds Last successful MongoDB backup Unix timestamp.'
        echo '# TYPE fluction_mongodb_backup_last_success_timestamp_seconds gauge'
        echo "fluction_mongodb_backup_last_success_timestamp_seconds $(date +%s)"
        echo '# HELP fluction_mongodb_backup_last_size_bytes Size of the latest encrypted MongoDB backup.'
        echo '# TYPE fluction_mongodb_backup_last_size_bytes gauge'
        echo "fluction_mongodb_backup_last_size_bytes ${BACKUP_BYTES}"
        echo '# HELP fluction_mongodb_backup_files Number of retained encrypted MongoDB backups.'
        echo '# TYPE fluction_mongodb_backup_files gauge'
        echo "fluction_mongodb_backup_files ${BACKUP_COUNT}"
    } > "$METRICS_TEMP"
    chmod 644 "$METRICS_TEMP"
    mv -f "$METRICS_TEMP" "${METRICS_DIR}/mongodb_backup.prom"
fi

# ─── 현재 백업 ───
echo "[backup] Current backups:"
ls -lh "$BACKUP_DIR"/${DB_NAME}_*.gz.gpg 2>/dev/null | awk '{print "  " $NF " (" $5 ")"}' || echo "  (none)"

echo "[backup] Done"
