# Fluction 운영 안정화 및 배포 가이드

이 문서는 수업용 Fluction 서비스를 다음 기수에서도 반복 배포할 수 있도록 운영 변경 사항과 적용 순서를 정리한다. PDF에는 교육용 계정을 기록할 수 있지만 실제 서비스의 API 키와 런타임 토큰은 `/etc/fluction/*.env`에만 저장한다.

## 1. 구성 요소

- **Prometheus**: 서버와 애플리케이션의 숫자형 상태를 15초마다 수집하고 30일 동안 보관한다.
- **node_exporter**: CPU, 메모리, 디스크, 네트워크, hwmon 온도와 백업 textfile 메트릭을 노출한다.
- **NVIDIA DCGM Exporter**: NVIDIA GPU 온도, 사용률, VRAM, 전력, XID 오류를 Prometheus 형식으로 노출한다.
- **Grafana**: Prometheus 데이터를 대시보드와 시계열 그래프로 시각화한다.
- **Alertmanager**: Prometheus 경보를 묶고 중복을 제거한 뒤 Web의 webhook으로 전달한다.
- **Fluction Admin**: Alertmanager 경보를 MongoDB에 저장하고 관리자 페이지에서 15초 간격으로 표시한다.

## 2. 무중단/롤링 적용 원칙

1. Web watchdog과 journald 정책은 애플리케이션 재시작 없이 적용한다.
2. 동적 검열 정책은 MongoDB에 저장하며 저장 즉시 현재 Web 프로세스에 반영된다. 여러 Web 프로세스도 최대 3초 안에 새 정책을 읽는다.
3. GPU ComfyUI 서비스 변경은 GPU 0, GPU 1 순서로 한 개씩 재시작하고 health 확인 후 다음 슬롯을 재시작한다.
4. LB는 새 코드 배포 시 한 번만 재시작한다. SQLite WAL 기반 자체 브로커가 실행 중이던 작업을 대기열로 복구한다. 이후 GPU 슬롯 증설은 `/etc/fluction/gpu-nodes.json`만 수정하면 10초 안에 자동 반영된다.
5. MongoDB `logRotate: reopen` 최초 적용은 mongod 재시작이 필요하므로 수업 외 시간에 진행한다.

## 3. Web

Web의 현재 Next.js, Tailwind CSS, Mongoose 의존성은 Node.js 20.19 이상을 요구한다. 서버와 빌드 환경은 Node.js 20 LTS의 최신 보안 패치를 사용하고, Node.js 18에서는 설치 또는 빌드를 진행하지 않는다.

```bash
sudo install -m 0644 system-configs/systemd/nextjs-watchdog.service /etc/systemd/system/
sudo install -m 0644 system-configs/systemd/nextjs-watchdog.timer /etc/systemd/system/
sudo install -d -m 0755 /etc/systemd/journald.conf.d /etc/fluction
sudo install -m 0644 system-configs/journald/web.conf /etc/systemd/journald.conf.d/60-fluction.conf
sudo install -m 0600 system-configs/web.env.example /etc/fluction/web.env
sudo systemctl daemon-reload
sudo systemctl restart systemd-journald
sudo systemctl restart nextjs-watchdog.timer
```

`/etc/fluction/web.env`에는 실제 `MODERATION_URL`, `MODERATION_SHARED_TOKEN`, `LB_SHARED_TOKEN`, `MONITORING_WEBHOOK_TOKEN`을 입력한다. Git에 커밋하지 않는다.

## 4. DB

`db-server/etc/mongod-logging.yml`의 `systemLog` 값을 기존 `/etc/mongod.conf`에 병합한다. 기존 `net`, `security`, `storage` 설정을 덮어쓰면 안 된다.

```bash
sudo install -m 0644 db-server/etc/mongodb-logrotate /etc/logrotate.d/mongodb
sudo install -m 0755 db-server/scripts/mongodb-backup.sh /usr/local/bin/mongodb-backup.sh
sudo install -m 0644 db-server/systemd/mongodb-backup.service /etc/systemd/system/
sudo install -d -m 0755 /etc/systemd/journald.conf.d
sudo install -m 0644 system-configs/journald/db.conf /etc/systemd/journald.conf.d/60-fluction.conf
sudo systemctl daemon-reload
sudo systemctl restart mongod
sudo logrotate --debug /etc/logrotate.d/mongodb
sudo systemctl restart systemd-journald
```

백업 스크립트는 최신 암호화 백업 7개만 남기며 node_exporter textfile collector가 존재하면 백업 성공 시각, 크기, 파일 개수를 기록한다.

## 5. LB와 GPU 증설

LB 서버:

