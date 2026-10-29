# FLUCTION web server

## 릴리즈 소스 기준

2026-10-29 운영 릴리즈를 반영했다. FLUX.3/FLUX.2 호환 경로, 확장 프롬프트 재검토, 검열 사유 안내 및 GPU 일시 중지 안내를 포함한다. 전체 변경 범위·재현 조건·검증 결과는 상위 폴더의 [릴리즈 기록](../RELEASE-20261029.md)을 참조한다.

공개본의 LB 기본 주소는 루프백이다. 분리 배포 시 `LB_URL` 등 환경변수를 실제 환경에 맞게 주입해야 한다. 개인키·토큰·운영 DB·실제 노드 주소·GPU ON/OFF 제어 도구는 이 저장소에 포함하지 않는다.

## Node.js 운영 기준

- 운영·빌드 기준: Node.js 22 LTS, 최소 `22.23.4`.
- `.nvmrc`는 검증한 보안 패치 버전 `22.23.4`를 지정한다. 이후 22.x 보안 업데이트 시 함께 갱신한다.
- Node 18·20은 지원 종료 상태이므로 기존 문서의 20.19 기준을 신규 배포에 사용하지 않는다.
- 2026-10-23 CVE-2026-111497 대응으로 실제 운영 프로세스의 `v22.23.4` 실행을 확인했다. Brotli 버전 표시가 `1.1.0`으로 유지되더라도 공식 수정 백포트가 포함된다.
- 검증 결과와 백업 범위: 저장소 루트의 `archive/node22-security-20261023`.

## 인증 키 및 운영 보안

JWT 키는 자동 생성하지 않는다. `JWT_PRIVATE_KEY_FILE`과 `JWT_PUBLIC_KEY_FILE`에 애플리케이션 디렉터리 밖의 ES256 PKCS#8 개인키·SPKI 공개키 절대 경로를 지정해야 한다. Linux 개인키 권한은 `0640` 이하로 제한하고 실행 계정이 읽을 수 있게 그룹을 설정한다. 미들웨어에는 동일한 공개키를 `JWT_PUBLIC_KEY` 환경변수로 주입한다. 줄바꿈은 실제 줄바꿈 또는 `\\n` 형식을 사용할 수 있다.

운영 환경변수와 키는 `/etc/fluction`에서 관리하며 저장소, 소스 사본, 클라이언트 번들에 포함하지 않는다. 키 교체 시 웹 서비스를 재시작하고 이전 세션의 거부 및 새 로그인 동작을 확인한다. 이전 앱으로 되돌리더라도 폐기한 개인키를 복원해서는 안 된다.

로그인 세션은 `WebSession` 컬렉션에서 만료 시각·사용자·JWT `jti`로 관리한다. 로그아웃은 해당 세션을 즉시 폐기하며 다른 기기의 세션을 유지한다. 비밀번호 변경·복구 시 사용자의 세션 버전이 증가하여 이전 세션을 모두 거부한다.

테스트만 `NODE_ENV=test`와 `FLUCTION_EPHEMERAL_TEST_KEYS=1`을 함께 지정하여 메모리 내 임시 키를 사용할 수 있다. `scripts/run-reliability-tests.mjs`는 지정한 로컬 `mongod`로 격리된 DB를 시작한다. 운영 DB URI나 운영 키를 테스트에 전달하지 않는다.

이미지 처리는 Sharp 0.35.5와 SVG 로더 차단을 사용한다. 참조 이미지의 선언 MIME뿐 아니라 PNG/JPEG/WebP 시그니처 및 디코딩 결과를 확인한다. 워터마크 글자는 SVG가 아닌 래스터로 렌더링한다.

의존성 설치에는 `pnpm-lock.yaml`과 `pnpm-workspace.yaml`을 함께 사용하며, 빌드 스크립트는 명시적으로 허용한 도구만 실행한다.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
