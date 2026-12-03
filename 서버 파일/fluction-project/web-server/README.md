# FLUCTION 웹 서버

Next.js App Router 기반 사용자 화면과 API입니다. 회원 인증, 이미지 생성 요청, 검열 연동, 크레딧 정산, 작업 복구, 내 기록 및 원본 다운로드를 담당합니다.

공개 소스 기준은 2026-12-03 운영 배포본 동기화입니다. FLUX.3·FLUX.2 호환 경로, 확장 프롬프트 재검토, GPU 일시 중지 안내, 반응형 UI와 패널 도트 스포트라이트를 포함합니다.

[서비스 소개·시연](../../../README.md) · [운영 가이드](../OPERATIONS.md) · [FLUX.3 통합 기록](../RELEASE-20261029.md)

## 실행 환경

- Node.js: `.nvmrc`의 `22.23.4`가 이 공개 릴리즈의 재현 기준입니다.
- 패키지 설치: `pnpm-lock.yaml`과 `pnpm-workspace.yaml`을 함께 사용합니다.
- MongoDB, LB·검열 API, GPU 생성 런타임은 별도로 준비합니다.
- 실제 모델 가중치·노드 설정·인증정보는 공개 소스에 포함하지 않습니다.

## 환경 설정

[web.env.example](../system-configs/web.env.example)을 참고하여 로컬 환경파일 또는 외부 환경변수를 준비합니다. 예시 토큰은 실제 인증정보로 사용하지 않습니다.

| 항목 | 용도 |
| --- | --- |
| `MONGODB_URI` | 사용자·세션·크레딧·작업 데이터 저장 |
| `JWT_PRIVATE_KEY_FILE`, `JWT_PUBLIC_KEY_FILE` | 저장소 밖의 ES256 키 파일 경로 |
| `JWT_PUBLIC_KEY` | 미들웨어의 세션 서명 검증 |
| `LB_URL`, `LB_SHARED_TOKEN` | 생성 LB 연결 및 인증 |
| `MODERATION_URL`, `MODERATION_SHARED_TOKEN` | 프롬프트 검열 연결 및 인증 |
| `GENERATION_PIPELINE_TOKEN` | 확장 프롬프트 재검토의 전용 인증 |
| `FLUCTION_GENERATION_ENGINE` | `flux3` 또는 `flux2` 경로 선택 |
| `ORIGINAL_STORAGE_DIR` | 원본 이미지 보관 경로 |

JWT 키는 자동 생성하지 않습니다. ES256 PKCS#8 개인키·SPKI 공개키를 별도 발급하고 Linux 개인키 권한은 `0640` 이하로 제한합니다. 미들웨어의 공개키는 동일한 키 쌍을 사용합니다. 환경파일·키·토큰·운영 DB·사용자 이미지는 커밋하지 않습니다.

## 개발 및 빌드

필요한 외부 서비스와 환경변수를 준비한 후 이 폴더에서 실행합니다.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

프로덕션 빌드와 실행은 다음과 같습니다.

```bash
pnpm build
pnpm start
```

운영 배포에는 외부 환경파일을 주입하는 systemd 설정 예시를 참고합니다. 비공개 배포 도구와 GPU ON/OFF 제어 코드는 포함하지 않습니다.

## 주요 코드

| 경로 | 내용 |
| --- | --- |
| `app/` | 랜딩·생성·회원·관리자 화면과 API |
| `components/` | 생성 패널, 설정, 헤더, 그래픽 효과 |
| `lib/generation-profile.ts` | 엔진·생성 모드·스텝 설정 |
| `lib/generation-client.ts` | 상태 조회·재연결·오류 복구 |
| `lib/credits.ts` | 비용 계산·예약·정산 |
| `lib/moderation.ts` | 단어 점수·Qwen 검열·차단 사유 |
| `lib/original-store.ts` | 원본 이미지 저장·조회 |
| `lib/retention-policy.ts` | FREE 7일·PRO 30일 보관 |
| `models/` | 사용자·세션·작업·크레딧 모델 |

## 인증·검열·원본 접근

서버의 `WebSession`에서 세션을 관리하고, 로그아웃 시 해당 세션을 폐기합니다. 비밀번호 변경·복구 시 이전 세션을 무효화합니다. PRO 권한과 크레딧 비용은 서버에서 확인합니다.

검열 기본 정책은 선정성 점수 15점 즉시 차단과 그 외 요청의 Qwen 검토입니다. 전체 검열 비활성화와 관리자 우회는 서버 측 정책을 따릅니다. 확장 프롬프트도 재검토하며, 검열 서비스 장애를 차단 판정과 구분합니다.

참조 이미지의 PNG·JPEG·WebP 시그니처와 디코딩 결과를 검사하고 SVG 입력을 제한합니다. 이미지·원본 API는 사용자 소유권과 보관 만료를 확인합니다.

## 검증 도구

테스트는 `lib/*.test.ts`와 `scripts/test-*.ts`에 있습니다. `scripts/run-reliability-tests.mjs`는 `FLUCTION_TEST_MONGOD`가 가리키는 로컬 MongoDB 실행 파일로 격리 DB를 생성합니다. 운영 DB URI와 운영 키는 테스트에 전달하지 않습니다.

과거 보안 업데이트와 QA 결과는 [레거시 운영 기록](<../../../프라이빗클라우드 구축 운영/레거시/운영 기록/README.md>)에 보관합니다.