```bash
sudo install -d -m 0755 /etc/fluction
sudo install -m 0644 lb/gpu-nodes.example.json /etc/fluction/gpu-nodes.json
sudo install -m 0600 lb/lb.env.example /etc/fluction/lb.env
sudo install -m 0644 lb-service/lb.service /etc/systemd/system/lb.service
sudo install -m 0644 system-configs/journald/lb.conf /etc/systemd/journald.conf.d/60-fluction.conf
sudo systemctl daemon-reload
sudo systemctl restart lb
curl -fsS http://127.0.0.1:8000/healthz
```

GPU 서버나 슬롯을 추가할 때 다음 항목만 `nodes` 배열에 추가한다.

```json
{
  "id": "gpu-b-0",
  "url": "http://GPU_B_INTERNAL_IP:8188",
  "enabled": true,
  "max_concurrency": 1,
  "labels": { "server": "gpu-b", "gpu": "0", "model": "flux2" }
}
```

LB는 외부 Redis 없이 `/var/lib/fluction-lb/broker.db`에 자체 우선순위 큐를 유지한다. 일반 사용자는 우선순위 0, Pro는 10, 관리자는 20으로 들어오며 동일 우선순위에서는 먼저 들어온 작업부터 처리한다. WAL 모드라서 큐와 결과가 LB 재시작 후에도 남고, 재시작 당시 `running`이던 작업은 `queued`로 되돌려 다시 배정한다. 완료·실패·취소 작업은 기본 24시간 후 삭제된다.

설정 파일 오류 시 기존 노드 목록을 유지한다. `/status`에서 큐 상태와 각 노드의 `healthy`, `active`, `last_error`를 확인하고, `/jobs/{job_id}`에서 원본 workflow를 노출하지 않은 채 개별 작업 상태와 결과를 조회할 수 있다. 현재 LB는 단일 프로세스(`uvicorn` worker 1개)로 운용한다. SQLite의 원자적 claim은 향후 다중 프로세스 실험 기반을 제공하지만, 프로세스별 GPU 슬롯 카운터를 공유하기 전에는 worker 수를 늘리지 않는다.

GPU 서비스는 `tee` 파일 로그를 제거하고 journald로 단일화했다. 두 슬롯을 한 번에 내리지 말고 한 개씩 적용한다.

텍스트→이미지 워크플로는 FLUX.2 전용 `EmptyFlux2LatentImage`와 `Flux2Scheduler`를 사용한다. `flux2_dev_fp8mixed.safetensors`는 `UNETLoader.weight_dtype=default`로 읽어 파일 내부의 혼합정밀도 구성을 보존하고, text encoder는 `mistral_3_small_flux2_bf16.safetensors`, sampler는 Euler를 유지한다. 브라우저는 프롬프트와 비율·품질·step·seed·공개 profile ID만 전달하고 Web이 허용된 노드로 워크플로를 구성하므로 임의 ComfyUI 노드를 주입할 수 없다.

기본 `FLUX2_PROFILE=turbo`는 fal의 공식 ComfyUI 워크플로에 맞춰 기존 32B dev 모델 뒤에 `LoraLoaderModelOnly`로 `Flux_2-Turbo-LoRA_comfyui.safetensors`를 strength 1.0으로 연결한다. guidance 4.0, `Flux2Scheduler`, Euler를 사용하며 step은 8로 고정한다. Diffusers 예제의 별도 custom sigma/guidance 설정을 ComfyUI 그래프에 중복 적용하지 않는다. LoRA는 각 GPU의 `/data/ComfyUI/models/loras/`에 설치하며 공식 파일의 크기는 2.76GB, SHA-256은 `011487390b8020baf22a9d543930c90d74a4809b7241bee6b0622777b17b413b`이다. 기존 모델 파일은 덮어쓰거나 지우지 않는다.

즉시 모델 롤백은 Web의 `/etc/fluction/web.env`에서 `FLUX2_PROFILE=base-dev`로 바꾸고 Next.js만 재시작한다. 이 profile은 LoRA 없이 기존 guidance 4.0, 기본 28 step, 허용 범위 10~40을 복원한다. `/api/generate/config`는 현재 profile과 step 범위를 `Cache-Control: no-store`로 반환하며, profile 전환 전에 열린 오래된 브라우저가 호환되지 않는 step을 보내면 moderation/쿼터 처리 전에 400으로 거절한다.

이미지→이미지 편집은 동일한 FLUX.2 모델을 사용한다. Web은 드래그 앤 드롭·파일 선택·클립보드 이미지 붙여넣기를 지원하고, JPEG/PNG/WebP 원본을 최대 15MB·16MP로 제한한 뒤 `sharp`로 EXIF를 제거한 PNG로 정규화한다. LB는 이를 `/var/lib/fluction-lb/uploads`에 임시 저장한 후 실제 작업에 배정된 GPU의 `/upload/image`로 전달한다. 워크플로는 `LoadImage → ImageScaleToTotalPixels → VAEEncode → ReferenceLatent`로 참조 조건을 만들며, 완료·실패 후 LB 원본을 즉시 지우고 고아 파일은 1시간 뒤 정리한다. 각 GPU의 `/data/ComfyUI/input/fluction`도 `comfyui-cleanup.timer`가 1시간 뒤 정리한다.

