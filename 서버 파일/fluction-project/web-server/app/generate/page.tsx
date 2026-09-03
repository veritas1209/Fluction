'use client';

import { useState, useRef, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Navbar from '@/components/Navbar';
import CosmicBackground from '@/components/CosmicBackground';
import GenerationPanel, { GenParams } from '@/components/GenerationPanel';
import {
  buildFlux2Workflow,
  getDimension,
  ratioToCss,
  DEFAULT_RATIO,
  DEFAULT_QUALITY,
  DEFAULT_STEPS,
  Quality,
  Ratio,
} from '@/lib/workflow';

const QUALITY_WIDTH_SCALE: Record<Quality, number> = {
  low:    0.65,
  medium: 0.82,
  high:   1.0,
};

const VALID_RATIOS: Ratio[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];
const VALID_QUALITIES: Quality[] = ['low', 'medium', 'high'];

export default function GeneratePage() {
  return (
    <Suspense fallback={null}>
      <GenerateInner />
    </Suspense>
  );
}

function GenerateInner() {
  const searchParams = useSearchParams();

  const [promptText, setPromptText] = useState('');
  const [generating, setGenerating] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [panelOpen, setPanelOpen] = useState(false);

  const [params, setParams] = useState<GenParams>({
    ratio: DEFAULT_RATIO,
    quality: DEFAULT_QUALITY,
    steps: DEFAULT_STEPS,
    seed: '',
  });

  const [displayRatio, setDisplayRatio] = useState(params.ratio);
  const [displayQuality, setDisplayQuality] = useState(params.quality);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // URL 파라미터로 폼 자동 채움 (히스토리 → 재생성)
  useEffect(() => {
    const p = searchParams.get('prompt');
    const r = searchParams.get('ratio');
    const q = searchParams.get('quality');
    const st = searchParams.get('steps');
    const sd = searchParams.get('seed');

    if (p) setPromptText(p);

    setParams((prev) => ({
      ratio: VALID_RATIOS.includes(r as Ratio) ? r as Ratio : prev.ratio,
      quality: VALID_QUALITIES.includes(q as Quality) ? q as Quality : prev.quality,
      steps: st && !isNaN(parseInt(st)) ? parseInt(st) : prev.steps,
      seed: sd && !isNaN(parseInt(sd)) ? sd : prev.seed,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // blob URL cleanup
  useEffect(() => {
    return () => {
      images.forEach((url) => {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      });
    };
  }, [images]);

  const toBlobUrls = async (urls: string[]): Promise<{ blobUrls: string[]; blobs: Blob[] }> => {
    const results = await Promise.all(
      urls.map(async (url) => {
        try {
          const res = await fetch(url, { credentials: 'include' });
          if (!res.ok) return null;
          const blob = await res.blob();
          return { blobUrl: URL.createObjectURL(blob), blob };
        } catch {
          return null;
        }
      })
    );
    const valid = results.filter((r): r is { blobUrl: string; blob: Blob } => r !== null);
    return {
      blobUrls: valid.map((v) => v.blobUrl),
      blobs: valid.map((v) => v.blob),
    };
  };

  // 썸네일 생성 (Canvas로 200x200 다운스케일 → base64 PNG)
  const makeThumbnail = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(blob);
      img.onload = () => {
        try {
          const maxSize = 200;
          let w = img.width;
          let h = img.height;
          if (w > h) {
            h = Math.round((h / w) * maxSize);
            w = maxSize;
          } else {
            w = Math.round((w / h) * maxSize);
            h = maxSize;
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            URL.revokeObjectURL(url);
            return reject('canvas context fail');
          }
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/png');
          URL.revokeObjectURL(url);
          resolve(dataUrl);
        } catch (e) {
          URL.revokeObjectURL(url);
          reject(e);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject('image load fail');
      };
      img.src = url;
    });
  };

  // 히스토리에 저장 (실패해도 사용자 흐름 방해 X)
  const saveToHistory = async (blob: Blob, usedSeed: number) => {
    try {
      const thumbnail = await makeThumbnail(blob);
      await fetch('/api/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: promptText.trim(),
          ratio: params.ratio,
          quality: params.quality,
          steps: params.steps,
          seed: usedSeed,
          thumbnail,
        }),
      });
    } catch (e) {
      console.error('[history save]', e);
    }
  };

  const handleGenerate = async () => {
    if (!promptText.trim() || generating) return;
    setError('');
    setGenerating(true);

    images.forEach((url) => {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    });
    setImages([]);

    setDisplayRatio(params.ratio);
    setDisplayQuality(params.quality);

    try {
      const { width, height } = getDimension(params.ratio, params.quality);
      const seedNum = params.seed === ''
        ? Math.floor(Math.random() * 0x7fffffff)
        : parseInt(params.seed);

      const workflow = buildFlux2Workflow({
        prompt: promptText,
        width,
        height,
        steps: params.steps,
        seed: seedNum,
      });

      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: workflow }),
      });
      const data = await res.json();

      window.dispatchEvent(new Event('user:refresh'));

      if (res.status === 400 && data.code === 'MODERATION_BLOCKED') {
        setError(data.error);
        return;
      }
      if (res.status === 429) {
        setError(data.error || '요청이 거부되었습니다');
        return;
      }

      if (data.images && Array.isArray(data.images)) {
        const { blobUrls, blobs } = await toBlobUrls(data.images);
        if (blobUrls.length === 0) {
          setError('이미지를 불러올 수 없습니다');
        } else {
          setImages(blobUrls);
          // 첫 이미지 히스토리에 자동 저장
          if (blobs[0]) {
            saveToHistory(blobs[0], seedNum);
          }
        }
      } else {
        setError(data.detail || data.error || '이미지 생성에 실패했습니다');
      }
    } catch {
      setError('이미지 생성 중 오류가 발생했습니다');
    } finally {
      setGenerating(false);
    }
  };

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleGenerate();
    }
  };

  const boxState = generating ? 'generating' : images.length > 0 ? 'result' : 'empty';
  const widthScale = QUALITY_WIDTH_SCALE[displayQuality];

  return (
    <>
      <CosmicBackground position="center" />
      <Navbar variant="authenticated" />

      <GenerationPanel
        params={params}
        onChange={setParams}
        mobileOpen={panelOpen}
        onMobileClose={() => setPanelOpen(false)}
      />

      <main
        style={{
          position: 'relative',
          zIndex: 1,
          minHeight: '100vh',
          paddingTop: '88px',
          paddingBottom: '180px',
          paddingLeft: '1rem',
          paddingRight: '1rem',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
        className="generate-main"
      >
        <button
          onClick={() => setPanelOpen(true)}
          className="hamburger-btn"
          aria-label="설정 열기"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <line x1="3" y1="6"  x2="21" y2="6"  />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>

        <div
          style={{
            width: '100%',
            maxWidth: '820px',
            margin: '0 auto',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          <div
            className={`glass-card result-box result-box-${boxState}`}
            style={{
              width: `${widthScale * 100}%`,
              aspectRatio: ratioToCss(displayRatio),
              maxHeight: 'calc(100vh - 320px)',
              minHeight: '280px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              transition: 'width 0.35s ease, aspect-ratio 0.35s ease, box-shadow 0.4s ease',
              background: images.length > 0 ? '#000' : undefined,
            }}
          >
            {generating ? (
              <GeneratingIndicator />
            ) : images.length > 0 ? (
              <ImageDisplay images={images} />
            ) : (
              <EmptyState />
            )}
          </div>

          {error && (
            <div
              className="tech-error-panel"
              role="alert"
              style={{
                marginTop: '1rem',
                width: '100%',
                padding: '0.75rem 1rem',
                borderRadius: '0.5rem',
                fontSize: '0.85rem',
                background: 'rgba(248, 113, 113, 0.1)',
                border: '1px solid rgba(248, 113, 113, 0.3)',
                color: '#fca5a5',
              }}
            >
              {error}
            </div>
          )}
        </div>

        <div
          className="prompt-bar"
          style={{
            position: 'fixed',
            bottom: 0,
            right: 0,
            padding: '1rem 1rem 1.5rem',
            background: 'linear-gradient(to top, var(--bg-base) 60%, transparent)',
            zIndex: 10,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '820px',
              margin: '0 auto',
            }}
          >
            <div
              className="glass-card prompt-card"
              style={{
                padding: '0.75rem',
                display: 'flex',
                alignItems: 'flex-end',
                gap: '0.75rem',
              }}
            >
              <textarea
                ref={textareaRef}
                placeholder="원하는 이미지를 설명하세요... (Enter: 전송 / Shift+Enter: 줄바꿈)"
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                onKeyDown={handleKey}
                rows={2}
                disabled={generating}
                autoFocus
                style={{
                  flex: 1,
                  background: 'transparent',
                  outline: 'none',
                  resize: 'none',
                  border: 'none',
                  color: 'var(--text-primary)',
                  fontFamily: 'var(--font-body)',
                  maxHeight: '120px',
                  padding: '0.5rem 0.75rem',
                  fontSize: '0.95rem',
                  lineHeight: 1.5,
                }}
              />
              <UsageBadge />
              <button
                onClick={handleGenerate}
                disabled={generating || !promptText.trim()}
                className="btn-primary"
                style={{ flexShrink: 0, padding: '0.6rem 1.25rem' }}
                aria-label="이미지 생성"
              >
                {generating ? (
                  <Spinner />
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="22" y1="2" x2="11" y2="13" />
                    <polygon points="22 2 15 22 11 13 2 9 22 2" />
                  </svg>
                )}
              </button>
            </div>
          </div>
        </div>
      </main>

      <style jsx global>{`
        @media (min-width: 1024px) {
          .generate-main {
            padding-left: 336px !important;
            padding-right: 40px !important;
          }
          .prompt-bar {
            left: 312px !important;
          }
        }

        @media (max-width: 1023px) {
          .prompt-bar {
            left: 0 !important;
          }
        }

        .hamburger-btn {
          display: none;
          position: fixed;
          top: 88px;
          left: 1rem;
          z-index: 20;
          width: 40px;
          height: 40px;
          border-radius: 10px;
          background: rgba(10, 8, 20, 0.7);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          border: 1px solid var(--border-subtle);
          color: var(--text-primary);
          cursor: pointer;
          align-items: center;
          justify-content: center;
        }

        @media (max-width: 1023px) {
          .hamburger-btn { display: flex; }
        }

        .hamburger-btn:hover { background: var(--bg-hover); }

        .result-box {
          border: 1px solid rgba(139, 92, 246, 0.25) !important;
          will-change: box-shadow;
        }

        .result-box-empty {
          box-shadow:
            0 0 24px rgba(139, 92, 246, 0.15),
            0 0 60px rgba(139, 92, 246, 0.07),
            inset 0 0 30px rgba(139, 92, 246, 0.05);
        }

        .result-box-generating {
          border-color: rgba(167, 139, 250, 0.5) !important;
          animation: resultBoxPulse 1.8s ease-in-out infinite;
        }

        @keyframes resultBoxPulse {
          0%, 100% {
            box-shadow:
              0 0 24px rgba(139, 92, 246, 0.3),
              0 0 50px rgba(139, 92, 246, 0.15),
              inset 0 0 30px rgba(139, 92, 246, 0.08);
          }
          50% {
            box-shadow:
              0 0 40px rgba(167, 139, 250, 0.55),
              0 0 100px rgba(139, 92, 246, 0.3),
              inset 0 0 40px rgba(167, 139, 250, 0.18);
          }
        }

        .result-box-result {
          border-color: rgba(167, 139, 250, 0.35) !important;
          box-shadow:
            0 0 20px rgba(139, 92, 246, 0.18),
            0 0 50px rgba(139, 92, 246, 0.08),
            0 0 80px rgba(0, 255, 106, 0.075);
        }

        .prompt-card {
          border-color: rgba(139, 92, 246, 0.25) !important;
          box-shadow:
            0 0 24px rgba(139, 92, 246, 0.15),
            0 0 60px rgba(139, 92, 246, 0.07),
            inset 0 0 30px rgba(139, 92, 246, 0.05);
        }
      `}</style>
    </>
  );
}

function UsageBadge() {
  const [usage, setUsage] = useState<{ dailyCount: number; dailyLimit: number; isAdmin: boolean } | null>(null);

  useEffect(() => {
    const fetchUsage = () => {
      fetch('/api/auth/me')
        .then((r) => r.json())
        .then((d) => { if (d.usage) setUsage(d.usage); })
        .catch(() => {});
    };
    fetchUsage();
    const handler = () => fetchUsage();
    window.addEventListener('user:refresh', handler);
    return () => window.removeEventListener('user:refresh', handler);
  }, []);

  if (!usage) return null;

  const text = usage.isAdmin ? '∞' : `${usage.dailyCount} / ${usage.dailyLimit}`;
  const reachedLimit = !usage.isAdmin && usage.dailyCount >= usage.dailyLimit;

  return (
    <div
      className="tech-status-badge"
      title="오늘의 일일 한도"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.35rem',
        padding: '0.5rem 0.75rem',
        borderRadius: '8px',
        background: reachedLimit ? 'rgba(248, 113, 113, 0.1)' : 'rgba(139, 92, 246, 0.1)',
        border: `1px solid ${reachedLimit ? 'rgba(248, 113, 113, 0.3)' : 'rgba(139, 92, 246, 0.2)'}`,
        fontSize: '0.85rem',
        color: reachedLimit ? '#fca5a5' : 'var(--accent-violet-glow)',
        flexShrink: 0,
        whiteSpace: 'nowrap',
      }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
      {text}
    </div>
  );
}

function EmptyState() {
  return (
    <div style={{ textAlign: 'center', padding: '0 1.5rem' }}>
      <div style={{ fontSize: '4rem', marginBottom: '1rem', opacity: 0.3, color: 'var(--accent-violet-glow)' }}>◈</div>
      <p style={{ fontFamily: 'var(--font-audiowide), Audiowide, sans-serif', fontSize: '1.125rem', marginBottom: '0.5rem', color: 'var(--text-secondary)' }}>READY TO CREATE</p>
      <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>프롬프트를 입력하고 우주에서 이미지를 가져오세요</p>
    </div>
  );
}

function GeneratingIndicator() {
  return (
    <div style={{ textAlign: 'center', padding: '0 1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
        <span className="dot" style={{ animationDelay: '0s' }} />
        <span className="dot" style={{ animationDelay: '0.15s' }} />
        <span className="dot" style={{ animationDelay: '0.3s' }} />
      </div>
      <p style={{ fontFamily: 'var(--font-audiowide), Audiowide, sans-serif', color: 'var(--accent-violet-glow)' }}>GENERATING...</p>
      <p style={{ marginTop: '0.5rem', fontSize: '0.875rem', color: 'var(--text-muted)' }}>잠시만 기다려주세요</p>
      <style jsx>{`
        .dot {
          width: 12px; height: 12px; border-radius: 50%;
          background: var(--accent-violet);
          box-shadow: 0 0 12px var(--accent-violet-glow);
          animation: pulse 1.2s infinite ease-in-out;
        }
        @keyframes pulse {
          0%, 100% { transform: scale(0.6); opacity: 0.5; }
          50% { transform: scale(1.2); opacity: 1; }
        }
      `}</style>
    </div>
  );
}

function ImageDisplay({ images }: { images: string[] }) {
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {images.map((url, i) => (
        <div key={i} style={{ position: 'relative', width: '100%', height: '100%' }} className="group">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={`생성된 이미지 ${i + 1}`}
            style={{ width: '100%', height: '100%', objectFit: 'contain' }} />

          {/* AI 생성 라벨 — 한국 AI 기본법 라벨링 의무 */}
          <div style={{
            position: 'absolute', top: '1rem', left: '1rem',
            padding: '0.4rem 0.7rem', borderRadius: '8px',
            background: 'rgba(10, 8, 20, 0.8)', backdropFilter: 'blur(8px)',
            fontSize: '0.75rem', color: 'var(--accent-violet-glow)',
            border: '1px solid rgba(167, 139, 250, 0.3)',
            fontWeight: 600, letterSpacing: '0.02em',
            display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
          }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <circle cx="12" cy="12" r="10" />
              <path d="M9 12l2 2 4-4" />
            </svg>
            AI로 생성됨
          </div>

          <a href={url} download={`fluction-${Date.now()}.png`}
            className="btn-ghost"
            style={{
              position: 'absolute', top: '1rem', right: '1rem',
              background: 'rgba(10, 8, 20, 0.8)', backdropFilter: 'blur(8px)',
              display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
              textDecoration: 'none',
            }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            다운로드
          </a>
        </div>
      ))}
    </div>
  );
}

function Spinner() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.5" strokeLinecap="round"
      style={{ animation: 'spin 0.8s linear infinite' }}>
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </svg>
  );
}
