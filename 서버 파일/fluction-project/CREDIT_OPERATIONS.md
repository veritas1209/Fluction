# FLUCTION Credits Operations

This document describes credit policy version `fluction-credits-v1`, its standalone-Mongo safety model, and the cutover/incident gates. It does not authorize a production write by itself.

## Policy

- Ordinary accounts receive 1,000 C on their first account touch of each KST day. The ordinary bucket expires at the next KST midnight and missed ordinary days do not accumulate.
- Active PRO accounts receive a persistent 50,000 C for every valid, distinct manual activation, renewal, or rejoin operation. There is no automatic renewal.
- A PRO period is one KST calendar month. Month-end is clamped. An active renewal extends the current expiration; an inactive renewal/rejoin starts from the operation time.
- Active PRO accounts also receive 3,000 persistent C once per KST day. Missed KST midnights inside the active interval accrue on the next account touch. There is no rollover cap or 150,000 C alert.
- An ordinary account upgraded after receiving its 1,000 C keeps that balance until its normal midnight expiry and also receives the day's 3,000 PRO grant.
- At expiration, PRO daily accrual and `base-dev` access stop. Earned PRO and compensation balances remain.
- Only `base-dev` requires active PRO or admin. Turbo high resolution and reference-image edit remain available to ordinary accounts and each adds 30 C.
- Admin requests are debit-exempt, but the authoritative quoted price and lifecycle are recorded as shadow usage.
- Spending order is expiring ordinary, then persistent PRO, then persistent compensation.

Pricing is integer and additive: Turbo at 8 steps is 100 C; base-dev is 150 C through 28 steps plus 10 C per step above 28 (10–40 steps); high resolution is 30 C; a reference image is 30 C; and a trimmed prompt of at least 1,000 Unicode code points is 20 C once. Prompts above 2,000 code points are rejected.

## Storage and atomicity

Production MongoDB is standalone (`replicaSet=null`), so the implementation does not depend on transactions.

- `CreditWallet` is the single balance and membership source of truth. There is exactly one bounded document per user. It contains bucket balances, membership dates, KST grant markers, a monotonic wallet version, and one bounded last-mutation marker.
- `CreditOperation` is the durable operation journal. Unique operation IDs provide request idempotency; a partial unique job ID index prevents one LB job from attaching to multiple reservations.
- Every balance mutation first persists an immutable plan for one wallet version, including exact before/after snapshots and bucket allocation, then performs a single-document wallet compare-and-swap.
- A crash after wallet CAS but before journal finalization leaves the operation ID/phase/version marker on the wallet. The next wallet access or reconciliation pass finalizes that exact phase before another mutation may overwrite the marker.
- Reserve and reverse phases keep separate applied versions and before/after snapshots. Refund/release cannot erase original debit provenance.
- Membership, revoke, and reversal effective timestamps are pinned on first operation creation/transition. A retry crossing KST midnight cannot recalculate a different result.
- A prepared membership command older than the wallet's latest membership/revoke action is rejected as a conflict; it is never merged into the newer period or allowed to reopen revoked access. Confirm intent and issue a new operation ID.

Do not remove the unique `CreditWallet.userId`, `CreditOperation.operationId`, or partial unique `CreditOperation.jobId` indexes. Index creation must complete before credit traffic is enabled.

## Generation lifecycle and recovery

1. The server recomputes the quote from validated request fields. Never accept a client-computed price as authoritative.
2. Reserve with a durable request operation ID before submitting to the load balancer.
3. Attach the accepted LB job ID to that reservation.
4. Commit only after the server has verified deliverability and registered result access. LB `done` alone is not sufficient evidence.
5. Release an unresolved reservation only after the server verifies the attached job is `failed` or `cancelled`. An unattached pre-submit reservation may use the ordinary release path.
6. Refund a committed charge only after explicit server validation that the artifact was not delivered within the original delivery flow.

Never release or refund merely because a timer elapsed or LB history returns `missing`; successful job metadata may already have aged out. `reconcileCreditReservations` treats `missing` and bare `done` as unchanged, resumes already-authorized reversing phases from their stored target, and never scans historical committed operations for automatic refunds.

Expired ordinary credits used by an earlier reservation are returned in full to persistent compensation. This refund has no cap.

## Approved legacy PRO cutover

The only approved legacy PRO ID for this cutover is `6a166bd07df2228b0227cecd`. The migration helper is `web-server/lib/credits-migration-20260908.ts`.

Before any apply:

1. Take and verify a production backup; record its backup ID.
2. Set one exact UTC cutover timestamp. Do not use a moving `now` on retries.
3. Run the migration plan read-only and require the complete current `role=pro` set to equal the one-ID whitelist.
4. Ensure credit indexes are ready.
5. Keep credit request traffic disabled until migration verification completes.

