# FLUCTION Credits 배포 준비 체크리스트

상태: **준비 문서 — 원격 업로드·운영 반영 승인 아님**
대상 정책: `fluction-credits-v1`
작성 기준: 2026-09-08 로컬 작업 트리. 아래에서 **배포 전 확인**으로 표시한 값은 운영 서버에서 아직 확인하지 않았다.

이 문서는 운영자가 짧은 점검 창에서 크레딧 원장, LB 작업 원장, 기존 운영 파일을 보존하며 배포하기 위한 순서표다. 실제 원격 업로드와 서비스 변경은 별도 보안 승인 뒤에만 실행한다. 명령의 `<...>` 값은 승인된 실제 값으로 치환하되 비밀값을 셸 기록, 채팅, 로그에 출력하지 않는다.

## 1. 대상과 변경 묶음

| 역할 | 주소·경로 | 서비스 | 배포 전 확인 |
|---|---|---|---|
| Web/API | `100.111.72.3:/home/ubuntu/limbus` | `nextjs` | 호스트 키, 현재 BUILD_ID, Node/npm 버전, 서비스 unit, 작업 트리 dirty 상태 |
| 내부 LB | `172.141.0.208:/home/ubuntu/lb` | `lb.service` (`systemctl` 이름은 `lb`) | 호스트 키, Python/venv, unit, `/status`, SQLite 실제 경로·소유권 |
| MongoDB | Web app의 보호된 `.env*`가 가리키는 private DB | 배포 환경별 | 실제 env 파일 위치, standalone 여부, backup service 상태, 최근 복구 훈련 결과 |
| LB 작업 원장 | 기본 `/var/lib/fluction-lb/broker.db` | LB가 소유 | `BROKER_PATH` 실제값, WAL 상태, 디스크 여유 |

이번 크레딧 배포의 검토 대상은 다음이다. 전송 전 `git diff --name-only`와 대조하고, 이 목록 밖의 gallery/sphere/폰트/홈 화면 변경은 함께 싣지 않는다.

- LB 호환 계층: `lb/main.py`, `lb/broker.py`, `lb/test_main.py`, `lb/test_broker.py`, `lb/lb.env.example`, 필요 시 `lb-service/lb.service`.
- 크레딧 도메인·원장: `web-server/lib/credits.ts`, `credits-engine.ts`, `credits-migration-20260908.ts`, `credits-core-domain.test.ts`, `credits-standalone-mongo-20260908.test.ts`, `credits-api-integration.test.ts`, `credits-recovery.integration.test.ts`.
- 모델·요청 상태: `web-server/lib/generation-profile.ts`, `generation-profile-server.ts`, `quota.ts`, `workflow.ts`; `models/CreditWallet.ts`, `CreditOperation.ts`, `GenerationRequest.ts`, `GeneratedImageAccess.ts`, `User.ts`.
- 복구 worker: `web-server/lib/generation-recovery-server.ts`, `app/api/internal/generation-recovery/route.ts`, `scripts/generation-recovery-worker.mjs`, `docs/generation-recovery-worker.md`.
- API: `app/api/generate/route.ts`, `generate/config`, `generate/quote`, `generate/refund`, `auth/me`, `admin/users`, `admin/users/[id]`, `admin/users/[id]/membership`, `admin/credits/reconcile`, 관련 admin stats.
- UI: `app/generate/page.tsx`, `app/admin/page.tsx`, `app/mypage/page.tsx`, `app/history/page.tsx`, `components/GenerationPanel.tsx`, `Navbar.tsx`, `UserDropdown.tsx`.
- 검증·구성: `web-server/scripts/check-credit-ui.mjs`, `web-server/package.json`과 승인된 lockfile, `system-configs/web.env.example`, `CREDIT_OPERATIONS.md`.

## 2. 중단 조건

하나라도 충족하면 다음 단계로 가지 않는다.

- [ ] 원격 업로드/서비스 변경 승인이 아직 없다.
- [ ] 운영 서버의 현재 파일 해시 또는 dirty 변경이 사전 기록과 다르다.
- [ ] 비밀 파일(`/etc/fluction/*.env`, 키, 인증서)을 덮거나 출력하는 전송 계획이다.
- [ ] LB의 `queued` 또는 `running` 작업이 남아 있다.
- [ ] Mongo 암호화 백업과 LB SQLite 백업 중 하나라도 복구 가능성을 검증하지 못했다.
- [ ] legacy `role=pro` 전체 집합이 마이그레이션 whitelist와 정확히 일치하지 않는다.
- [ ] `CreditWallet.userId`, `CreditOperation.operationId`, partial `CreditOperation.jobId` 고유 인덱스가 준비되지 않았다.
- [ ] 로컬/격리 stage 테스트, Web build, LB 테스트 중 하나가 실패한다.
- [ ] 동일 requestId의 LB 조회·Web 복구 경로가 서로 호환되지 않는다.

