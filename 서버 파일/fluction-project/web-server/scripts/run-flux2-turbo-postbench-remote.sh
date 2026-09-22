#!/usr/bin/env bash
set -euo pipefail

: "${SSHPASS:?Set SSHPASS for the approved Web server credential}"
sshpass -e ssh -T \
  -o StrictHostKeyChecking=yes \
  -o ConnectTimeout=15 \
  ubuntu@100.111.72.3 '
    set -eu
    test -f /home/ubuntu/benchmark-flux2-turbo.py
    test -f /home/ubuntu/benchmark-flux2-turbo-edit.py
    test ! -e /home/ubuntu/fluction-benchmark-20260908-edit
    test ! -e /home/ubuntu/fluction-benchmark-20260908-gpu1
    lb_token="$(sudo -n sed -n "s/^LB_SHARED_TOKEN=//p" /etc/fluction/web.env | tail -n 1)"
    test -n "$lb_token"
    LB_SHARED_TOKEN="$lb_token" python3 /home/ubuntu/benchmark-flux2-turbo-edit.py \
      --reference /home/ubuntu/fluction-benchmark-20260908-primary/base-dev_space_seed1101_1280x720.png \
      --output-dir /home/ubuntu/fluction-benchmark-20260908-edit
    LB_SHARED_TOKEN="$lb_token" python3 /home/ubuntu/benchmark-flux2-turbo.py \
      --mode turbo-highres-smoke \
      --comfy-url http://172.141.0.201:8189 \
      --output-dir /home/ubuntu/fluction-benchmark-20260908-gpu1
    unset lb_token
  '
