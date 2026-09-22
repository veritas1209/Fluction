#!/usr/bin/env bash
set -euo pipefail

: "${SSHPASS:?Set SSHPASS for the approved Web bastion credential}"

sshpass -e ssh -T \
  -o StrictHostKeyChecking=no \
  -o ConnectTimeout=8 \
  ubuntu@100.111.72.3 '
    set -eu
    printf "PHASE2_REMOTE_BEGIN\n"
    printf "LB_STATUS\n"
    lb_token="$(sudo -n sed -n "s/^LB_SHARED_TOKEN=//p" /etc/fluction/web.env | tail -n 1)"
    test -n "$lb_token"
    curl -fsS -H "X-LB-Token: $lb_token" http://172.141.0.208:8000/status
    unset lb_token
    for port in 8188 8189; do
      printf "\nCOMFY_%s_SYSTEM\n" "$port"
      curl -fsS "http://172.141.0.201:${port}/system_stats"
      printf "\nCOMFY_%s_QUEUE\n" "$port"
      curl -fsS "http://172.141.0.201:${port}/queue"
      printf "\nCOMFY_%s_LORA_NODE\n" "$port"
      curl -fsS "http://172.141.0.201:${port}/object_info/LoraLoaderModelOnly"
      printf "\nCOMFY_%s_LORAS\n" "$port"
      curl -fsS "http://172.141.0.201:${port}/models/loras"
    done
    printf "\nGPU_SSH_CHECK\n"
    ssh -T -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=8 user@172.141.0.201 "
      set -eu
      printf \"GPU_SSH_OK\\n\"
      df -h /data/ComfyUI/models/loras
      target=/data/ComfyUI/models/loras/Flux_2-Turbo-LoRA_comfyui.safetensors
      if test -e \"\$target\"; then
        stat -c \"TARGET_PRESENT size=%s mode=%a owner=%U:%G path=%n\" \"\$target\"
        sha256sum \"\$target\"
      else
        printf \"TARGET_ABSENT %s\\n\" \"\$target\"
      fi
    "
    printf "GPU_HOSTKEY_FINGERPRINT\n"
    ssh-keygen -F 172.141.0.201 2>/dev/null | ssh-keygen -lf -
    printf "PHASE2_REMOTE_COMPLETE\n"
  '