## 3. 배포 전 기록과 라이브 복제

### 3.1 양쪽 서버 상태 기록 — 배포 전 확인

각 호스트에서 출력물을 승인된 작업 기록 디렉터리에 저장한다. 환경 파일 내용은 저장하지 않는다.

```bash
date -u
hostname
systemctl is-active nextjs        # Web에서
systemctl is-active lb            # LB에서
systemctl cat nextjs              # Web에서
systemctl cat lb                  # LB에서
git -C /home/ubuntu/limbus status --porcelain=v1   # Web이 git checkout인 경우
git -C /home/ubuntu/lb status --porcelain=v1       # LB가 git checkout인 경우
df -h /home/ubuntu /var/lib/fluction-lb
```

- [ ] Web 현재 BUILD_ID, 서비스 시작 시각, 최근 오류 없는 journal 구간을 기록했다.
- [ ] LB `/healthz`와 인증된 `/status`에서 노드 health, queue, running 수를 기록했다.
- [ ] 실제 `BROKER_PATH`는 값 자체만 안전한 운영 기록에 남겼고 DB 내용은 출력하지 않았다.
- [ ] Web app의 실제 `.env*`와 `/etc/fluction/lb.env`의 존재·소유자·권한만 확인했고 내용을 출력하지 않았다. `system-configs/web.env.example`은 참고 템플릿이지 실제 `MONGODB_URI` source로 가정하지 않았다.

### 3.2 Web live clone → task overlay

1. `/home/ubuntu/limbus`를 같은 호스트의 새 release 디렉터리로 `cp -a` 또는 승인된 snapshot 방식으로 복제한다. 기존 live 디렉터리를 stage로 재사용하지 않는다.
2. clone 안의 `.env*`가 있다면 live에서 온 사본 그대로 보호하되 작업 산출물로 다시 전송하거나 로그에 포함하지 않는다. `/etc/fluction/web.env`는 절대 overlay하지 않는다.
3. 승인된 변경 manifest만 clone 위에 overlay한다. `rsync --delete`, 저장소 전체 덮어쓰기, live의 untracked/dirty 파일 삭제를 금지한다.
4. overlay 전후 파일별 SHA-256을 남긴다. 배포 직전 live 해시가 최초 기록과 달라졌다면 중단하고 새 snapshot부터 다시 시작한다.

예시 변수는 비밀값이 아니다.

```bash
export CREDIT_RELEASE_ID="credits-<UTC_TIMESTAMP>"
export CREDIT_RELEASE_DIR="/home/ubuntu/releases/${CREDIT_RELEASE_ID}"
mkdir -p "$CREDIT_RELEASE_DIR"
cp -a /home/ubuntu/limbus "$CREDIT_RELEASE_DIR/app"
```

현재 단계에서는 실제 task 파일을 원격에 전송하지 않는다. 승인 후 선택한 전송 수단도 위 manifest의 상대경로만 허용한다.

## 4. 격리 stage 빌드와 테스트

Stage는 production DB나 실제 LB로 synthetic 쓰기를 보내지 않는다. Mongo 테스트는 이름이 정확히 `fluction_credits_test_20260908`인 폐기 가능한 standalone DB만 사용한다. `check-credit-ui.mjs`는 loopback 서버, 임시 JWT 키, 모든 `/api/**` 기본 차단 fixture로만 실행한다. 독립 recovery worker는 stage UI 테스트 중 시작하지 않으며 `GENERATION_RECOVERY_TOKEN`도 주입하지 않는다.

```bash
cd "$CREDIT_RELEASE_DIR/app"
npm ci
npm exec -- tsc --noEmit
npm exec -- eslint app/generate/page.tsx app/admin/page.tsx app/mypage/page.tsx app/history/page.tsx components/GenerationPanel.tsx components/Navbar.tsx components/UserDropdown.tsx scripts/check-credit-ui.mjs
npm exec -- tsx --test lib/credits-core-domain.test.ts
npm exec -- tsx --test scripts/test-flux2-profiles.ts
npm run build
```

격리 standalone Mongo가 준비된 경우에만 다음 두 테스트를 실행한다. URI는 명령행에 직접 쓰지 않고 stage 전용 보호된 환경 파일에서 주입한다.

```bash
npm exec -- tsx --test lib/credits-standalone-mongo-20260908.test.ts
npm exec -- tsx --test lib/credits-api-integration.test.ts
npm exec -- tsx --test lib/credits-recovery.integration.test.ts
```

