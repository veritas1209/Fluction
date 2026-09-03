# Monitoring

`docker-compose.yml`은 전용 OpenStack `monitoring-server`에서 Prometheus, Alertmanager, Grafana를 실행한다. 서버 exporter는 대상 서버에 별도로 설치한다.

운영 비밀값은 `.env`와 `secrets/monitoring_webhook_token`에 저장되며 둘 다 Git에서 제외된다. 상세 설치 순서와 무중단 적용 방법은 루트의 `OPERATIONS.md`를 따른다.

MongoDB exporter는 웹 애플리케이션 계정을 재사용하지 않는다. `admin` DB에 전용
`mongodb_exporter` 사용자를 만들고 `clusterMonitor@admin`, `read@local` 역할만
부여한 뒤 `systemd/mongodb-exporter.env.example` 형식으로 연결한다. 배포 후에는
두 번 이상의 수집 주기 동안 MongoDB 로그에 `Unauthorized`가 없는지 확인한다.

정책과 임계값은 `POLICY.md`, 동적 수집 대상은 `prometheus/targets/*.yml`에서 관리한다. GPU 서버를 추가할 때는 `node.yml`과 `dcgm.yml`에 대상을 추가하고 Prometheus를 reload한다.

## Grafana dashboards

Grafana의 `Fluction` 폴더에는 다음 코드 기반 대시보드가 자동 등록된다.

- `Fluction 전체 서버 현황`: 5대 서버의 가용성, CPU, 메모리, 디스크, 네트워크, 온도
- `Fluction GPU 및 생성 작업 현황`: DCGM GPU 지표, LB 큐, GPU 슬롯, 이미지 생성 처리 결과
- `Fluction DB · LB · 운영 현황`: MongoDB·백업, LB 처리량, Prometheus 저장소, 발생 중 경고

대시보드 JSON은 직접 편집하지 않고 `grafana/build-dashboards.mjs`를 수정한 뒤 다시 생성한다. `grafana/validate-dashboards.mjs`는 JSON 구조와 모든 PromQL을 검증한다.

Grafana에는 운영 Web 서비스의 현재 `admin` 세션만 접근할 수 있고, 화면 권한은 Viewer로 유지한다. 대시보드 변경은 `grafana/provisioning` 파일을 통해서만 배포한다.
