# Fluction 모니터링 정책

## 1. 중앙 스택 배치

중앙 Prometheus, Alertmanager, Grafana는 OpenStack의 별도 `monitoring-server` 인스턴스에 둔다.

- 최소 사양: 2 vCPU, RAM 4GB, 루트 디스크 50GB
- 현재 flavor에는 50GB 조합이 없으므로 `m1.monitoring(2 vCPU, 4096MB, 50GB)`을 추가하거나 `m1.web` 사양에 50GB 부팅 볼륨을 사용한다.
- `m1.web`의 기본 20GB 루트 디스크는 Prometheus 20GB retention과 OS 여유 공간을 함께 확보할 수 없어 사용하지 않는다.
- 권장 OS: Ubuntu Server LTS
- Prometheus 보존: 최대 30일 또는 20GB 중 먼저 도달하는 조건
- 네트워크: Tailscale과 OpenStack 내부망에서만 접근
- 외부 Floating IP와 인터넷 공개 포트는 사용하지 않는다.
- Grafana 관리자 비밀번호는 `/opt/fluction-monitoring/.env`에만 저장한다.

2026-09-01 점검 기준 OpenStack compute에는 vCPU 11개, RAM 21,168MB, 디스크 817GB가 남아 있어 전용 인스턴스 생성 여유가 충분하다. 현재 VM은 web-server, db-server, load-balancer 3개이며 GPU 서버는 별도 물리 서버다.

controller와 compute 물리 장비는 동일 사양으로 전달받았다. Nova가 보고한 compute 호스트명은 `compute-PowerEdge-T360`이므로 현재 확인 가능한 모델 근거는 PowerEdge T360이며, controller의 정확한 서비스 태그와 모델은 다음 현장 점검 때 `dmidecode`로 확인한다. 현재 Nova에는 compute 한 대만 하이퍼바이저로 집계되므로 인스턴스 용량 계획은 두 물리 장비의 합산 사양이 아니라 Nova가 보고한 실제 가용 자원을 기준으로 한다.

## 2. 수집 구조

- 모든 서버: node_exporter, 15초 간격
- LB 자체 API: 10초 간격
- GPU 서버: NVIDIA DCGM Exporter, 10초 간격
- MongoDB: mongodb_exporter, 30초 간격
- 중앙 스택 자신도 node_exporter로 감시한다.
- controller/compute는 이번 서비스 경보의 필수 대상이 아니며, OpenStack 수업 운영 경보를 추가할 때 별도 그룹으로 편입한다.

대상은 `prometheus/targets/*.yml`에서 관리한다. GPU 서버 증설 시 `node.yml`과 `dcgm.yml`에 한 항목씩 추가한 뒤 Prometheus reload API를 호출한다.

## 3. 경보 등급

- `warning`: 곧 조치가 필요하지만 서비스가 즉시 중단되지는 않은 상태
- `critical`: 서비스 중단, 데이터 손실, 하드웨어 손상 가능성이 있어 즉시 확인할 상태
- Critical은 30분마다, Warning은 4시간마다 반복 전달한다.
- 동일 인스턴스와 범주의 Critical이 발생하면 중복 Warning은 억제한다.
- firing과 resolved 모두 Web webhook을 거쳐 Admin 페이지에 저장한다.
- 해결된 경보는 30일 뒤 MongoDB TTL로 자동 삭제한다.

## 4. 기본 임계값

| 영역 | Warning | Critical |
|---|---:|---:|
| 대상 응답 없음 | - | 2분 |
| 디스크 여유 | 15% 미만 10분 | 8% 미만 5분 |
| 디스크 24시간 내 고갈 예측 | 6시간 추세 기준 | - |
| inode 여유 | 15% 미만 15분 | 8% 미만 5분 |
| 메모리 여유 | 15% 미만 10분 | 8% 미만 5분 |
| 비-GPU 서버 CPU | 90% 초과 10분 | 98% 초과 10분 |
| 시스템 hwmon 온도 | 80°C 초과 10분 | 90°C 초과 2분 |
| GPU 온도 | 82°C 초과 5분 | 88°C 초과 2분 |
| GPU XID | - | 최근 5분 새 오류 발생 |
| GPU VRAM | 98% 초과 30분 | - |
| 생성 큐 | 10건 초과 5분 | 50건 초과 2분 |
| 가장 오래된 대기 작업 | 2분 초과 | 10분 초과 |
| LB 브로커 DB+WAL | 512MiB 초과 15분 | 1GiB 초과 10분 |
| MongoDB 백업 | 보관 개수 불일치 | 30시간 미성공 |

GPU 서버의 CPU는 SMT solver가 정상적으로 장시간 100%를 사용할 수 있으므로 CPU 포화 경보에서 제외한다. 대신 시스템 온도, 메모리, 디스크, GPU 온도, XID, VRAM과 ComfyUI health를 감시한다.

## 5. 로그와 메트릭의 역할 분리

Prometheus에는 수치와 상태만 저장한다. 애플리케이션 원문 로그를 Prometheus에 넣지 않는다. 서비스 로그는 각 서버 journald 용량 제한 정책으로 보관하고, Admin 페이지에는 Alertmanager가 확정한 이슈만 전달한다. Loki 같은 중앙 로그 수집은 현재 규모에서는 도입하지 않으며 필요 시 7일 보존의 별도 단계로 검토한다.

## 6. 운영 원칙

- exporter 설치는 서비스 프로세스를 재시작하지 않는다.
- GPU DCGM Exporter 적용 중 ComfyUI와 SMT solver 프로세스를 중단하거나 우선순위를 바꾸지 않는다.
- Prometheus 설정은 `promtool check config`와 `promtool check rules` 통과 후 reload한다.
- Grafana와 Prometheus UI는 `127.0.0.1` 바인딩 + SSH 터널을 기본값으로 한다.
- Tailscale 직접 접근이 필요할 때만 `.env`의 `MONITORING_BIND_ADDRESS`를 해당 노드의 Tailscale IP로 설정한다.