- [ ] build가 운영 Node 버전에서 성공했다.
- [ ] pure domain, profile, API slot, standalone CAS/crash/idempotency 테스트가 성공했다.
- [ ] 실제 headless Chrome mock UI: Turbo high+reference+long `180 C`, dev40 high+reference+long `350 C`, stale quote 차단, 부족 크레딧 차단, POST 202→GET 복구, owner-scoped reload 복구, ADMIN payable `0 C`, 관리자 멤버십 동일-ID 재시도가 성공했다.
- [ ] 모바일/데스크톱 overflow가 없고 설정 drawer를 닫은 모바일 `350 C` 명세가 읽힌다.
- [ ] 알려진 `CosmicBackground` 개발 hydration 경고는 이번 범위 밖임을 별도로 기록했으며 새 오류와 혼동하지 않았다.

## 5. 쓰기 차단, drain, 백업

저장소에는 LB drain API가 없다. 존재하지 않는 endpoint를 호출하지 말고, 승인된 reverse-proxy maintenance 규칙으로 **새 `POST /api/generate`만 차단**한다. GET recovery와 운영 health는 유지한다. 이 규칙이 준비되지 않았다면 짧은 전체 Web 중단을 사용하고 임의 기능 플래그를 만들지 않는다.

1. 새 생성 요청 차단을 확인한다.
2. 인증된 LB `/status`를 반복 확인해 `jobs.queued == 0`, `jobs.running == 0`, 모든 node `active == 0`이 될 때까지 기다린다.
3. timeout이면 강제 취소·DB 수정하지 말고 창을 연장하거나 배포를 중단한다.

### 5.1 Mongo 암호화 백업

- [x] `mongodb-backup.service` 또는 승인된 `db-server/scripts/mongodb-backup.sh`로 새 암호화 backup을 만들었다.
- [x] 파일이 non-empty, 권한 `600`, 타임스탬프가 현재 창, checksum이 기록됨을 확인했다.
- [x] DB 호스트에서 복호화 스트림을 `mongorestore --dryRun`에 전달해 archive metadata 검증을 통과했다. 별도의 격리 DB나 restore 환경을 사용하지 않았고 실제 DB 쓰기·복원은 없었다.
- [x] backup ID를 마이그레이션 승인 기록에 남겼다. 이 값은 `CREDITS_MIGRATION_BACKUP_ID`와 일치한다.

### 5.2 LB SQLite 원장 백업

Drain 완료 뒤 LB를 정지하고 SQLite online-backup 명령으로 일관된 사본을 만든다. 실행 중인 DB 파일만 `cp`하지 않는다.

```bash
sudo systemctl stop lb
sudo sqlite3 "<BROKER_PATH>" ".timeout 5000" ".backup '/var/lib/fluction-lb/broker-before-<UTC_TIMESTAMP>.db'"
sudo sqlite3 '/var/lib/fluction-lb/broker-before-<UTC_TIMESTAMP>.db' 'PRAGMA integrity_check;'
```

결과가 정확히 `ok`인지 확인하고 원본 DB, `-wal`, `-shm`을 삭제하거나 이동하지 않는다.

## 6. 호환 LB 먼저 배포

새 LB는 기존 Web 요청과 호환되면서 request idempotency metadata와 `/jobs/by-request/{request_key}`를 추가하므로 Web보다 먼저 배포한다.

1. `/home/ubuntu/lb`를 별도 backup 디렉터리에 `cp -a`한다.
2. `main.py`, `broker.py`와 검토된 테스트만 overlay한다. `/etc/fluction/lb.env`, `<BROKER_PATH>`, uploads 디렉터리를 보존한다.
3. venv에서 추가 설치 없이 `python -m unittest -v test_broker.py test_main.py`를 실행한다.
4. `lb.service`가 검토본과 달라 실제로 변경해야 할 때만 unit을 설치하고 `systemd-analyze verify` 후 daemon-reload한다.
5. `sudo systemctl start lb`, `/healthz`, 인증된 `/status`, journal을 확인한다.
6. SQLite `jobs`에 `request_key`, `request_fingerprint` column과 partial unique index가 생겼는지 schema만 확인한다. job row를 수정하지 않는다.

- [x] LB는 active이고 configured GPU 수/health가 배포 전 기대와 같다.
- [ ] queue/running은 계속 0이다.
- [ ] 같은 request key 재조회와 다른 fingerprint 충돌(409)이 stage 테스트대로 동작한다.
- [ ] 문제가 생기면 Web은 아직 바꾸지 않은 채 LB 코드만 backup으로 복구한다. SQLite 원장은 보존한다.

## 7. Web 배포와 legacy PRO 마이그레이션 gate

