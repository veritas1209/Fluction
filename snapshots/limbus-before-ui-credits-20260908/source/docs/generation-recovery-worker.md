# Generation recovery worker

This worker reconciles durable generation requests after a browser or web request disconnects. It calls a loopback-only internal endpoint; it never creates user JWTs and never logs its token or prompts.

## Required environment

- `GENERATION_RECOVERY_TOKEN`: a dedicated random secret of at least 32 UTF-8 bytes. Do not reuse the JWT secret or load-balancer token.
- `GENERATION_RECOVERY_BASE_URL`: optional loopback HTTP origin, default `http://127.0.0.1:3000`.
- `GENERATION_RECOVERY_INTERVAL_MS`: optional, default 30000.
- `GENERATION_RECOVERY_HTTP_TIMEOUT_MS`: optional, default 15000.
- `GENERATION_RECOVERY_BATCH_SIZE`: optional, default 25 and capped at 100.

The same `GENERATION_RECOVERY_TOKEN` must be available to the Next server. If it is missing or shorter than 32 bytes, the endpoint returns 404.

## systemd example (not installed)

```ini
[Unit]
Description=FLUCTION generation recovery
After=fluction-web.service
Requires=fluction-web.service

[Service]
Type=simple
User=fluction
WorkingDirectory=/opt/fluction/web-server
EnvironmentFile=/etc/fluction/generation-recovery.env
ExecStart=/usr/bin/node scripts/generation-recovery-worker.mjs
Restart=always
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

Create the secret and install/enable the service only during the separately approved deployment. The worker uses bounded batches, prevents overlapping local ticks, times out requests, and applies exponential backoff. The endpoint also rejects overlapping or too-frequent calls. LB missing/unknown results are retained for later verification; only verified failed/cancelled jobs or decoded-invalid artifacts trigger reversal.


Requests in the durable `submitting` state have an ambiguous LB submission outcome. A missing or expired LB lookup is not proof of failure, so these requests are never automatically released or refunded. They remain visible through the reconciliation summary's `uncertain` and `oldestUncertainAt` fields for operator investigation. Only versioned pre-submit `dispatching` rows can be fenced before any LB POST and safely released after a tri-state lookup confirms no job.
