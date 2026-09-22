#!/usr/bin/env bash
set -euo pipefail

readonly stage=/home/ubuntu/limbus-build-flux2-turbo-20260908-v2
readonly port=3101
readonly output=/home/ubuntu/fluction-flux2-turbo-stage-smoke-20260908
test -s "$stage/.next/BUILD_ID"
test ! -e "$output"
mkdir "$output"
cd "$stage"
PORT=$port npm start > "$output/server.log" 2>&1 &
server_pid=$!
cleanup() {
  kill "$server_pid" 2>/dev/null || true
  wait "$server_pid" 2>/dev/null || true
}
trap cleanup EXIT
curl -fsS --retry 15 --retry-connrefused --retry-delay 1 "http://127.0.0.1:$port/" -o "$output/home.html"
curl -fsS -H 'Cache-Control: no-cache' "http://127.0.0.1:$port/api/generate/config" -o "$output/config.json"
python3 -c 'import json,sys; p=json.load(open(sys.argv[1]))["profile"]; assert p["id"]=="turbo" and p["defaultSteps"]==8 and p["minSteps"]==8 and p["maxSteps"]==8 and p["fixedSteps"] is True' "$output/config.json"
negative_status=$(curl -sS -o "$output/negative-generate.json" -w '%{http_code}' -X POST "http://127.0.0.1:$port/api/generate")
test "$negative_status" = 401
generate_status=$(curl -sS -o "$output/generate.html" -w '%{http_code}' "http://127.0.0.1:$port/generate")
test "$generate_status" = 307
printf 'STAGE_SMOKE_OK profile=turbo steps=8 fixed=true negative_unauth=%s protected_generate=%s\n' "$negative_status" "$generate_status"
