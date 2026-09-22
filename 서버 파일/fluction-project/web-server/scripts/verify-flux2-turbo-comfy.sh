#!/usr/bin/env bash
set -euo pipefail

: "${SSHPASS:?Set SSHPASS for the approved Web bastion credential}"
readonly expected='Flux_2-Turbo-LoRA_comfyui.safetensors'

sshpass -e ssh -T \
  -o StrictHostKeyChecking=no \
  -o ConnectTimeout=8 \
  ubuntu@100.111.72.3 "
    set -eu
    for port in 8188 8189; do
      queue=\"\$(curl -fsS http://172.141.0.201:\${port}/queue)\"
      case \"\$queue\" in
        *'\"queue_running\": []'*'\"queue_pending\": []'*) ;;
        *) printf 'COMFY_%s_BUSY\\n' \"\$port\" >&2; exit 1 ;;
      esac
      models=\"\$(curl -fsS http://172.141.0.201:\${port}/models/loras)\"
      case \"\$models\" in
        *'\"$expected\"'*) printf 'COMFY_%s_READY lora=%s running=0 pending=0\\n' \"\$port\" '$expected' ;;
        *) printf 'COMFY_%s_MISSING_LORA\\n' \"\$port\" >&2; exit 1 ;;
      esac
    done
    printf 'COMFY_TURBO_VERIFY_COMPLETE\\n'
  "
