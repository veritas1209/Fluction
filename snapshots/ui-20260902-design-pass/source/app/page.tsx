'use client';

import Navbar from '@/components/Navbar';
import FluctionSphere from '@/components/FluctionSphere';
import CosmicBackground from '@/components/CosmicBackground';
import Link from 'next/link';
import { useEffect, useState } from 'react';

// ─── 갤러리 데이터 ───
interface GalleryItem {
  src: string;
  prompt: string;
}

const galleryItems: GalleryItem[] = [
  // 위 3개 — 캐주얼 한국어
  { src: '/gallery/1.png', prompt: '신비로운 우주의 일출' },
  { src: '/gallery/2.png', prompt: '사이버펑크 도시의 해커' },
  { src: '/gallery/3.png', prompt: '귀여운 고양이 사진' },
  // 아래 3개 — 전문 영어
  { src: '/gallery/4.png', prompt: 'Intricate geometric mandala pattern, sacred geometry, vibrant colors, symmetrical design, fractal details, glowing edges, ultra detailed, digital art' },
  { src: '/gallery/5.png', prompt: 'Cozy cafe interior on a rainy day, warm yellow lights, raindrops on window, steam rising from coffee cup, soft bokeh, cinematic lighting, photorealistic' },
  { src: '/gallery/6.png', prompt: 'Massive crystal cave with a colossal dragon resting inside, glowing purple and blue crystals, mystical atmosphere, dramatic lighting, fantasy art, highly detailed, epic scale' },
];

export default function Home() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;

    const checkAuthentication = async () => {
      try {
        const response = await fetch('/api/auth/me', { cache: 'no-store' });
        const data = response.ok ? await response.json() : null;
        if (!cancelled) setIsAuthenticated(Boolean(data?.username));
      } catch {
        if (!cancelled) setIsAuthenticated(false);
      }
    };

    checkAuthentication();
    window.addEventListener('user:refresh', checkAuthentication);

    return () => {
      cancelled = true;
      window.removeEventListener('user:refresh', checkAuthentication);
    };
  }, []);

  return (
    <>
      <CosmicBackground position="center" />
      <Navbar variant="default" />

      <FluctionSphere scrollSync position="center" />

      <main style={{ position: 'relative', zIndex: 1, paddingTop: '72px' }}>
        {/* ─────────── HERO ─────────── */}
        <section
          style={{
            minHeight: 'calc(100vh - 72px)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 1.5rem',
            position: 'relative',
            textAlign: 'center',
          }}
        >
          <div className="fade-in-up" style={{ animationDelay: '0.2s', opacity: 0, width: '100%', maxWidth: '900px', margin: '0 auto' }}>
            <h1
              className="text-glow"
              style={{
                fontFamily: 'var(--font-audiowide), Audiowide, sans-serif',
                fontSize: 'clamp(3rem, 10vw, 8rem)',
                marginBottom: '1.5rem',
                lineHeight: 1.1,
                letterSpacing: '0.02em',
              }}
            >
              FLUCTION
            </h1>
            <p
              style={{
                fontSize: 'clamp(1rem, 2vw, 1.4rem)',
                marginBottom: '3rem',
                color: 'var(--text-secondary)',
                maxWidth: '600px',
                margin: '0 auto 3rem',
                lineHeight: 1.6,
              }}
            >
              상상이 흘러나오는 곳, <br />
              <span style={{ color: 'var(--accent-violet-glow)' }}>당신의 우주</span>가 펼쳐집니다
            </p>

            <div
              aria-busy={isAuthenticated === null}
              style={{ display: 'flex', gap: '1rem', justifyContent: 'center', flexWrap: 'wrap', minHeight: '52px' }}
            >
              {isAuthenticated === true && (
                <Link href="/generate" className="btn-primary" style={{ fontSize: '1rem', padding: '0.9rem 2rem' }}>
                  시작하기
                </Link>
              )}
              {isAuthenticated === false && (
                <>
                  <Link href="/register" className="btn-primary" style={{ fontSize: '1rem', padding: '0.9rem 2rem' }}>
                    시작하기
                  </Link>
                  <Link href="/login" className="btn-ghost" style={{ fontSize: '1rem', padding: '0.9rem 2rem' }}>
                    로그인
                  </Link>
                </>
              )}
            </div>
          </div>

          <div
            style={{
              position: 'absolute',
              bottom: '2.5rem',
              left: '50%',
              transform: 'translateX(-50%)',
              color: 'var(--text-muted)',
              animation: 'bounce 2s infinite',
            }}
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </div>
        </section>

        {/* ─────────── FEATURES ─────────── */}
        <section
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '5rem 1.5rem',
          }}
        >
          <div style={{ maxWidth: '1100px', width: '100%', margin: '0 auto' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: '2rem',
              }}
            >
              <FeatureCard
                title="누구나 무료로"
                accent="violet"
                description="별도의 결제나 구독 없이, 자유롭게 이미지를 생성하세요."
                icon="✦"
              />
              <FeatureCard
                title="단 10초, 상상이 현실로"
                accent="green"
                description="고성능 GPU 클러스터로 빠르게 결과를 받아보세요."
                icon="◈"
              />
              <FeatureCard
                title="고해상도 출력"
                accent="violet"
                description="고해상도 출력, 5가지 비율 지원"
                icon="◆"
              />
            </div>
          </div>
        </section>

        {/* ─────────── GALLERY ─────────── */}
        <section
          style={{
            minHeight: '100vh',
            padding: '5rem 1.5rem',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div style={{ maxWidth: '1200px', width: '100%', margin: '0 auto' }}>
            <h2
              style={{
                fontFamily: 'var(--font-audiowide), Audiowide, sans-serif',
                fontSize: 'clamp(2rem, 5vw, 3.5rem)',
                textAlign: 'center',
                marginBottom: '1rem',
              }}
            >
              GALLERY
            </h2>
            <p style={{ textAlign: 'center', marginBottom: '4rem', color: 'var(--text-secondary)' }}>
              FLUCTION으로 만들어진 작품들
            </p>

            <div className="gallery-grid">
              {galleryItems.map((item, i) => (
                <GalleryCard key={i} item={item} index={i} />
              ))}
            </div>
          </div>
        </section>

        {/* ─────────── FOOTER ─────────── */}
        <footer
          style={{
            padding: '3rem 1.5rem',
            borderTop: '1px solid var(--border-subtle)',
            textAlign: 'center',
          }}
        >
          <p
            className="text-glow"
            style={{
              fontFamily: 'var(--font-audiowide), Audiowide, sans-serif',
              fontSize: '1.5rem',
              marginBottom: '1rem',
            }}
          >
            FLUCTION
          </p>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            © 2026 Fluction. All rights reserved.
          </p>
        </footer>
      </main>

      <style jsx global>{`
        @keyframes bounce {
          0%, 100% { transform: translateX(-50%) translateY(0); }
          50% { transform: translateX(-50%) translateY(-10px); }
        }

        /* 갤러리 — 데스크탑 3열, 모바일 1열 */
        .gallery-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 1.5rem;
        }

        @media (min-width: 640px) {
          .gallery-grid {
            grid-template-columns: repeat(2, 1fr);
          }
        }

        @media (min-width: 900px) {
          .gallery-grid {
            grid-template-columns: repeat(3, 1fr);
          }
        }
      `}</style>
    </>
  );
}

