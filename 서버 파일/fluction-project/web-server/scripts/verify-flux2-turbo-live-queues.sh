#!/usr/bin/env bash
set -euo pipefail

: "${SSHPASS:?Set SSHPASS for the approved Web server credential}"
sshpass -e ssh -T -o StrictHostKeyChecking=yes -o ConnectTimeout=15 ubuntu@100.111.72.3 '
  set -eu
  lb_token="$(sudo -n sed -n "s/^LB_SHARED_TOKEN=//p" /etc/fluction/web.env | tail -n 1)"
  test -n "$lb_token"
  LB_SHARED_TOKEN="$lb_token" python3 -c '\''import json,os,urllib.request; r=urllib.request.Request("http://172.141.0.208:8000/status",headers={"X-LB-Token":os.environ["LB_SHARED_TOKEN"]}); d=json.load(urllib.request.urlopen(r,timeout=10)); print("LB_COUNTS queued=%s running=%s"%(d.get("jobs",{}).get("queued",-1),d.get("jobs",{}).get("running",-1)))'\''
  unset lb_token
  python3 -c '\''import json,urllib.request
for port in (8188,8189):
 d=json.load(urllib.request.urlopen("http://172.141.0.201:%s/queue"%port,timeout=10)); print("COMFY_COUNTS port=%s running=%s pending=%s"%(port,len(d.get("queue_running",[])),len(d.get("queue_pending",[]))))'\''
'
