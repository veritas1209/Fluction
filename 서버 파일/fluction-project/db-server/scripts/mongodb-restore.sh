#!/bin/bash
# MongoDB 백업 복원 스크립트
#
# 사용법:
#   sudo mongodb-restore.sh <백업파일.gz.gpg>
#
# 또는 인자 없이 실행하면 가장 최근 백업 사용
# 옵션:
#   --drop : 기존 컬렉션 삭제 후 복원 (주의!)

set -e

BACKUP_DIR="/var/backups/mongodb"
DB_NAME="userdb"
KEY_FILE="/etc/mongodb-backup.key"

if [ -f /etc/fluction/mongodb-backup.env ]; then
    # shellcheck disable=SC1091
    source /etc/fluction/mongodb-backup.env
fi
: "${MONGODB_URI:?MONGODB_URI must be set in /etc/fluction/mongodb-backup.env}"

# ─── 인자 처리 ───
DROP_FLAG=""
BACKUP_FILE=""

for arg in "$@"; do
    case "$arg" in
        --drop)
            DROP_FLAG="--drop"
            ;;
        *.gz.gpg|*.gpg)
            BACKUP_FILE="$arg"
            ;;
        *)
            echo "Unknown argument: $arg"
            echo "Usage: $0 [backup_file.gz.gpg] [--drop]"
            exit 1
            ;;
    esac
done

# 인자 없으면 최신 백업 사용
if [ -z "$BACKUP_FILE" ]; then
    BACKUP_FILE=$(ls -t "$BACKUP_DIR"/${DB_NAME}_*.gz.gpg 2>/dev/null | head -1)
    if [ -z "$BACKUP_FILE" ]; then
        echo "[restore] ERROR: No backup files found in $BACKUP_DIR"
        exit 1
    fi
    echo "[restore] No file specified, using latest: $BACKUP_FILE"
fi

if [ ! -f "$BACKUP_FILE" ]; then
    echo "[restore] ERROR: File not found: $BACKUP_FILE"
    exit 1
fi

if [ ! -f "$KEY_FILE" ]; then
    echo "[restore] ERROR: Key file not found: $KEY_FILE"
    exit 1
fi

# ─── 확인 ───
echo "[restore] Backup file: $BACKUP_FILE"
echo "[restore] Target DB:   $DB_NAME"
if [ -n "$DROP_FLAG" ]; then
    echo "[restore] Mode:        DROP existing collections (DESTRUCTIVE)"
else
    echo "[restore] Mode:        Merge (insert/update only)"
fi
echo ""
read -p "[restore] Continue? (yes/N): " CONFIRM
if [ "$CONFIRM" != "yes" ]; then
    echo "[restore] Aborted"
    exit 0
fi

# ─── 임시 파일 ───
TEMP_FILE="$(mktemp)"
trap "rm -f $TEMP_FILE" EXIT

# ─── 1단계: 복호화 ───
echo "[restore] Decrypting..."
gpg \
    --batch --yes \
    --decrypt \
    --passphrase-file "$KEY_FILE" \
    --output "$TEMP_FILE" \
    "$BACKUP_FILE" 2>/dev/null

if [ ! -s "$TEMP_FILE" ]; then
    echo "[restore] ERROR: Decryption failed (wrong key or corrupted file)"
    exit 1
fi

# ─── 2단계: mongorestore ───
echo "[restore] Restoring to MongoDB..."
mongorestore \
    --uri="$MONGODB_URI" \
    --gzip \
    --archive="$TEMP_FILE" \
    $DROP_FLAG \
    --quiet

echo "[restore] Done"
