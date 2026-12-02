# FLUCTION

프라이빗 클라우드 기반 AI 이미지 생성 서비스입니다. OpenStack의 웹·로드밸런서·데이터베이스 서버와 GPU 추론 서버를 연결하여, 이미지 생성부터 결과 보관·다운로드까지 제공합니다.

[![FLUCTION 시연 영상](docs/images/demo-thumbnail.jpg)](https://youtu.be/KDYTCCKelGs)

**[시연 영상](https://youtu.be/KDYTCCKelGs)** · **[사용자 매뉴얼](docs/FLUCTION_사용자_매뉴얼.pdf)** · **[서비스 소스](<서버 파일/fluction-project>)** · **[클라우드 구축·운영 자료](<프라이빗클라우드 구축 운영/README.md>)**

## 주요 기능

- 텍스트로 이미지를 생성하고, 참조 이미지를 첨부하여 수정 방향을 지정합니다.
- FAST와 ADVANCED 모드에서 화면 비율·해상도·스텝·Seed를 설정합니다.
- 회원 가입·로그인·비밀번호 복구와 FREE·PRO 권한을 관리합니다.
- 생성 전 비용을 계산하고, 크레딧 예약·차감·실패 복구 및 중복 요청 방지를 처리합니다.
- 생성 대기열과 작업 ID 기반 상태 조회·재연결을 제공합니다.
- 입력 프롬프트와 확장 프롬프트를 검토하며, 차단 사유와 검열 서비스 장애를 구분하여 안내합니다.
- 내 기록에서 생성 결과를 확인하고 원본을 다운로드합니다. 원본 보관 기간은 FREE 7일, PRO 30일입니다.

FLUX.3 기준 FAST는 16스텝·100C이며, ADVANCED는 PRO 이상에서 10~40스텝을 조절할 수 있습니다. ADVANCED 기본값은 28스텝·150C이고, 선택한 해상도·참조 이미지·추가 스텝에 따라 비용이 달라집니다. FLUX.2 호환 경로도 소스에 유지합니다.

크레딧·PRO 안내 화면은 구현되어 있으며 **실제 결제 연동은 준비 중**입니다.

## 서비스 화면

![FLUCTION 이미지 생성 화면](docs/images/generation.png)

## 시스템 구성

OpenStack용 물리 서버 2대와 별도 GPU 서버 1대를 사용합니다. GPU 서버는 RTX 5090 2장으로 이미지 생성 작업을 처리하며, Qwen3Guard 검열 모델은 CPU에서 실행합니다.

```mermaid
flowchart LR
    U[사용자 브라우저] --> W[웹 서버<br/>Next.js · 회원 · 크레딧]
    W --> D[(MongoDB)]
    W --> M[Qwen3Guard<br/>프롬프트 검열]
    W --> L[로드밸런서<br/>생성 대기열 · 작업 관리]
    L --> G[GPU 서버<br/>ComfyUI · FLUX]
    G --> W
    W --> S[원본 저장소<br/>보관 · 다운로드]
```

| 영역 | 사용 기술 |
| --- | --- |
| 클라우드·운영 | OpenStack, Linux, Nginx, systemd |
| 웹 | Next.js 15, React 19, TypeScript, Tailwind CSS, Three.js |
| 데이터·인증 | MongoDB, Mongoose, ES256 JWT 및 서버 측 세션 |
| 이미지 생성 | ComfyUI, FLUX.3, FLUX.2 호환 워크플로 |
| 검열·대기열 | Qwen3Guard, Python, FastAPI, SQLite 작업 브로커 |
| 모니터링 | Prometheus, Grafana, Alertmanager, NVIDIA DCGM Exporter |

## 저장소 구성

```text
.
├── README.md
├── docs/                              # 매뉴얼·서비스 화면·소스 정리 기록
├── 서버 파일/
│   └── fluction-project/               # 현재 공개 릴리즈 소스
│       ├── web-server/                 # 사용자 화면·API·인증·크레딧
│       ├── lb/                         # 생성 대기열·GPU 배정
│       ├── moderation-service/         # 프롬프트 검열
│       ├── gpu-server/                 # 워크플로·서비스 설정 예시
│       ├── db-server/                  # 백업·복구 설정 예시
│       ├── monitoring/                 # 지표·대시보드·알림
│       └── system-configs/             # 웹·운영 설정 예시
└── 프라이빗클라우드 구축 운영/
    └── 레거시/
        ├── 초기 FLUCTION/              # 최초 커밋의 공개용 보관본
        ├── 보고서/                     # 초기 구축·운영 PDF 9개
        └── 운영 기록/                  # 과거 릴리즈 검증·작업 기록
```

공개 소스 기준은 **2026-11-04 릴리즈(`9d95a85`)**이며, 이 안내와 시연 자료는 2026-12-02에 정리했습니다. 운영 서버의 이후 변경분은 다음 소스 동기화에서 반영합니다. [정리 내역](docs/REPOSITORY-20261202.md)

## 실행·운영 안내

[웹 개발 환경](<서버 파일/fluction-project/web-server/README.md>)과 [운영 구성 가이드](<서버 파일/fluction-project/OPERATIONS.md>)를 먼저 확인해 주세요. 웹·DB·LB·검열 서비스와 GPU 모델을 준비해야 전체 생성 경로를 실행할 수 있습니다.

모델 가중치, 운영 환경파일, 개인키·비밀번호·공유 토큰, 운영 DB, 사용자 이미지, 비공개 GPU 제어 도구는 포함하지 않습니다. 필요한 모델은 공식 배포처의 이용 조건에 따라 별도로 준비하고, 실제 인증정보는 저장소 밖에서 관리합니다.

이전 구현과 구축 보고서는 [레거시 자료](<프라이빗클라우드 구축 운영/레거시/README.md>)에서 확인할 수 있습니다. 현행 구현을 확인할 때는 위의 서비스 소스와 릴리즈 기록을 기준으로 합니다.
