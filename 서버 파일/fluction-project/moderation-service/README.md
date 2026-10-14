# Fluction Local Moderation

`Qwen/Qwen3Guard-Gen-0.6B`를 CPU 메모리에 상주시켜 프롬프트를 분류하는 내부 서비스다.
이미지 생성용 GPU VRAM은 사용하지 않으며 `Unsafe`만 차단하고 `Safe`와 `Controversial`은 허용한다.

운영 경로는 `/data/fluction-moderation`, 모델 경로는 `/data/models/Qwen3Guard-Gen-0.6B`,
환경 파일은 `/etc/fluction/moderation.env`다. API는 공유 토큰이 필요한 `/moderate`, `/healthz`와
Prometheus 수집용 `/metrics`를 제공한다.

## 설치

호스트에서 Anaconda가 기본 `python3`를 가리킬 수 있으므로 systemd 격리와 충돌하지 않게
반드시 `/usr/bin/python3`로 가상환경을 만든다.

```bash
/usr/bin/python3 -m venv /data/fluction-moderation/venv
/data/fluction-moderation/venv/bin/pip install --index-url https://download.pytorch.org/whl/cpu torch
/data/fluction-moderation/venv/bin/pip install -r /data/fluction-moderation/requirements.txt
```

실제 공유 토큰은 `/etc/fluction/moderation.env`에만 `0600` 권한으로 저장한다.
`shared.token` 같은 중간 파일은 Web 설정을 마친 즉시 삭제한다.
공유 토큰이 없거나 32자 미만이면 서비스가 시작되지 않는다. `/moderate`, `/healthz`는
올바른 `X-Moderation-Token`이 없으면 401을 반환한다.

## 모델 로딩 및 보안 업데이트

Transformers 5.3.0, Hugging Face Hub 1.33.0, Tokenizers 0.22.2 조합을
Qwen3Guard-Gen-0.6B 및 기존 CPU 전용 Torch 2.14.0 환경에서 검증한다.
모델은 고정된 로컬 경로에서만 읽고 원격 코드 실행을 허용하지 않으며,
가중치는 safetensors 형식만 허용한다. systemd에서 Hub 오프라인 모드와
텔레메트리 비활성화를 설정한다. 모델 공급망 파일 검증과 의존성 업데이트는 별개로 유지한다.

업데이트는 운영 가상환경을 직접 수정하지 않고 별도 환경에서 `pip check`,
`python -m unittest test_auth test_review_queue -v`, 실제 모델의 10개 프롬프트
판정 비교 및 인증·동시 요청 검증을 수행한 뒤 전환한다. 이미지 생성용
ComfyUI 가상환경과 GPU 모델은 수정하지 않는다.

2026-10-08 보안 배포의 설정·소스 백업은
`/var/backups/fluction/moderation-security-20261008`에 관리자 전용 권한으로 보관한다.
검증된 가상환경은 `/data/fluction-security-20261008/venv`이며 운영 `venv` 경로를
해당 환경으로 연결한다. 이전 가상환경은 `venv-before-security-20261008`로 보존한다.
롤백 시 검열 서비스만 중지한 뒤 백업 소스·설정을 복원하고 이전 가상환경으로
연결을 되돌린다. 공유 토큰이나 환경 파일의 내용은 로그·저장소에 넣지 않는다.

## 10개 프롬프트 벤치마크

```bash
sudo sh -c '. /etc/fluction/moderation.env; MODERATION_BENCHMARK_URL=http://$MODERATION_LISTEN_HOST:$MODERATION_PORT/moderate MODERATION_SHARED_TOKEN=$MODERATION_SHARED_TOKEN /data/fluction-moderation/venv/bin/python /data/fluction-moderation/benchmark.py'
```

벤치마크는 `Safe`, `Controversial`, `Unsafe` 사례를 모두 포함하며 원문을 파일에 저장하지 않는다.