Apply requires all of `CREDITS_MIGRATION_MODE=apply`, exact confirmation `CREDITS_MIGRATION_CONFIRM=APPLY_LEGACY_PRO_20260908`, a non-empty `CREDITS_MIGRATION_BACKUP_ID`, and exact ISO `CREDITS_CUTOVER_AT`. The deterministic operation is `migration:legacy-pro:20260908:6a166bd07df2228b0227cecd`.

The legacy account receives 50,000 period credits plus 3,000 daily credits, with no ordinary 1,000 cutover grant. Its existing User role, `dailyCount`, `totalCount`, and other historical fields remain unchanged. A crash after the wallet CAS is recoverable by rerunning the same deterministic operation. Any pre-touched or unrecognized wallet blocks migration instead of being overwritten.

Ordinary users are migrated lazily: first post-cutover credit-account touch creates a wallet and grants a fresh 1,000 C. Legacy `dailyCount` is not converted and all old usage statistics remain intact.

## Credit storefront (2026-09-09)

- `/credit` is a public catalog with an authenticated balance readout from the existing `/api/auth/me` endpoint. No payment provider, checkout endpoint, payment credentials, automatic renewal, or paid-credit grant is connected.
- Checkout buttons remain disabled with an explicit “결제 준비 중” notice. Selecting products changes display state only.
- Approved PRO monthly display price: 15,800 KRW. Existing manually administered 50,000 C period / 3,000 C daily entitlements are unchanged.
- Approved one-time catalog: 1,000 C / 1,000 KRW; 5,000 C / 4,800 KRW; 10,000 C / 9,400 KRW; 30,000 C / 25,500 KRW; 50,000 C / 39,900 KRW. Single source: `web-server/lib/credit-products.ts`. These are display prices, not trusted checkout quotes.
- Before activating payments, implement server-authoritative orders, verified provider callbacks, idempotent grants, separate paid-credit accounting, and the agreed purchase/cancellation/expiry policies. Do not enable checkout merely by changing a client flag.
- The user-menu balance and per-generation credit links open `/credit`.
- New history records bind to an owner-scoped delivered GenerationRequest. The prompt is verified against its retained hash; settings and resolved seed come from the server, not the client. Foreground and recovery saves use a deterministic owner/request-specific `_id`, using the existing Mongo unique index without an index migration.
- History GET reads actual generation CreditOperation amounts and recognizes admin exemption and full refund. Legacy records with no request link display “기록 없음”; no guessed backfill or balance mutation occurs.
- A recovery prompt copy is kept only in owner-scoped tab sessionStorage while the generation is pending and is removed with the pending record on completion. Server prompt-erasure behavior is unchanged.
- Local checks: `scripts/check-credit-page.mjs`, `lib/history-credit.test.ts`, and `scripts/test-history-credit-route.ts`. Browser APIs and model IO are mocked; the route test uses disposable local signing keys, never production keys or DB connections.

## Rollback and incidents

- Never delete/reset wallet balances or operation history as a rollback mechanism.
- First disable new credit mutations and generation submission. Preserve wallet and operation collections for investigation.
- Finish recoverable wallet markers and compare each marked wallet phase/version with its operation before re-enabling writes.
- Treat a completed debit/grant reversal as a new explicit compensating operation; do not edit historical prices or reuse an operation ID for different intent.
- Code rollback must not re-enable the old quota path for requests already reserved under credits. Drain/reconcile those durable requests first.
- A backup restore is a last resort requiring an outage and reconciliation with LB/result state after the backup timestamp; restoring Mongo alone can duplicate or lose externally accepted work.

## Verification gate

The focused pure suite is `web-server/lib/credits-core-domain.test.ts`. The standalone suite is `web-server/lib/credits-standalone-mongo-20260908.test.ts` and refuses any database name other than `fluction_credits_test_20260908` before connecting.

The standalone suite covers concurrent distinct reserves, concurrent same-ID retries, injected crashes after reserve and reverse wallet CAS, double commit/refund/release, membership retry/renew/rejoin, stale membership command rejection after a newer revoke, migration crash recovery, KST expiry compensation, and job-evidence reconciliation. Never point it at the production database or write synthetic users there.

Deployment-window evidence and the final closeout record belong in section 10 of `CREDIT_DEPLOYMENT_CHECKLIST.md`; this policy document is not the execution log. Verification of an encrypted Mongo backup uses a decryption stream on the DB host as input to `mongorestore --dryRun`, without a separate restore database or environment. Complete ciphertext/compression integrity is checked independently with a full-stream `gpg` to `gzip -t` pass. Neither check writes or restores database contents, and no restore may target the production database during this verification.
