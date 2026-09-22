#!/bin/bash
# ComfyUI 결과와 Fluction img2img 임시 입력을 1시간 뒤 자동 삭제한다.
# 로그는 systemd journal로 수집한다.

set -u

OUTPUT_DIR="/data/ComfyUI/output"
INPUT_DIR="/data/ComfyUI/input/fluction"
RETENTION_MINUTES=60

cleanup_dir() {
    local target_dir="$1"
    local label="$2"

    if [ ! -d "$target_dir" ]; then
        echo "[cleanup] Directory not found: $target_dir"
        return
    fi

    local delete_count
    delete_count=$(find "$target_dir" -type f \
        \( -name "*.png" -o -name "*.jpg" -o -name "*.jpeg" -o -name "*.webp" \) \
        -mmin +"$RETENTION_MINUTES" | wc -l)

    if [ "$delete_count" -gt 0 ]; then
        find "$target_dir" -type f \
            \( -name "*.png" -o -name "*.jpg" -o -name "*.jpeg" -o -name "*.webp" \) \
            -mmin +"$RETENTION_MINUTES" -delete
        find "$target_dir" -mindepth 1 -type d -empty -delete
        echo "[cleanup] Deleted $delete_count old $label image(s)"
    else
        echo "[cleanup] No old $label images to delete"
    fi
}

cleanup_dir "$OUTPUT_DIR" "output"
cleanup_dir "$INPUT_DIR" "input"
