#!/bin/bash
# /data/ComfyUI/output 에서 1시간 이상 된 PNG 자동 삭제
# 로그는 systemd journal로 자동 수집됨

OUTPUT_DIR="/data/ComfyUI/output"
RETENTION_MINUTES=60

if [ ! -d "$OUTPUT_DIR" ]; then
    echo "[cleanup] Directory not found: $OUTPUT_DIR"
    exit 1
fi

# 삭제 전 카운트
DELETE_COUNT=$(find "$OUTPUT_DIR" -maxdepth 1 -name "*.png" -mmin +${RETENTION_MINUTES} | wc -l)

if [ "$DELETE_COUNT" -gt 0 ]; then
    find "$OUTPUT_DIR" -maxdepth 1 -name "*.png" -mmin +${RETENTION_MINUTES} -delete
    echo "[cleanup] Deleted $DELETE_COUNT image(s) older than ${RETENTION_MINUTES} minutes"
else
    echo "[cleanup] No old images to delete"
fi