새 생성 차단을 유지한 채 `nextjs`를 멈춘다. Stage에서 성공한 **동일 source와 `.next`**만 배포하고 live에서 다시 build하지 않는다. 기존 live 전체 snapshot과 사전 해시는 rollback용으로 유지한다.

### 7.1 Dry-run

마이그레이션 helper는 `web-server/lib/credits-migration-20260908.ts`다. 운영 `MONGODB_URI`의 실제 source는 live app의 보호된 `.env*` 계열이며, stage clone이 이를 보존해야 한다. `/etc/fluction/web.env`를 실제 source로 가정하지 않는다. 값은 출력하지 않고 실행 wrapper는 운영 승인 때 별도 검토하며 다음 결과를 요구한다.

```json
{
  "mode": "dry-run",
  "expectedLegacyProCount": 1,
  "actualLegacyProCount": 1,
  "whitelistMatchesExactly": true,
  "alreadyApplied": 0,
  "pending": 1
}
```

재실행/재배포라면 `alreadyApplied`와 `pending`은 달라질 수 있지만 합은 1이어야 하고 whitelist는 계속 정확히 일치해야 한다. 승인된 legacy ID는 `CREDIT_OPERATIONS.md`와 코드 상수의 단일 값이 동일한지 부모 reviewer와 UI Sol이 대조한다.

### 7.2 Apply

- [x] 하나의 고정 UTC `CREDITS_CUTOVER_AT=2026-09-08T08:10:03.000Z`을 기록했다. retry 때 새 시각을 만들지 않았다.
- [x] `CREDITS_MIGRATION_MODE=apply`.
- [x] `CREDITS_MIGRATION_CONFIRM=APPLY_LEGACY_PRO_20260908`.
- [x] `CREDITS_MIGRATION_BACKUP_ID=<검증된 Mongo backup ID>`.
- [x] dry-run 결과와 부모 reviewer·UI Sol 승인이 첨부됐다.

Apply 후 동일 helper를 같은 값으로 다시 plan하여 `alreadyApplied == 1`, `pending == 0`을 요구한다. crash가 발생하면 DB를 되돌리거나 새 operationId를 만들지 말고 deterministic operation `migration:legacy-pro:20260908:<approved-id>`로 동일 apply를 재실행한다.

### 7.3 인덱스와 서비스 시작

- [ ] `CreditWallet.userId` unique.
- [ ] `CreditOperation.operationId` unique.
- [ ] `CreditOperation.jobId` partial unique.
- [ ] `GenerationRequest.operationId`/복구 조회 인덱스가 모델 정의와 일치한다.
- [x] legacy User role, `dailyCount`, `totalCount`가 마이그레이션 전 값 그대로다.
- [x] legacy PRO account가 50,000 period + 3,000 daily, ordinary cutover grant 0, 정확한 월 만료를 보인다.

처음에는 독립 recovery worker를 설치·시작하지 않은 채 `nextjs`만 시작하고 local health/unauthenticated negative check를 통과시킨다. 내부 endpoint는 token이 없거나 32 UTF-8 bytes 미만이면 404여야 한다. LB 호환 endpoint와 index를 다시 확인한 뒤, 별도 보호된 worker env에 전용 `GENERATION_RECOVERY_TOKEN`(JWT/LB token 재사용 금지)과 loopback base URL을 설정한다. 같은 token을 Next app의 실제 보호된 env에 추가하고 `nextjs`를 한 번 재시작한 뒤, 검토된 별도 worker unit을 설치·시작한다. worker URL은 loopback HTTP만 허용한다.

## 8. 검증 후 트래픽 재개

### 읽기·계약 검증

- [x] `/api/generate/config`: full catalog와 authorized profiles가 분리되고 ordinary에는 Turbo만 authorized다.
- [ ] `/api/auth/me`: `account.balances`, ordinary next grant/expiry, membership expiry, `canUseAdvanced`가 server-derived다.
- [ ] quote: Turbo 100 C; high +30; reference +30; 1,000 Unicode code points +20; dev 28 이하 150; dev 40의 step surcharge +120.
- [ ] ordinary가 Turbo high/reference를 사용할 수 있고 `base-dev`만 403 PRO gate다.
- [ ] ADMIN은 nominal price를 기록하지만 payable 0이다.
- [ ] 관리자 role PATCH는 USER/ADMIN 권한만 바꾸고 PRO grant/renew/revoke를 일으키지 않는다.

### 제한된 실제 흐름 검증

이 절은 실제 원장 쓰기다. 승인된 운영 test 계정과 기록된 UUID만 사용한다.