## 6. 검열 처리 순서

1. 프롬프트를 NFKC와 공백 기준으로 정규화한다.
2. 활성 단어마다 한 번씩 분류별 가중치를 합산한다. 선정성·폭력성·미성년자 등 서로 다른 분류를 즉시 차단 점수에 섞지 않는다.
3. 선정성(`sexual`) 점수만 기본 15점 이상이면 AI 모델을 호출하지 않고 차단한다. 이전 정책의 합산 `blockThreshold` 값은 사용하지 않으며, 새 `sexualBlockThreshold`가 없는 기존 문서는 15점을 적용한다. 기존 단어·가중치·활성 설정은 보존한다.
4. 즉시 차단되지 않은 요청에서 폭력·무기(`violence`) 또는 학생·나이 등 미성년자(`minors`) 신호가 있으면 점수 크기와 관계없이 `Qwen3Guard-Gen-0.6B`가 맥락을 검토한다. 그 외 요청은 기존 로컬 AI 검토 점수 기준을 적용한다.
5. Qwen3Guard의 `Unsafe`만 차단하고 `Safe`와 `Controversial`은 생성한다.
6. Qwen3Guard 비활성화·timeout·장애 시 검토가 필요한 요청은 HTTP 503으로 일시 거절하며 크레딧 예약 전에 반환한다. 검토 대상이 아닌 일반 요청은 계속 처리한다. 전체 검열 비활성화와 명시적 관리자 우회 설정은 기존대로 유지한다.
7. 차단 기록은 원문 대신 SHA-256 해시, 점수, 매칭 규칙, 분류만 30일 동안 저장한다.

관리자 페이지에서 단어, 가중치, 분류, 차단 점수, 로컬 AI 검토 점수와 timeout을 변경할 수 있다. 단어별·분류별·전체 활성 상태는 편집 후 `변경사항 일괄 적용`으로 저장하며, `기본 정책 적용`은 사용자 정의 항목을 지우고 모든 기본 항목을 활성화한다.

### Qwen3Guard CPU 서비스 설치

GPU 서버의 두 GPU는 이미지 생성에 전용으로 두고 검열 모델은 CPU와 시스템 메모리에 상주시킨다. 상세 파일과 명령은 `moderation-service/README.md`를 따른다.

```bash
sudo install -d -m 0755 /data/fluction-moderation /etc/fluction
/usr/bin/python3 -m venv /data/fluction-moderation/venv
/data/fluction-moderation/venv/bin/pip install --index-url https://download.pytorch.org/whl/cpu torch
/data/fluction-moderation/venv/bin/pip install -r moderation-service/requirements.txt
sudo install -m 0644 moderation-service/systemd/fluction-moderation.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now fluction-moderation
```

10개 고정 프롬프트 검증은 `moderation-service/benchmark.py`로 수행한다. 이 스크립트는 원문을 파일에 저장하지 않고 허용/차단 일치율과 평균·중앙값·p95 응답 시간만 출력한다.

## 7. 이미지 접근 정책

- Web은 LB의 이미지 결과에서 GPU 노드와 파일명을 추출한 뒤 `GeneratedImageAccess`에 작업 소유자와 함께 최대 1시간 저장한다.
- 브라우저에는 `/api/image?job=<작업ID>&image=<순번>` 형식만 반환하며 GPU 주소, 파일명, 프롬프트를 노출하지 않는다.
- 이미지 API는 로그인 사용자와 작업 소유자가 일치하고 매핑이 만료되지 않은 경우에만 LB에서 이미지를 가져온다.
- 관리자는 본인이 생성한 이미지의 워터마크만 우회할 수 있으며, 다른 사용자의 이미지에는 일반 API로 접근할 수 없다.
- 소유권 확인, LB 조회 또는 워터마크 적용이 실패하면 원본을 반환하지 않고 404로 처리한다.
- GPU 생성이나 LB 작업이 실패하면 동시성 슬롯만 해제하고 일일·누적 사용량은 증가시키지 않는다.
- GPU 생성 후 브라우저 이미지 수신이 실패하면 최대 3회 재시도한다. 모두 실패한 작업은 10분 안에 이미지 접근 매핑을 원자적으로 폐기하고 일일·누적 사용량을 한 번만 환불한다.
- 회원 탈퇴 시 생성 기록과 이미지 접근 매핑을 함께 삭제한다.

## 8. 모니터링 스택

