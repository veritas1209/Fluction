#!/usr/bin/env bash
set -euo pipefail

: "${SSHPASS:?Set SSHPASS for the approved Web server credential}"
readonly remote_script=/home/ubuntu/benchmark-flux2-turbo.py
readonly output_dir=/home/ubuntu/fluction-benchmark-20260908-primary

sshpass -e ssh -T \
  -o StrictHostKeyChecking=yes \
  -o ConnectTimeout=15 \
  ubuntu@100.111.72.3 "
    set -eu
    test -f '$remote_script'
    test ! -e '$output_dir'
    lb_token=\"\$(sudo -n sed -n 's/^LB_SHARED_TOKEN=//p' /etc/fluction/web.env | tail -n 1)\"
    test -n \"\$lb_token\"
    LB_SHARED_TOKEN=\"\$lb_token\" python3 '$remote_script' --mode primary --output-dir '$output_dir'
    unset lb_token
  "