- [x] Turbo 1건을 생성하고 quote 100 C, 최초 1,000 C → 900 C, 누적 생성 1건, history 저장·조회·삭제 및 실제 PNG decode를 대조했다.
- [x] 동일 requestId와 동일 입력을 재전송해 같은 job/result와 900 C·누적 1건이 유지되고 추가 차감되지 않음을 확인했다.
- [ ] GET recovery로 queued/running/delivered 상태를 확인한다.
- [ ] 독립 worker의 첫 bounded tick이 성공하고 internal endpoint가 token 없음/오류 token을 404로 거부하며, worker log에 token·prompt가 남지 않음을 확인한다.
- [ ] 기술 실패 fixture가 없는 운영에서는 고의 refund/실패를 만들지 않는다. 자연 실패가 있으면 operation과 LB evidence를 보존해 확인한다.
- [ ] 멤버십은 승인된 test 계정에서만 1회 수행한다. 같은 operationId 재전송은 `changed:false`이고 추가 50,000 C가 없어야 한다.

오류율, 402/403/409/5xx, reserve age, LB queue, Mongo index/build, nextjs/lb journal을 관찰한다. 안정 구간을 통과한 뒤에만 `POST /api/generate` maintenance gate를 제거한다.

## 9. 금융 인지 롤백

| 시점 | 허용되는 첫 조치 | 금지 사항 |
|---|---|---|
| Mongo apply 전 | Web source/`.next`를 live snapshot으로 복구. 호환 LB는 새 버전 유지 가능 | 운영 env/dirty 파일 덮기 |
| Migration 일부 적용 | 생성 쓰기 차단, 동일 migration operation 재실행, marker/operation 대조 | 신규 원장 삭제, grant 직접 차감, 과거 Mongo snapshot 덮기 |
| 새 요청 reserve 후 | Web/LB 쓰기 차단, LB 상태와 `GenerationRequest`/`CreditOperation` 보존, reconcile | timeout 또는 LB `missing`만으로 release/refund |
| commit/delivery 후 | 코드 rollback과 원장 reconciliation을 분리, 필요한 보정은 새 명시적 compensation operation | 역사 operation/price 수정, operationId를 다른 intent에 재사용 |
| 심각한 DB 손상 | 전체 outage와 LB/결과/백업 이후 요청 목록을 확보한 뒤 별도 복구 승인 | Mongo만 단독 restore하여 외부 accepted job과 불일치 생성 |

구버전 quota 경로는 이미 credit reserve된 요청이 하나라도 있으면 다시 켜지 않는다. 먼저 durable request를 drain/reconcile한다. LB SQLite backup은 forensic/재해 복구용이며 정상 code rollback에서 최신 job 원장을 과거 사본으로 덮지 않는다.

## 10. 종료 기록

### 10.1 진행 중 배포 창 기록 — 완료 판정 아님

아래 값은 2026-09-08 부모 orchestrator가 전달한 현재 창의 중간 결과다. **배포 완료, Web 전환 완료 또는 트래픽 재개를 의미하지 않는다.** 체크박스와 최종 종료 기록은 대응하는 명령 출력·dry-run 결과를 모두 받은 뒤에만 갱신한다.