각 서버에 node_exporter를 설치하고 `monitoring/systemd/node-exporter.service`를 적용한다. DB 서버에는 MongoDB exporter를 9216 포트로 실행한다. GPU 서버에는 NVIDIA Container Toolkit을 설치한 후 `gpu-server/monitoring/docker-compose.yml`을 실행한다.

중앙 스택은 기존 Web/DB/LB/GPU에 합치지 않고 OpenStack에 별도 `monitoring-server`를 생성한다.

- 2 vCPU, RAM 4GB, 루트 디스크 50GB
- 기존 flavor에는 정확한 조합이 없으므로 `m1.monitoring(2 vCPU, 4096MB RAM, 50GB disk)`을 생성하거나 `m1.web` CPU/RAM에 50GB 부팅 볼륨을 사용
- 기본 20GB `m1.web` 루트 디스크에 중앙 스택을 직접 설치하지 않음
- Floating IP 없음. 현재 고정 IP는 `172.141.0.210`이며 SSH 보안그룹은 Web 서버 `172.141.0.248/32`에서 오는 연결만 허용
- 현재는 `~/.ssh/fluction-monitoring` 전용 키로 Web 서버를 경유해 접속한다. Tailscale auth key를 별도로 발급한 경우에만 노드 이름을 `monitoring-server`로 설정해 직접 접속을 추가
- 중앙 스택보다 먼저 node_exporter를 설치해 시작 시 자기 자신도 감시되게 한다.

Grafana 관리자 비밀번호는 실제 `.env` 또는 별도 런타임 비밀 파일에서만 설정한다. 값은 Git 추적 파일, Compose YAML, 운영 문서에 직접 기록하지 않는다.

모니터링 서버:

```bash
cd monitoring
cp .env.example .env
mkdir -p secrets
openssl rand -hex 32 | tr -d '\n' > secrets/monitoring_webhook_token
chmod 600 .env secrets/monitoring_webhook_token
docker compose config
docker compose pull
docker compose up -d
```

동일한 webhook token을 Web의 `/etc/fluction/web.env`에 넣는다. `monitoring/prometheus/prometheus.yml`의 MagicDNS 이름이 해당 Tailnet에서 해석되지 않으면 내부 IP로 변경한다.

Grafana와 Prometheus는 기본적으로 `127.0.0.1`에만 바인딩한다. 서버용 Tailscale 프로필로 전환한 로컬 PC에서 다음처럼 Web 서버를 경유하는 터널을 연다. 첫 번째 홉은 Web 서버 계정, 두 번째 홉은 모니터링 전용 키를 사용한다.

```bash
ssh -J ubuntu@100.111.72.3 \
  -i ~/.ssh/fluction-monitoring \
  -L 3001:127.0.0.1:3001 \
  -L 9090:127.0.0.1:9090 \
  ubuntu@172.141.0.210
```

GPU 서버 증설 시 `monitoring/prometheus/targets/node.yml`과 `dcgm.yml`에 항목을 추가하고 설정을 검증한 다음 reload한다.

```bash
docker compose exec prometheus promtool check config /etc/prometheus/prometheus.yml
docker compose exec prometheus promtool check rules /etc/prometheus/rules/fluction-alerts.yml
curl -fsS -X POST http://127.0.0.1:9090/-/reload
```

기본 경보:

- 모니터링 대상 2분 이상 응답 없음
- 디스크 여유 15% 미만 경고, 8% 미만 Critical
- 디스크 24시간 내 고갈 예측, inode 여유 부족
- 가용 메모리 15% 미만 경고, 8% 미만 Critical
- 비-GPU 서버 CPU 90% 경고, 98% Critical
- hwmon 시스템 온도 80°C 경고, 90°C Critical
- MongoDB 백업 30시간 이상 미성공 또는 보관 개수 불일치
- GPU 온도 82°C 경고, 88°C Critical, NVIDIA XID 오류
- LB가 GPU 슬롯을 비정상으로 판단
- 생성 대기열 10건 경고, 50건 Critical, 최장 대기 2분/10분
- LB 자체 브로커 DB+WAL 합계 512MiB 초과

GPU 서버 CPU는 수업과 별개로 SMT solver가 정상적으로 100%를 사용할 수 있으므로 CPU 포화 경보에서 제외한다. solver 또는 ComfyUI 프로세스를 모니터링 설치 과정에서 중지하거나 우선순위를 변경하지 않는다.

## 9. 검증

```bash
systemd-analyze verify /etc/systemd/system/nextjs-watchdog.service
systemd-analyze verify /etc/systemd/system/lb.service
logrotate --debug /etc/logrotate.d/mongodb
curl -fsS http://load-balancer:8000/metrics
curl -fsS http://user-trx50:9400/metrics
curl -fsS http://localhost:9090/-/ready
curl -fsS http://localhost:9093/-/ready
```