function FeatureCard({
  title,
  description,
  accent,
  icon,
}: {
  title: string;
  description: string;
  accent: 'violet' | 'green';
  icon: string;
}) {
  const accentColor = accent === 'violet' ? 'var(--accent-violet-glow)' : 'var(--accent-green-glow)';
  return (
    <div
      className="glass-card"
      style={{
        padding: '2.5rem',
        minHeight: '280px',
        transition: 'transform 0.2s ease',
      }}
      onMouseEnter={(e) => { e.currentTarget.style.transform = 'scale(1.03)'; }}
      onMouseLeave={(e) => { e.currentTarget.style.transform = 'scale(1)'; }}
    >
      <div style={{ fontSize: '3rem', marginBottom: '1.5rem', color: accentColor }}>
        {icon}
      </div>
      <h3
        style={{
          fontFamily: 'var(--font-body)',
          fontWeight: 700,
          fontSize: '1.25rem',
          marginBottom: '0.75rem',
          color: accentColor,
        }}
      >
        {title}
      </h3>
      <p style={{ fontFamily: 'var(--font-body)', fontWeight: 500, color: 'var(--text-secondary)', lineHeight: 1.7 }}>
        {description}
      </p>
    </div>
  );
}

// ─── 갤러리 카드 — 이미지 박스 + 프롬프트 박스 ───
function GalleryCard({ item, index }: { item: GalleryItem; index: number }) {
  return (
    <div
      className="gallery-card fade-in-up"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.75rem',
        animationDelay: `${index * 0.08}s`,
        opacity: 0,
      }}
    >
      {/* 이미지 박스 */}
      <div
        style={{
          aspectRatio: '1 / 1',
          borderRadius: '16px',
          overflow: 'hidden',
          background: 'linear-gradient(135deg, rgba(167, 139, 250, 0.18), rgba(139, 92, 246, 0.08))',
          border: '1px solid rgba(167, 139, 250, 0.25)',
          boxShadow: '0 0 24px rgba(139, 92, 246, 0.15), 0 0 60px rgba(139, 92, 246, 0.07), inset 0 0 30px rgba(139, 92, 246, 0.05)',
          position: 'relative',
          transition: 'transform 0.3s ease, box-shadow 0.3s ease',
        }}
        className="gallery-image-box"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={item.src}
          alt={item.prompt}
          loading="lazy"
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
          onError={(e) => {
            // 이미지 없을 때 부드러운 폴백
            (e.target as HTMLImageElement).style.display = 'none';
          }}
        />
      </div>

      {/* 프롬프트 박스 */}
      <div
        style={{
          padding: '0.85rem 1rem',
          borderRadius: '10px',
          background: 'rgba(167, 139, 250, 0.06)',
          border: '1px solid rgba(167, 139, 250, 0.15)',
          fontSize: '0.85rem',
          color: 'var(--text-secondary)',
          lineHeight: 1.5,
          minHeight: '4em',
          display: 'flex',
          alignItems: 'center',
        }}
      >
        <span style={{
          // 영어 프롬프트는 ellipsis로 잘림 방지
          display: '-webkit-box',
          WebkitLineClamp: 3,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}>
          {item.prompt}
        </span>
      </div>

      <style jsx>{`
        .gallery-card:hover .gallery-image-box {
          transform: translateY(-4px);
          box-shadow:
            0 0 32px rgba(139, 92, 246, 0.25),
            0 0 80px rgba(139, 92, 246, 0.12),
            inset 0 0 30px rgba(139, 92, 246, 0.05);
        }
      `}</style>
    </div>
  );
}
