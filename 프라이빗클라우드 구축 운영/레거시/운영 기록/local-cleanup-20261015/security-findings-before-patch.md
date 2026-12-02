# FLUCTION 보안 점검 보고서

- 대상: `https://web-server.tail3bc5b7.ts.net/`
- 점검일: 2026-10-08 (KST)
- 범위: 사용자·Pro 웹/API, 제공된 프로젝트 사본의 웹 서버·로드밸런서·모더레이션 서비스, 직접·전이 의존성
- 방법: OWASP Top 10 중심의 저빈도 블랙박스 요청, 인증·인가 및 세션 동작 검증, 정적 소스 검토, `pnpm audit --prod`, OSV API 대조
- 제외: 관리자 계정 기능, 대량 스캔·브루트포스·부하/DoS, 실제 RCE 페이로드 실행, 계정 삭제, 서버 OS·컨테이너 이미지 전체 SBOM

## 결론

즉시 대응이 필요한 항목은 두 가지다.

1. **Critical — 운영 JWT 개인키가 프로젝트 사본에 평문으로 존재하며 실제 운영 토큰을 서명할 수 있다.** 로컬 공개키로 운영 QA 토큰이 검증됐고, 같은 쌍의 개인키로 QA 사용자 본인의 5분 토큰을 서명했을 때 운영 `/api/auth/me`가 HTTP 200으로 수락했다. 토큰과 키 값은 저장하지 않았다.
2. **High — `sharp 0.35.4`의 librsvg 취약 버전이 로그인 사용자의 이미지 업로드 경로에서 도달 가능하다.** 파일의 실제 형식이 SVG여도 클라이언트가 MIME을 `image/png`로 선언하면 `sharp(...).metadata()`까지 처리된다. 공개 공지는 특정 glibc Linux 런타임 조건에서 RCE 가능성을 명시한다.

그 밖에 로그아웃 토큰 재사용, CSP/HSTS 누락, 내부 서비스 공유 토큰의 fail-open 동작을 Medium으로 분류했다. 입력 타입 오류의 500 응답과 사용자명 열거는 Low다.

| 심각도 | 수 | 항목 |
|---|---:|---|
| Critical | 1 | 운영 JWT 서명키 노출 및 세션 위조 확인 |
| High | 1 | `sharp`/librsvg 취약 경로에 원격 사용자 입력 도달 |
| Medium | 3 | 로그아웃 토큰 재사용, CSP/HSTS 누락, 내부 서비스 인증 fail-open |
| Low | 2 | 로그인 객체형 입력 500, 사용자명 열거 |

## SEC-001 — 운영 JWT 개인키로 세션 위조 가능

**심각도: Critical / 우선순위: P0**  
**OWASP: A02 Cryptographic Failures, A05 Security Misconfiguration, A07 Identification and Authentication Failures**

### 근거

- 애플리케이션은 작업 디렉터리의 `keys/private.pem`과 `keys/public.pem`을 직접 읽고, 없으면 새 쌍을 평문 파일로 생성한다: `web-server/lib/crypto/keys.ts:5-29`.
- 제공된 프로젝트 사본에 실제 개인키·공개키 파일이 존재한다.
- 운영 로그인에서 받은 ES256 JWT를 로컬 `public.pem`으로 검증하는 데 성공했다. 발급 수명은 86,400초다.
- 로컬 `private.pem`으로 **QA 사용자 본인의 식별자와 현재 sessionVersion만** 넣은 5분 토큰을 만들었고, 운영 `/api/auth/me`가 HTTP 200으로 수락했다.
- 개인키 값이나 생성한 토큰은 증거 파일에 기록하지 않았다.
- `.gitignore`는 `*.pem`과 `.env*`를 제외하지만, 배포 스테이지를 만드는 일부 `rsync` 명령은 `keys/`를 제외하지 않는다. 이전 스크립트 중에는 `.env*`도 제외하지 않는 복사 경로가 있다. 최신 스크립트는 `.env*`를 제외하지만 `keys/`는 계속 복사한다.

### 영향

프로젝트 사본, 스테이지 디렉터리, 백업 또는 배포 산출물 중 하나에 접근할 수 있는 공격자는 알려진 사용자 식별정보로 운영 세션을 서명할 수 있다. 권한은 토큰 클레임만이 아니라 API의 DB 조회에도 일부 의존하지만, 일반 사용자 세션 위조는 운영에서 확인됐다. 관리자 계정에 대한 위조는 시도하지 않았다.