| 항목 | 현재 보고 상태 | 완료 전에 남은 기록 |
|---|---|---|
| Web/API | 새 build `47QkzWu4-LXmSo4aijD8W`로 `nextjs` 기동; 외부 home 200, config 200 및 Turbo/default·authorized/catalog 계약 확인; recovery worker active 및 bounded tick 2회 PASS; maintenance gate 해제 뒤 익명 `POST /api/generate` 401 확인 | post-start journal, gate 해제 UTC 시각, 실패 smoke의 proxy HTML 원인·원장 상태 확인 |
| 후속 credit UI 로컬 QA | `app/generate/page.tsx` SHA-256 `3057715fdc51c8451f68e237b5ef2f648579348fe257a15395b98137731ae939`; `components/GenerationPanel.tsx` `6acccdf4f1961e96d0a93b58d8bb2dda22036e5bf017f3fe786a06f125e12d37`; `scripts/check-credit-ui.mjs` `8415ccf0aefe55506c9a037f20900aa4321779403a553f1192e71c6bc4e9c022`. TypeScript·scoped ESLint PASS, fully intercepted Pixel 7/1440px Chrome PASS, local blocked-loopback production build PASS (`yrf9147KnYTK5D8foEG_h`) | 이 BUILD_ID는 운영 배포가 아닌 로컬 검증 산출물. 부모 review 및 별도 package/overlay 후 운영 BUILD_ID를 다시 기록 |
| 후속 credit UI Linux stage | 34/34 route production build PASS, stage BUILD_ID `_xEEryW12lmzWvTdxt2xr`, overlay SHA-256 `f1a003361b1b717398885b9b5789381ee2ba44a43b812d7511326e4c64c48175` 보고 | 아직 live 적용 완료로 판정하지 않음. live BUILD_ID, 서비스 상태, gate 및 public contract/UI 확인 대기 |
| LB 첫 시도 | 배포 script의 mixed CRLF 3개가 `SERVICE`/`CUTOVER_ARMED` 값을 오염시켜 mutation 전에 중단 | LF-only 정규화한 별도 실행으로 교체했으며 실패 시도는 전환 완료로 계산하지 않음 |
| LB 전환 | LF-only 실행으로 전환 완료 보고, PID `441277`, configured GPU `2/2`, schema·unique index PASS | queue/running 0 근거, `/healthz`·인증 `/status`, 코드·broker checksum |
| LB script | 최종 SHA-256 `5856e52e2dd6fac6102873d238857bf7be603a5c07fcf3220015f2201d682962` | 종료 기록의 실행 artifact와 대조 |
| LB backup | `/home/ubuntu/lb-backup-credits-20260908T081002Z` 생성 보고 | backup checksum, SQLite integrity 결과, 실제 `BROKER_PATH` 연계 기록 |
| Mongo backup | `userdb_20260908_080411.gz.gpg`, 4,562,462 bytes, owner `root`, mode `600`, user documents 25, SHA-256 `3c18295b1dbb988ce184d5ed5883c66f919411325e9836aff8979120a7bf9506`; full `gpg → gzip -t` exit 0/0; DB 호스트 복호화 스트림 → `mongorestore --dryRun`에서 `userdb.users` BSON/metadata 확인; verifier SHA-256 `e975375b02d15323e8ba352ce184eba979754d03b91bc681d800bc8c06689e06`; users 25 before/after | PASS; 새 backup·restore 없음 |
| Mongo restore | 실행하지 않음 | production DB restore는 이번 검증에서 계속 금지 |
| Migration | anchor `2026-09-08T08:10:03.000Z`로 apply 및 부모 독립 audit PASS; final plan `alreadyApplied=1`, `pending=0`; operation applied 1; ordinary 0 / PRO 53,000 / compensation 0; period 50,000 + daily 3,000; expiry `2026-10-08T08:10:03.000Z`; legacy preimage SHA-256 `4f47e50de34bacb4ac0f42203182b4ce3b482862acb783b7d3c1ad2dbca50d3a` 동일; users 25 | 완료 판정 전 Web worker·gate·smoke 결과와 함께 종료 기록에 결합 |
| Ordinary smoke 1차 | 임시 username `smk260908085858e335`, requestId `ebdaa57b-35c5-4746-bfe9-d26f54d5c5e2`; 정상 register/login, initial 1,000 C, Turbo quote 100 C까지 통과. 생성 POST가 JSON 대신 HTML을 반환했고 같은 ID GET recovery도 HTML을 반환해 중단. 새 requestId·새 생성 재시도 없음. jobId·차감 상태 미확정 | requestId 기반 Web/LB/원장 read-only audit, proxy HTTP status·content-type 원인 확인. 실제 생성 smoke 완료 체크 금지 |
| Ordinary smoke 1차 audit | 부모 read-only audit에서 users 25, `smk260908085858e335` 0명, GenerationRequest 0, CreditOperation 0 확인. 1차 요청은 예약·차감·생성 없이 종료됐고 임시 계정 삭제 완료 | 완료. 금융 audit 삭제 없음 |
| Ordinary smoke 2차 | 임시 username `smk260908092234e1b1`; 정상 register/login, initial 1,000 C, Turbo quote 100 C, 실제 Turbo PNG 1건, 900 C·누적 1건 확인. 동일 requestId 재전송은 같은 job/result, 900 C·누적 1건으로 무중복. history 저장·조회·삭제 PASS. PNG 857,473 bytes, 768×768, SHA-256 `7e11ba9f2fdb2eb5bbf2eac0f75db44bafbb94c188a890e052d7691a86825b95`를 Chrome decode | requestId/jobId/operationId는 비밀값을 출력하지 않는 smoke의 cleanup 실패 전 요약에 남지 않아 read-only 확인 대기. 새 계정·새 생성 재시도 금지 |
| Smoke 2차 cleanup | history 삭제까지 PASS. 이후 self-delete와 후속 `/api/auth/me`가 nginx HTML 429를 반환해 `CLEANUP_REQUIRED`; 런타임 비밀번호는 출력·저장 없이 폐기됨 | 정확한 임시 User/GeneratedImageAccess 정리는 별도 명시 승인·대상 확인 후 수행. 금융 operation/request는 감사기록으로 보존하고 GPU artifact는 60분 cleanup에 맡김. HTTP self-delete 성공으로 표기 금지 |

