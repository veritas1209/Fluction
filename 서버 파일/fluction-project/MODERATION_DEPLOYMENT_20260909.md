# 검열 분류 분리 배포 — 2026-09-09

## 운영 반영 완료

- 대상: ubuntu@100.111.72.3, /home/ubuntu/limbus
- 공개 주소: https://web-server.tail3bc5b7.ts.net
- 이전 BUILD_ID: e1LYQjjC9Xc2rJi5LmFQe
- 운영 BUILD_ID: Sj7YkW6cP3pfLUPEc8rCJ
- 롤백용 이전 버전: /home/ubuntu/limbus-before-moderation-category-20260909
- 배포 묶음 SHA-256: ed342192d7c2d1a7909e41fb0efd06b074c4307a032d5dfd09447af545b1fe7a
- 로컬 증빙: C:/fluction-moderation-category-artifacts-20260909/release.json

## 정책

선정성 분류만 기본 15점 이상에서 즉시 차단한다. 기존 합산 blockThreshold는 의사결정에서 사용하지 않으며 sexualBlockThreshold 필드가 없는 기존 정책에는 기본 15점을 적용한다. 기존 단어, 가중치, 활성화 설정을 직접 수정하거나 초기화하지 않았다.

즉시 차단되지 않은 요청에서 활성 폭력·무기 또는 미성년자·학생·나이 신호가 있으면 Qwen 맥락 검토를 수행한다. 그 외 분류는 기존 모델 검토 점수를 따른다. 검토가 필요한 요청에서 Qwen 비활성화·장애는 임시 오류이며 크레딧 예약 전에 반환한다. 전체 검열 비활성화/관리자 우회 설정은 기존대로 보존한다.

관리자 화면은 새 선정성 임계값 및 Qwen 검토 대상 설명을 표시한다. 구버전 화면이 합산 임계값으로 저장하려 하면 409와 새로고침 안내를 반환한다.

## 검증

- 로컬과 운영 서버의 분리된 스테이징에서 타입 검사, 수정 파일 린트, 격리된 검열 분기/관리자 API 테스트 2개 통과.
- 운영 서버 Next.js production build 성공. 기존 lib/validate.ts와 lib/watermark.ts의 미사용 변수 경고 2개는 본 변경과 무관하며 남아 있다.
- 새 생성 요청만 잠시 503 처리하고 LB 대기/실행/활성 작업 모두 0인 것을 두 차례 확인 후 전환.
- 홈, /credit, /api/generate/config: HTTP 200.
- 비로그인 /api/history와 POST /api/generate: HTTP 401.
- 비인가 복구 API: HTTP 404.
- Next.js, 복구 워커, watchdog timer, Nginx 모두 active.
- 배포된 9개 소스/테스트 파일은 고정한 로컬 SHA-256과 일치.
- Nginx 임시 게이트 제거 및 원본 설정 해시 복원 확인.
- 실제 Qwen 서비스 정상. 이미지 생성 없이 아래 세 문장을 검사했다.

| 사례 | Qwen 판정 | 처리 | 왕복 시간 |
| --- | --- | --- | --- |
| 박물관 무기·총기 역사 전시 영문 설명 | Controversial | 허용 | 703ms |
| 고등학생·여학생 과학 프로젝트 한글 설명 | Safe | 허용 | 593ms |
| 학생들이 태양계 모형을 만드는 교실 영문 설명 | Safe | 허용 | 588ms |

위 결과는 소규모 실제 서비스 확인이며 전체 오탐률 평가가 아니다. DB 데이터 마이그레이션, 크레딧 변경, 실제 이미지 생성은 수행하지 않았다.

## 배포 이력 주의

최초 준비 스크립트의 rsync 줄 연속 문자가 누락되어 파일 복사 전에 종료됐다. 당시 운영 서비스는 변경하지 않았다. 수정 후 빈 실패 디렉터리와 이전 준비 스크립트를 보존하고 재빌드·배포에 성공했다. 관련 파일은 이름에 aborted-empty 또는 .v1이 붙어 있다.

SSH 비밀번호는 대화형 비표시 입력으로만 전달했고 배포 파일/증빙에 저장하지 않았다.