### 조치

1. 현재 ES256 키를 **즉시 폐기하고 새 키로 교체**한다. 키 교체와 함께 모든 기존 세션을 무효화한다.
2. 개인키를 소스·작업 트리·스테이지·백업에서 제거하고 `/etc/fluction`의 root 전용 파일, systemd credential 또는 관리형 secret store에서 런타임에만 주입한다.
3. 배포/백업 스크립트가 `keys/`, `.env*`, `*.pem`, `*.key`, DB 백업 키를 기본 제외하도록 allowlist 패키징으로 바꾼다.
4. 해당 개인키가 복제됐을 수 있는 모든 호스트·스테이지·압축파일·AI 작업공간을 조사하고 비밀정보 노출 이력으로 취급한다.
5. 자동 secret scan과 CI 차단 규칙을 추가한다.

## SEC-002 — 취약한 `sharp` SVG 파서 경로 도달

**심각도: High / 우선순위: P0-P1**  
**OWASP: A06 Vulnerable and Outdated Components**  
**식별자: GHSA-wq5f-xc86-pv6w, CVE-2026-96889**

### 근거

- lockfile 기준 `sharp 0.35.4`이며 공지의 영향 범위 `<0.35.5`에 포함된다.
- 생성 API는 `File.type`만 JPEG/PNG/WebP인지 확인한 뒤 원시 바이트를 `sharp(...).metadata()`에 넘긴다: `app/api/generate/route.ts:101-110`.
- 실제 형식이 SVG인 110바이트의 무해한 파일을 `image/png`로 선언해 보냈다. 기존 requestId를 재사용해 생성·과금을 막았고, 서버는 이미지 정규화를 먼저 수행한 후 `REQUEST_ID_CONFLICT`를 반환했다: `route.ts:114-139`.
- 요청 전후 크레딧 53,270C와 생성 횟수 5가 동일했다.
- 공개 공지는 특정 glibc 기반 Linux 조건에서 librsvg 메모리 취약점이 RCE로 이어질 수 있으며 `sharp 0.35.5`가 수정 버전이라고 명시한다.

### 조치

1. `sharp >= 0.35.5`로 즉시 올리고 운영 바이너리에 포함된 librsvg가 2.63.2 이상인지 확인한다.
2. 임시 완화로 프로세스 시작 시 `sharp.block({ operation: ["VipsForeignLoadSvg"] })`를 적용한다.
3. 첫 디코딩 뒤 `metadata().format`이 `jpeg`, `png`, `webp` 중 하나인지 검증한다. 클라이언트 MIME이나 파일 확장자를 보안 판단에 사용하지 않는다.
4. 디코더는 비특권 별도 프로세스/컨테이너에서 실행하고 읽기 전용 파일시스템, 네트워크 차단, CPU·메모리·시간 제한을 건다.
5. 수정 후 MIME 위장 SVG가 `400 Unsupported reference image`로 끝나고 `sharp` SVG 로더에 도달하지 않는 회귀 테스트를 추가한다.

## SEC-003 — 로그아웃한 JWT가 24시간 동안 재사용 가능

**심각도: Medium / 우선순위: P1**  
**OWASP: A07 Identification and Authentication Failures**

### 근거

- 로그아웃 API는 브라우저 쿠키만 삭제한다: `app/api/auth/logout/route.ts:3-6`.
- 로그인 JWT 수명은 86,400초다.
- 로그아웃 전에 복사한 동일 토큰으로 로그아웃 후 `/api/auth/me`를 호출하자 HTTP 200이 반환됐다.
- 로그인할 때마다 토큰은 달라지지만, 서버 측 세션 폐기 또는 `jti` denylist가 없다.

### 영향

탈취된 JWT는 사용자가 로그아웃해도 만료까지 계속 사용할 수 있다. 공유 PC, 브라우저 확장, 로그 또는 프록시에서 토큰이 유출된 경우 사용자가 세션을 종료했다고 믿어도 공격자 접근은 유지된다.

### 조치

- 단일 세션 모델이면 로그아웃 시 `sessionVersion`을 증가시킨다.
- 다중 기기 세션을 유지하려면 JWT에 `jti`를 넣고 서버 측 세션 레코드를 폐기한다.
- 중요한 계정 변경 시 모든 세션 폐기 기능을 제공하고 액세스 토큰 수명을 짧게 줄인다.

