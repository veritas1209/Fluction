#!/usr/bin/env bash
set -euo pipefail

readonly lora_dir=/data/ComfyUI/models/loras
readonly filename=Flux_2-Turbo-LoRA_comfyui.safetensors
readonly target="$lora_dir/$filename"
readonly expected_sha256=011487390b8020baf22a9d543930c90d74a4809b7241bee6b0622777b17b413b
readonly source_url='https://huggingface.co/fal/FLUX.2-dev-Turbo/resolve/main/comfy/Flux_2-Turbo-LoRA_comfyui.safetensors?download=true'
readonly temp="$lora_dir/.${filename}.part.$(date -u +%Y%m%dT%H%M%SZ).$$"

for port in 8188 8189; do
  queue_json="$(curl --fail --show-error --silent "http://127.0.0.1:${port}/queue")"
  printf 'COMFY_%s_QUEUE %s\n' "$port" "$queue_json"
  if [[ "$queue_json" != *'"queue_running": []'* || "$queue_json" != *'"queue_pending": []'* ]]; then
    printf 'Refusing install check while Comfy %s is busy\n' "$port" >&2
    exit 1
  fi
done

readonly available_bytes="$(df -B1 --output=avail "$lora_dir" | tail -n 1 | tr -d ' ')"
printf 'AVAILABLE_BYTES %s\n' "$available_bytes"
if (( available_bytes < 5000000000 )); then
  printf 'Insufficient free space for guarded download\n' >&2
  exit 1
fi

case "$(realpath -m -- "$target")" in
  "$lora_dir"/*) ;;
  *) printf 'Refusing target outside LoRA directory: %s\n' "$target" >&2; exit 1 ;;
esac
case "$(realpath -m -- "$temp")" in
  "$lora_dir"/*) ;;
  *) printf 'Refusing temp outside LoRA directory: %s\n' "$temp" >&2; exit 1 ;;
esac

test -d "$lora_dir"
test -w "$lora_dir"
if test -e "$target"; then
  printf 'Refusing to overwrite existing target: %s\n' "$target" >&2
  exit 1
fi
if test -e "$temp"; then
  printf 'Refusing to reuse existing temp: %s\n' "$temp" >&2
  exit 1
fi

cleanup() {
  rm -f -- "$temp"
}
trap cleanup EXIT INT TERM

printf 'DOWNLOAD_BEGIN target=%s\n' "$target"
curl --fail --location --show-error --silent \
  --retry 5 --retry-delay 2 --retry-all-errors \
  --output "$temp" \
  "$source_url"

readonly size="$(stat -c %s -- "$temp")"
if (( size < 2500000000 || size > 3000000000 )); then
  printf 'Unexpected download size: %s bytes\n' "$size" >&2
  exit 1
fi

readonly actual_sha256="$(sha256sum -- "$temp" | cut -d' ' -f1)"
if [[ "$actual_sha256" != "$expected_sha256" ]]; then
  printf 'SHA-256 mismatch: expected=%s actual=%s\n' "$expected_sha256" "$actual_sha256" >&2
  exit 1
fi

chmod 0644 "$temp"
# Hard-link creation fails with EEXIST, so the final path is never overwritten.
ln -- "$temp" "$target"
rm -f -- "$temp"
trap - EXIT INT TERM

printf 'INSTALL_COMPLETE size=%s sha256=%s target=%s\n' \
  "$(stat -c %s -- "$target")" \
  "$(sha256sum -- "$target" | cut -d' ' -f1)" \
  "$target"
