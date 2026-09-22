#!/usr/bin/env bash
set -euo pipefail

: "${SSHPASS:?Set SSHPASS for the approved Web server credential}"
readonly remote_script=/tmp/fluction-benchmark-flux2-turbo-smoke-20260908.py
readonly output_dir=/home/ubuntu/fluction-benchmark-20260908-smoke

sshpass -e scp \
  -o StrictHostKeyChecking=no \
  -o ConnectTimeout=8 \
  /mnt/c/fluction-project/gpu-server/scripts/benchmark-flux2-turbo-smoke.py \
  "ubuntu@100.111.72.3:$remote_script"

sshpass -e ssh -T \
  -o StrictHostKeyChecking=no \
  -o ConnectTimeout=8 \
  ubuntu@100.111.72.3 "
    set -eu
    test -f '$remote_script'
    test ! -e '$output_dir'
    lb_token=\"\$(sudo -n sed -n 's/^LB_SHARED_TOKEN=//p' /etc/fluction/web.env | tail -n 1)\"
    test -n \"\$lb_token\"
    LB_SHARED_TOKEN=\"\$lb_token\" python3 '$remote_script' --output-dir '$output_dir'
    unset lb_token
  "