## SEC-004 — CSP와 HSTS 누락

**심각도: Medium / 우선순위: P2**  
**OWASP: A05 Security Misconfiguration**

### 근거

- 운영 응답에 `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`는 있다.
- `Content-Security-Policy`와 `Strict-Transport-Security`는 없다.
- HTTP 요청은 HTTPS로 리다이렉트되고 TLS 1.3 인증서는 정상이다. 다만 최초 HTTP 접속에 대한 다운그레이드 방지는 HSTS가 있어야 브라우저에 고정된다.
- `X-Powered-By: Next.js`도 노출된다.

### 조치

- 리소스 목록에 맞춘 CSP를 먼저 `Content-Security-Policy-Report-Only`로 배포한 뒤 강제 모드로 전환한다. 가능하면 nonce 기반 스크립트 정책을 쓴다.
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`를 추가한다. 모든 하위 도메인이 HTTPS일 때만 `preload`를 검토한다.
- Next.js `poweredByHeader: false`를 설정한다.

## SEC-005 — 내부 서비스 공유 토큰이 비어 있으면 인증이 꺼짐

**심각도: Medium / 우선순위: P2**  
**OWASP: A05 Security Misconfiguration**

### 근거

- 로드밸런서는 `LB_SHARED_TOKEN` 기본값을 빈 문자열로 두고, 값이 있을 때만 인증한다: `lb/main.py:26,81-83`.
- 모더레이션 서비스도 같은 방식이다: `moderation-service/app.py:27,83-85`.
- 현재 배포 설정에는 토큰을 읽는 스크립트가 있어 실제 운영에서는 설정됐을 가능성이 높다. 내부 서비스 네트워크에 직접 접속하지 않아 운영 설정값 존재 여부는 확인하지 않았다.

### 조치

- 토큰이 비어 있으면 서비스 시작을 실패시키거나 모든 보호 엔드포인트를 503/401로 닫는다.
- 토큰 최소 길이와 주기적 회전을 강제하고, 서비스 간 mTLS 또는 네트워크 정책을 추가한다.
- 상태/메트릭처럼 공개 가능한 엔드포인트와 작업·이미지 엔드포인트의 인증 정책을 명시적으로 분리한다.

## SEC-006 — 로그인 입력 타입 검증 부재로 500 응답

**심각도: Low / 우선순위: P3**  
**OWASP: A03 Injection, A04 Insecure Design**

### 근거

- 로그인 API는 JSON에서 `username`, `password`를 꺼낸 뒤 문자열 타입 검증 없이 Mongoose와 bcrypt에 전달한다: `app/api/auth/login/route.ts:10-21`.
- 문자열 SQL/NoSQL 주입 시도는 401로 실패했다.
- `username`과 `password`에 객체를 넣은 요청은 인증 우회 없이 generic HTTP 500 `서버 오류`를 반환했다.

### 조치

- 요청 스키마에서 두 필드를 문자열로 제한하고 길이·정규화 규칙을 적용해 잘못된 타입은 400으로 반환한다.
- 예외 로그에 전체 요청 객체나 비밀번호가 남지 않도록 한다.

## SEC-007 — 사용자명 존재 여부 열거 가능

**심각도: Low / 우선순위: P3**  
**OWASP: A07 Identification and Authentication Failures**

### 근거

- `/api/auth/check-username`은 기존 사용자에 `available:false`, 없는 사용자에 `available:true`를 반환한다.
- 회원가입 UX상 의도된 기능일 수 있고, 인증 경로에는 분당 제한이 설정돼 있다.

### 조치

- 기능을 유지한다면 IP·기기·계정 단위 rate limit, 이상 징후 로깅, 대량 열거 경보를 둔다.
- 민감 계정명이나 이메일 기반 조회에는 동일 응답을 사용한다.

## 의존성/CVE 적용성

### Node 운영 의존성

`pnpm audit --prod --json` 결과는 운영 의존성 85개 기준 **High 4, Moderate 4, Critical 0**이다. 개수는 공개 공지 수이며 실제 원격 도달성 수와 다르다.

| 패키지 | 설치 버전 | 공지 | 패치 | FLUCTION 적용성 |
|---|---:|---|---:|---|
| sharp | 0.35.4 | GHSA-wq5f-xc86-pv6w / CVE-2026-96889 | 0.35.5 | **도달 확인. SEC-002** |
| next | 15.5.25 | CVE-2026-94543 | 15.5.27 | 버전 범위에는 포함. 공지는 Pages Router의 SSG/ISR가 조건이나 서비스는 App Router만 사용하므로 현재 소스에서 비적용 |
| next | 15.5.25 | CVE-2026-94484 | 15.5.27 | 버전 범위에는 포함. root catch-all + SSG/ISR가 조건이며 해당 라우트 없음 |
| postcss | 8.4.31 | CVE-2026-41305, CVE-2026-45623, CVE-2026-73646, CVE-2026-69153 | 8.5.23 이상 | Next.js 전이 의존성. 사용자 CSS/소스맵을 런타임 처리하는 경로가 없어 현재 원격 요청에는 비도달 |
| source-map-js | 1.2.1 | CVE-2026-93749 | 1.2.2 | 빌드 체인 경로. 공격자 제어 indexed source map을 런타임에 받는 기능 없음 |

Next.js와 빌드 체인 공지는 현재 코드 구조에서 재현 조건이 없지만, 다음 정기 배포에서 Next.js 15.5.27 이상과 해결된 전이 버전으로 올려 감사 결과를 0으로 만드는 편이 안전하다.

### Python 서비스

OSV 대조 결과:

- LB의 `fastapi 0.136.1`, `httpx 0.28.1`, `pydantic 2.13.4`, `uvicorn 0.46.0`: 조회된 공지 없음.
- 모더레이션의 `fastapi 0.116.1`, `huggingface-hub 0.34.4`, `safetensors 0.6.2`, `uvicorn 0.35.0`: 조회된 공지 없음.
- `transformers 4.55.4`: 중복 식별자를 합치면 여러 2025/2026 공지의 영향 범위에 포함된다. 가장 중요한 CVE-2026-4372는 악성 `config.json`을 `AutoModelForCausalLM.from_pretrained()`으로 로드할 때의 코드 실행 문제다.

현재 서비스는 고정된 `MODEL_PATH`를 `local_files_only=True`로 시작 시 한 번 로드하며 사용자가 모델 경로나 파일을 제공할 API가 없다: `moderation-service/app.py:158-170`. `Trainer`, LightGlue, `load_custom_generate`, `save_pretrained` 및 취약 변환기 호출도 사용하지 않는다. 따라서 웹 요청에서 직접 도달하는 경로는 확인되지 않았다. 다만 로컬 모델 디렉터리나 배포 공급망이 변조되면 CVE-2026-4372 조건과 겹치므로 `transformers >= 5.3.0` 호환성을 시험하고, 업그레이드 전까지 모델 파일 해시 고정·읽기 전용 마운트·모더레이션 계정의 최소 권한을 유지한다.

## OWASP Top 10 점검표

| 영역 | 결과 |
|---|---|
| A01 Broken Access Control | 사용자·Pro 범위에서 우회 미확인. 비로그인 API 401, 관리자 API 404, 이미지/히스토리 쿼리는 userId와 소유권으로 제한됨 |
| A02 Cryptographic Failures | TLS 1.3 및 Secure/HttpOnly/SameSite 쿠키는 양호. 운영 JWT 개인키 취급은 Critical |
| A03 Injection | 문자열 SQL/NoSQL 주입, 경로 탐색, 반사 XSS 우회 미확인. 객체 타입 로그인은 500만 유발 |
| A04 Insecure Design | 내부 서비스 인증이 환경변수 누락 시 fail-open. 복구 코드는 HMAC, 5회 제한, 10분 만료, rate limit 적용 |
| A05 Security Misconfiguration | CSP/HSTS 누락, Next.js 식별 헤더, 키/스테이지 복제 문제. 흔한 `.env`, `.git`, Swagger, actuator 경로는 외부 404 |
| A06 Vulnerable Components | `sharp` 경로 도달 확인. Next/PostCSS/source-map/Transformers는 버전 영향이나 현재 웹 요청 경로 비도달 |
| A07 Authentication Failures | 로그아웃 토큰 재사용 및 사용자명 열거. 로그인 쿠키 속성과 로그인 rate limit은 양호 |
| A08 Software/Data Integrity | lockfile 존재. 원격 소스맵 미노출. 로컬 모델과 JWT 키 배포 무결성 강화 필요 |
| A09 Logging/Monitoring | 모니터링·복구 API는 보호됨. 실제 SIEM 경보·로그 보존·비밀정보 마스킹은 서버 접근 없이 미확인 |
| A10 SSRF | 사용자 제공 URL을 서버가 가져오는 경로를 찾지 못함. LB/GPU 주소는 서버 설정에서만 결정됨 |

## 확인된 방어 통제

- 세션 쿠키: `Secure; HttpOnly; SameSite=Lax; Path=/`, 24시간.
- 인증 없이 `/api/auth/me`, `/api/history`, `/api/generate/active` 접근 시 401.
- Pro 계정으로 관리자 API 접근 시 리소스 숨김 방식의 404.
- CORS 공격 출처에 `Access-Control-Allow-Origin`을 반환하지 않음.
- 이미지와 히스토리 API는 DB에서 사용자 소유권을 확인함.
- 복구 코드는 HMAC 저장, `timingSafeEqual`, 5회 시도, 10분 만료, 이메일/IP rate limit 및 성공 시 sessionVersion 증가.
- TRACE 405, 경로 탐색 403, `.env`·`.git`·package manifest·API 문서 흔한 경로 외부 404.
- 공개 Next.js 번들에서 source map, `eval`/`new Function`, 명백한 비밀키를 찾지 못함.
- 무해한 SVG 경로 검증에서 생성·과금 변화 없음.

## 수정 순서와 완료 기준

1. **오늘:** JWT 키 교체, 전체 세션 무효화, 키 복제 위치 조사, `sharp 0.35.5+` 배포와 SVG 로더 차단.
2. **24시간 이내:** 실제 파일 형식 검증, 로그아웃 서버 폐기, 배포 allowlist와 secret scan 적용.
3. **다음 배포:** CSP/HSTS, 내부 서비스 fail-closed, Next.js/PostCSS/source-map 업데이트.
4. **호환성 검증 후:** Transformers 5.3.0+ 전환과 모델 해시 고정.

완료 검증은 다음 조건을 모두 만족해야 한다.

- 폐기된 개인키로 만든 QA 토큰이 401이고 새 키는 프로젝트/스테이지에 존재하지 않는다.
- 로그아웃 직전 토큰이 로그아웃 직후 401이다.
- MIME 위장 SVG가 디코더 전에 400으로 거부된다.
- `pnpm audit --prod`에 알려진 취약점이 없거나 비적용 예외가 문서화돼 있다.
- CSP Report-Only 위반을 정리한 뒤 강제 CSP와 HSTS가 모든 HTML/API 응답에 일관되게 붙는다.
- 내부 서비스가 공유 토큰 없이 시작되지 않는다.

## 증거 파일

- `security-session-findings.json`: 운영 키 일치, 제한된 QA 세션 서명 검증, 로그아웃 재사용, 사용자명 열거, MIME 위장 SVG 결과. 토큰·키 값 없음.
- `security-http-findings.json`: 헤더, 인증/인가, CORS, 흔한 노출 경로, 주입·경로 검증, 번들 검사 결과.
- `python-osv-audit.json`: Python top-level 의존성의 OSV 원문 대조 결과.

## 공개 공지

- sharp/librsvg: https://github.com/advisories/GHSA-wq5f-xc86-pv6w
- Next.js CVE-2026-94543: https://github.com/advisories/GHSA-4jqv-mc3x-m676
- Next.js CVE-2026-94484: https://github.com/advisories/GHSA-mcj8-r9mp-w47p
- PostCSS CVE-2026-41305: https://github.com/advisories/GHSA-qx2v-qp2m-jg93
- source-map-js CVE-2026-93749: https://github.com/advisories/GHSA-68fv-2mgg-jv7q
- Transformers CVE-2026-4372: https://github.com/advisories/GHSA-29pf-2h5f-8g72

## 제한과 해석

이 평가는 제공된 소스 사본과 단일 일반 사용자/Pro 계정으로 수행한 시점 점검이다. 관리자 전용 기능, 실제 운영 환경변수, 방화벽·네트워크 ACL, OS 패키지, 컨테이너 베이스 이미지, GPU 노드·DB 직접 접근은 검증하지 않았다. RCE·DoS 공지는 안전을 위해 악성 페이로드로 재현하지 않았고, 취약 버전과 실제 입력 도달 여부까지만 확인했다.
