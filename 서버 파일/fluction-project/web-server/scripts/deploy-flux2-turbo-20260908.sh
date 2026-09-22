#!/usr/bin/env bash
set -euo pipefail

readonly live=/home/ubuntu/limbus
readonly stage=/home/ubuntu/limbus-build-flux2-turbo-20260908-v2
readonly backup=/home/ubuntu/limbus-flux2-turbo-backup-20260908
readonly service=nextjs
readonly -a existing_paths=(lib/workflow.ts app/api/generate/route.ts app/generate/page.tsx components/GenerationPanel.tsx package.json)
readonly -a new_paths=(lib/generation-profile.ts lib/generation-profile-server.ts app/api/generate/config/route.ts scripts/test-flux2-profiles.ts)
readonly -a expected_hashes=(
  50c0b83bd3967b0f52112e5dbc148ac6eba71e4c6e215e650bab32ae12a1b019
  cfb2bc38d98847a4b506c3a4a00fba12db8070f947b6a9ee75f969d2bc7572ca
  5a6c0eed49b0364d9427319c72d98fbd471752fad2b4ab4ed1a0bf74b8a3afcb
  6b2b221ba0d42ec882e865de8780325258043372b4e2b3b4a920735d6e23a2c1
  34b97d59b5e96544cbb1ae4c40850692fa39223512f16de19bc8ade86e8420b9
)

test -d "$live"
test -s "$stage/.next/BUILD_ID"
test ! -e "$backup"
for index in "${!existing_paths[@]}"; do
  path=${existing_paths[$index]}
  actual=$(sha256sum "$live/$path" | cut -d' ' -f1)
  test "$actual" = "${expected_hashes[$index]}"
done
for path in "${new_paths[@]}"; do test ! -e "$live/$path"; done

lb_token=$(sudo -n sed -n 's/^LB_SHARED_TOKEN=//p' /etc/fluction/web.env | tail -n 1)
test -n "$lb_token"
read -r lb_queued lb_running < <(LB_SHARED_TOKEN="$lb_token" python3 -c 'import json,os,urllib.request; r=urllib.request.Request("http://172.141.0.208:8000/status",headers={"X-LB-Token":os.environ["LB_SHARED_TOKEN"]}); d=json.load(urllib.request.urlopen(r,timeout=10)); print(d.get("jobs",{}).get("queued",-1),d.get("jobs",{}).get("running",-1))')
read -r gpu0_running gpu0_pending < <(python3 -c 'import json,urllib.request; d=json.load(urllib.request.urlopen("http://172.141.0.201:8188/queue",timeout=10)); print(len(d.get("queue_running",[])),len(d.get("queue_pending",[])))')
read -r gpu1_running gpu1_pending < <(python3 -c 'import json,urllib.request; d=json.load(urllib.request.urlopen("http://172.141.0.201:8189/queue",timeout=10)); print(len(d.get("queue_running",[])),len(d.get("queue_pending",[])))')
unset lb_token
printf 'IDLE_CHECK lb_queued=%s lb_running=%s gpu0_running=%s gpu0_pending=%s gpu1_running=%s gpu1_pending=%s\n' "$lb_queued" "$lb_running" "$gpu0_running" "$gpu0_pending" "$gpu1_running" "$gpu1_pending"
test "$lb_queued" = 0
test "$lb_running" = 0
test "$gpu0_running" = 0
test "$gpu0_pending" = 0
test "$gpu1_running" = 0
test "$gpu1_pending" = 0

mkdir -p "$backup/source"
for path in "${existing_paths[@]}"; do
  mkdir -p "$backup/source/$(dirname "$path")"
  cp -a "$live/$path" "$backup/source/$path"
done
printf '%s\n' "${new_paths[@]}" > "$backup/new-paths.txt"
for index in "${!existing_paths[@]}"; do printf '%s  %s\n' "${expected_hashes[$index]}" "${existing_paths[$index]}"; done > "$backup/predeploy-hashes.txt"
printf 'FLUX2_PROFILE environment was not changed; runtime default is Turbo.\n' > "$backup/env-note.txt"

swapped=0
rollback() {
  trap - ERR
  sudo -n systemctl stop "$service" || true
  for path in "${existing_paths[@]}"; do cp -a "$backup/source/$path" "$live/$path"; done
  for path in "${new_paths[@]}"; do rm -f -- "$live/$path"; done
  if [ "$swapped" = 1 ]; then
    if [ -d "$live/.next" ]; then mv "$live/.next" "$backup/failed-next"; fi
    mv "$backup/.next" "$live/.next"
  fi
  sudo -n systemctl start "$service"
  printf 'DEPLOYMENT_FAILED_ROLLED_BACK backup=%s\n' "$backup"
  exit 1
}
trap rollback ERR

for path in "${existing_paths[@]}" "${new_paths[@]}"; do
  mkdir -p "$live/$(dirname "$path")"
  cp -a "$stage/$path" "$live/$path"
done
rsync -a --ignore-existing "$live/.next/static/" "$stage/.next/static/"
sudo -n systemctl stop "$service"
mv "$live/.next" "$backup/.next"
swapped=1
mv "$stage/.next" "$live/.next"
sudo -n systemctl start "$service"

curl -fsS --retry 15 --retry-connrefused --retry-delay 1 http://127.0.0.1:3000/ -o "$backup/verified-home.html"
curl -fsS -H 'Cache-Control: no-cache' http://127.0.0.1:3000/api/generate/config -o "$backup/verified-config.json"
python3 -c 'import json,sys; p=json.load(open(sys.argv[1]))["profile"]; assert p["id"]=="turbo" and p["defaultSteps"]==8 and p["minSteps"]==8 and p["maxSteps"]==8 and p["fixedSteps"] is True' "$backup/verified-config.json"
negative_status=$(curl -sS -o "$backup/verified-negative-generate.json" -w '%{http_code}' -X POST http://127.0.0.1:3000/api/generate)
test "$negative_status" = 401
systemctl is-active --quiet "$service"
trap - ERR
printf 'DEPLOYMENT_OK backup=%s build_id=%s negative_unauth_status=%s\n' "$backup" "$(tr -d '\r\n' < "$live/.next/BUILD_ID")" "$negative_status"