Mongo backup 검증에서 말하는 “dry-run”은 DB 호스트에서 복호화 스트림을 `mongorestore --dryRun`으로 전달해 archive metadata를 검사하는 절차다. 별도의 격리 DB/복원 환경이나 복호화 산출물 파일을 만들지 않았고, 실제 DB 쓰기·복원도 없었다. 전체 암호문·gzip 무결성은 별도의 full-stream `gpg → gzip -t` 성공으로 확인했다. `mongorestore`가 metadata 확인 후 입력을 일찍 닫을 때 발생한 GPG broken pipe는 전체 스트림 무결성 실패가 아니므로 두 검증 결과를 분리해 기록한다.

### 10.2 최종 종료 기록 템플릿

- Release ID:
- 승인자 / 실행자:
- Web pre/post BUILD_ID: `jUyju0mJ3gehBfY4x4n1U` / `47QkzWu4-LXmSo4aijD8W`
- Web snapshot 경로와 manifest checksum:
- LB snapshot 경로와 broker backup checksum:
- Mongo backup ID/checksum/복구 훈련 결과: `userdb_20260908_080411.gz.gpg`; SHA-256 `3c18295b1dbb988ce184d5ed5883c66f919411325e9836aff8979120a7bf9506`; full-stream integrity 및 metadata dry-run PASS; 실제 restore 없음
- 고정 `CREDITS_CUTOVER_AT`: `2026-09-08T08:10:03.000Z`
- migration dry-run/apply 결과: apply 및 부모 독립 audit PASS; 재계획 `alreadyApplied=1`, `pending=0`; 세부값은 §10.1 기록
- 실제 검증 requestId/jobId/operationId: 1차 실패 requestId `ebdaa57b-35c5-4746-bfe9-d26f54d5c5e2`; 2차는 실제 생성·100 C 차감·동일 requestId 무중복·history PASS이나 요약 전 cleanup 429로 ID 기록 대기
- maintenance gate 적용/해제 시각: 해제 후 익명 생성 401 확인; 정확한 UTC 시각 대기
- 관찰 종료 시각과 핵심 지표:
- rollback 여부와 후속 incident 문서:

상세 정책과 원장 불변식은 `CREDIT_OPERATIONS.md`를 우선한다. 이 체크리스트와 코드가 충돌하면 배포를 중단하고 코드 소유자 검토를 다시 받는다.

### 10.3 후속 credit UI release — production cutover COMPLETE

- 승인 범위: credit 생성 화면 정보 밀도 조정 및 일반 사용자 Advanced PRO 안내 모달
- 완료 audit: `2026-09-08T10:08:42.402Z` (`2026-09-08 19:08:42 KST`)
- 검토된 overlay SHA-256: `f1a003361b1b717398885b9b5789381ee2ba44a43b812d7511326e4c64c48175`
- Linux stage BUILD_ID: `_xEEryW12lmzWvTdxt2xr` (34/34 PASS)
- live BUILD_ID: `_xEEryW12lmzWvTdxt2xr`; `app/generate/page.tsx` SHA-256 `3057715fdc51c8451f68e237b5ef2f648579348fe257a15395b98137731ae939`, `components/GenerationPanel.tsx` SHA-256 `6acccdf4f1961e96d0a93b58d8bb2dda22036e5bf017f3fe786a06f125e12d37`로 freeze와 일치
- runtime: `nextjs` PID `1002370`, recovery worker PID `1002393`, watchdog active; recovery token 보존
- Nginx: default SHA-256 `bcb27f059c5a824d06c2b144358343e9f9da2333a0df4f476c3e7cd5460dafc1`, rate-limit SHA-256 `2da52396184f7e19abb5ac3f5a22729c91e3b135bb05e00e0a8ebf96649a3afa` 복원 및 `nginx -t` PASS
- 공개 검증: home 200, config 200, unauthenticated generate POST 401, unauthenticated internal POST 404; public chunk `c4b7fea0ad581b6a.js` 200에서 두 신규 UI marker 독립 확인
- rollback: 없음. 배포 전 backup `/home/ubuntu/limbus-before-ui-credits-20260908` 보존, 실패 경로 없음
- 이 UI release에서는 DB 작업을 수행하지 않았다.
- smoke fixture `smk260908092234e1b1`: 실제 생성·무중복·history 검증 PASS, 계정 cleanup은 사용자 명시 승인 대기. 완료로 병합하지 않는다.

### 10.4 2026-09-09 생성 UI refinement — production cutover COMPLETE

