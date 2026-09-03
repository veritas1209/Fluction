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

## 10개 프롬프트 벤치마크

```bash
sudo sh -c '. /etc/fluction/moderation.env; MODERATION_BENCHMARK_URL=http://$MODERATION_LISTEN_HOST:$MODERATION_PORT/moderate MODERATION_SHARED_TOKEN=$MODERATION_SHARED_TOKEN /data/fluction-moderation/venv/bin/python /data/fluction-moderation/benchmark.py'
```

벤치마크는 `Safe`, `Controversial`, `Unsafe` 사례를 모두 포함하며 원문을 파일에 저장하지 않는다.