- 완료 audit: `2026-09-09T02:56:56.459Z` (`2026-09-09 11:56:56 KST`).
- UI 변경: 생성 화면의 프롬프트·FAST/ADVANCED 선택·화면 비율 구성을 정리했고, section title `Steps`와 `Seed`는 유지했다. 별도 비용 세부/생성 후 예상 잔액 문구는 제거했다.
- overlay SHA-256: `200510f780f4a5e94fb94ef01e9e8fc400cbba370218d61cc00152cda4582290`; Linux stage 및 live BUILD_ID: `-REg5nanGUltaa6GPKCUZ` (34/34 PASS).
- live source: `app/generate/page.tsx` SHA-256 `7e35b9ee084ca898059f6530d25bcae215fca283ff3b72804279bf3273562972`; `components/GenerationPanel.tsx` `ed4b451bfc57847b592568569ab28166041af5d8f38533b259a4f3708b5ea680`; `scripts/check-credit-ui.mjs` `f8d4621b273f9e55503187663ac97123b7808cb2761f8953e7866eed5dd49f9b`.
- runtime: `nextjs` PID `1009402`, recovery worker PID `1009426`, watchdog timer·Nginx active; recovery token은 재생성하지 않고 보존했다.
- Nginx gate는 double drain(`queue=0`, `queued=0`, `running=0`, `active=0`) 뒤 사용했고, 최종 default SHA-256 `bcb27f059c5a824d06c2b144358343e9f9da2333a0df4f476c3e7cd5460dafc1`, rate-limit SHA-256 `2da52396184f7e19abb5ac3f5a22729c91e3b135bb05e00e0a8ebf96649a3afa`로 복원했다.
- 공개 검증: home 200, config 200, unauthenticated generate POST 401, unauthenticated internal POST 404. `/_next/static/chunks/4912669fcf1cdfd0.js` 200에서 `만들고 싶은 이미지를 설명해주세요`, `FAST`, `ADVANCED`, `Steps`, `Seed`, `화면 비율`을 확인했고 `비용 세부`, `생성 후 예상 잔액`은 없음을 확인했다.
- rollback: 없음. 배포 전 source backup `/home/ubuntu/limbus-before-ui-credits-20260909`과 첫 불완전 stage `/home/ubuntu/limbus-ui-credits-20260909.incomplete-baseline`을 보존했다.
- 이 release에서는 DB·계정·생성 작업 및 기존 smoke fixture cleanup을 수행하지 않았다. 이전 cleanup 대기 상태는 그대로 유지한다.

### 10.5 2026-09-09 credit storefront·history release — production cutover COMPLETE

- 완료 audit: `2026-09-09T03:49:45.775Z` (`2026-09-09 12:49:45 KST`).
- 범위: `/credit` 표시용 가격 catalog, 결제 준비 중 상태, history credit 표시와 owner-scoped delivered request 연결, 생성 결과 history 저장·복구. 결제 provider 연동과 실제 결제·크레딧 지급은 포함하지 않았다.
- 확정 표시 가격: PRO 월 `15,800원`; `1,000 C / 1,000원`, `5,000 C / 4,800원`, `10,000 C / 9,400원`, `30,000 C / 25,500원`, `50,000 C / 39,900원`.
- overlay SHA-256: `5ccc5650546ff3a44af6ea1790ebe07e277f98694784c3c8157f4a539204dfc4`; Linux stage 및 live BUILD_ID: `e1LYQjjC9Xc2rJi5LmFQe` (35/35 PASS).
- frozen 13-file manifest의 live SHA-256은 승인값과 모두 일치했다. `Generation` 신규 index는 추가하지 않았고 DB migration·backfill도 수행하지 않았다.
- 배포 전 public generation POST gate를 적용한 뒤 LB를 두 번 확인해 각각 `queue=0`, `queued=0`, `running=0`, `active=0`에서 Web을 정지·교체했다.
- runtime: `nextjs`, recovery worker, watchdog timer, Nginx active; recovery token은 재생성하지 않고 보존했다. Nginx default SHA-256 `bcb27f059c5a824d06c2b144358343e9f9da2333a0df4f476c3e7cd5460dafc1`, rate-limit SHA-256 `2da52396184f7e19abb5ac3f5a22729c91e3b135bb05e00e0a8ebf96649a3afa`로 gate 해제 후 복원했다.
- 공개 검증: `/credit` 200, home/config 200, unauthenticated history GET 401, unauthenticated generate POST 401, unauthenticated internal recovery POST 404. 공개 chunk `/_next/static/chunks/5decbf396055024b.js` 200에서 결제 불가 문구와 `15,800/4,800/9,400/25,500/39,900` catalog 값을 확인했고, SSR `/credit`에서 `1,000원`과 disabled 결제 버튼을 확인했다.
- rollback: 없음. 배포 전 source backup `/home/ubuntu/limbus-before-credit-page-20260909`을 보존했다.
- 이 release에서는 운영 DB·잔액·계정·generation fixture 조회/변경, 기존 fixture cleanup 및 실제 결제를 수행하지 않았다.
