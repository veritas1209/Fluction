'use client';

import Navbar from '@/components/Navbar';
import MilkyWayBackground from '@/components/MilkyWayBackground';
import CosmicBackground from '@/components/CosmicBackground';
import Link from 'next/link';
import SpaceGallery, { type GalleryItem } from '@/components/SpaceGallery';
import { useEffect, useRef, useState } from 'react';

// Inline filter declarations survive the legacy CSS prefix/minification pass.
const heroGlassStyle = { backdropFilter: 'blur(0.8px) saturate(120%)', WebkitBackdropFilter: 'blur(0.8px) saturate(120%)' };

// ─── 갤러리 데이터 ───
const galleryItems: GalleryItem[] = [
  {
    "src": "/gallery/sunrise-v2.webp",
    "thumbnail": "/gallery/sunrise-thumb-v2.webp",
    "title": "신비로운 우주의 일출",
    "language": "KO",
    "prompt": "신비로운 우주의 일출"
  },
  {
    "src": "/gallery/black-hole-v2.webp",
    "thumbnail": "/gallery/black-hole-thumb-v2.webp",
    "title": "빛을 삼키는 블랙홀",
    "language": "EN",
    "prompt": "A supermassive black hole suspended in deep space, a perfectly dark central silhouette surrounded by a brilliant white-gold accretion disk, gravitational lensing bending the disk into luminous arcs above and below the black hole, delicate amber filaments spiraling inward, sparse distant stars, deep navy and near-black background, physically inspired cinematic astrophotography, dramatic contrast, elegant centered composition, generous dark space around the subject, square composition, no text, no logos"
  },
  {
    "src": "/gallery/dyson-sphere-v2.webp",
    "thumbnail": "/gallery/dyson-sphere-thumb-v2.webp",
    "title": "별을 감싸는 다이슨 스피어",
    "language": "EN",
    "prompt": "An immense partially constructed Dyson sphere surrounding a radiant sun, intricate dark metallic panels forming a spherical lattice with enormous open sections, golden starlight pouring through the gaps, tiny orbital structures revealing the overwhelming scale, subtle emerald navigation lights along the framework, viewed from far outside in deep space, believable hard science fiction engineering, cinematic lighting, highly detailed but clearly readable silhouette, restrained gold and emerald accents against a near-black background, square composition, no text, no logos"
  },
  {
    "src": "/gallery/ringed-planet-v2.webp",
    "thumbnail": "/gallery/ringed-planet-thumb-v2.webp",
    "title": "고리 행성의 새벽",
    "language": "EN",
    "prompt": "A magnificent ringed exoplanet emerging from darkness, its pale icy atmosphere softly illuminated by a distant sun, enormous thin rings sweeping diagonally across the frame, fine bands of ice and dust catching silver and warm golden light, a subtle turquoise atmospheric rim along the planet's curved horizon, a tiny distant moon for scale, deep black space with sparse stars, realistic planetary photography, elegant minimal composition, cinematic contrast, the planet and rings comfortably framed, square composition, no text, no logos"
  },
  {
    "src": "/gallery/spiral-galaxy-v2.webp",
    "thumbnail": "/gallery/spiral-galaxy-thumb-v2.webp",
    "title": "별빛이 흐르는 나선은하",
    "language": "KO",
    "prompt": "짙은 우주 한가운데, 밝은 중심을 감싸며 푸른 별빛이 소용돌이치는 거대한 나선은하"
  },
  {
    "src": "/gallery/nebula-v2.webp",
    "thumbnail": "/gallery/nebula-thumb-v2.webp",
    "title": "별이 태어나는 성운",
    "language": "KO",
    "prompt": "푸른 별빛을 받아 청록색으로 빛나는 거대한 성운 속에서 새로운 별들이 태어나는 모습"
  }
];

export default function Home() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [selectedGalleryIndex, setSelectedGalleryIndex] = useState<number | null>(null);
  const galleryModalOpen = selectedGalleryIndex !== null;
  const lastGalleryTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    let requestVersion = 0;

    const checkAuthentication = async () => {
      const version = ++requestVersion;
      try {
        const response = await fetch('/api/auth/me', { cache: 'no-store' });
        const data = response.ok ? await response.json() : null;
        if (!cancelled && version === requestVersion) setIsAuthenticated(Boolean(data?.username));
      } catch {
        if (!cancelled && version === requestVersion) setIsAuthenticated(false);
      }
    };

    checkAuthentication();
    const onRefresh = (event: Event) => {
      if ((event as CustomEvent<{ signedOut?: boolean }>).detail?.signedOut) {
        requestVersion++;
        setIsAuthenticated(false);
      } else void checkAuthentication();
    };
    window.addEventListener('user:refresh', onRefresh);

    return () => {
      cancelled = true;
      requestVersion++;
      window.removeEventListener('user:refresh', onRefresh);
    };
  }, []);

  useEffect(() => {
    if (!galleryModalOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedGalleryIndex(null);
      if (event.key === 'ArrowLeft') {
        setSelectedGalleryIndex((current) => current === null ? null : (current - 1 + galleryItems.length) % galleryItems.length);
      }
      if (event.key === 'ArrowRight') {
        setSelectedGalleryIndex((current) => current === null ? null : (current + 1) % galleryItems.length);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
      requestAnimationFrame(() => lastGalleryTriggerRef.current?.focus());
    };
  }, [galleryModalOpen]);

  return (
    <div className="home-page">
      <CosmicBackground position="center" />
      <Navbar variant="default" />

      <MilkyWayBackground paused={galleryModalOpen} />

      <main className="home-ui" style={{ position: 'relative', zIndex: 1, paddingTop: '72px' }}>
        {/* ─────────── HERO ─────────── */}
        <section className="home-hero">
          <div className="home-hero-copy fade-in-up" style={{ animationDelay: '0.2s', opacity: 0 }}>
            <h1 className="home-hero-title">
              FLUCTION
            </h1>
            <p className="home-hero-subtitle">
              상상이 흘러나오는 곳, <br />
              <span style={{ color: 'var(--accent-violet-glow)' }}>당신의 우주</span>가 펼쳐집니다
            </p>

            <div
              aria-busy={isAuthenticated === null}
              className="home-hero-actions"
            >
              {isAuthenticated === true && (
                <Link href="/generate" className="home-tech-button" style={heroGlassStyle} data-galaxy-lens>
                  이미지 만들기
                </Link>
              )}
              {isAuthenticated === false && (
                <>
                  <Link href="/login" className="home-tech-button-ghost" style={heroGlassStyle} data-galaxy-lens>
                    로그인
                  </Link>
                  <Link href="/register" className="home-tech-button" style={heroGlassStyle} data-galaxy-lens>
                    회원가입
                  </Link>
                </>
              )}
            </div>
          </div>

          <a
            className="home-scroll-cue"
            href="#features"
            aria-label="서비스 특징 살펴보기"
          >
            <span>EXPLORE</span>
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </a>
        </section>

        {/* ─────────── FEATURES ─────────── */}
        <section id="features" className="home-section">
          <div className="home-systems-shell">
            <div className="home-systems-header">
              <span className="home-systems-label">FLUCTION // GENERATION ARRAY</span>
              <span className="home-systems-status">SYSTEM ONLINE</span>
            </div>
            <div className="home-feature-grid">
              <FeatureUnit
                index="FLC-01"
                title="누구나 무료로"
                description="별도의 결제나 구독 없이, 자유롭게 이미지를 생성하세요."
              />
              <FeatureUnit
                index="FLC-02"
                title="단 10초, 상상이 현실로"
                description="고성능 GPU 클러스터로 빠르게 결과를 받아보세요."
              />
              <FeatureUnit
                index="FLC-03"
                title="고해상도 출력"
                description="고해상도 출력, 5가지 비율 지원"
              />
            </div>
          </div>
        </section>

        {/* ─────────── GALLERY ─────────── */}
        <SpaceGallery
          items={galleryItems}
          modalOpen={selectedGalleryIndex !== null}
          onSelect={(index, trigger) => {
            lastGalleryTriggerRef.current = trigger;
            setSelectedGalleryIndex(index);
          }}
        />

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

      {selectedGalleryIndex !== null && (
        <GalleryModal
          item={galleryItems[selectedGalleryIndex]}
          index={selectedGalleryIndex}
          total={galleryItems.length}
          onClose={() => setSelectedGalleryIndex(null)}
          onPrevious={() => setSelectedGalleryIndex((selectedGalleryIndex - 1 + galleryItems.length) % galleryItems.length)}
          onNext={() => setSelectedGalleryIndex((selectedGalleryIndex + 1) % galleryItems.length)}
        />
      )}

      <style jsx global>{`
        .home-page {
          --home-button-radius: 12px;
          display: contents;
        }
        .home-page .site-navbar-action,
        .home-page .user-trigger {
          border-radius: var(--home-button-radius) !important;
          clip-path: none !important;
          overflow: hidden;
        }
        .home-hero {
          min-height: calc(100svh - 72px);
          display: flex;
          align-items: center;
          justify-content: center;
          position: relative;
          padding: 0 1.5rem;
          text-align: center;
        }
        .home-hero-copy {
          isolation: isolate;
          position: relative;
          width: min(100%, 1060px);
          margin: 0 auto;
        }
        .home-hero-copy::before {
          content: '';
          position: absolute;
          z-index: -1;
          inset: -18% -9%;
          background: radial-gradient(ellipse at center, rgba(0,0,0,.55) 0%, rgba(0,0,0,.34) 38%, rgba(0,0,0,.08) 64%, transparent 77%);
          filter: blur(8px);
          pointer-events: none;
        }
        .home-hero-title {
          margin: 0 0 1.7rem;
          font-family: var(--font-audiowide), Audiowide, sans-serif;
          font-size: clamp(3rem, 9.2vw, 7.5rem);
          line-height: 1;
          letter-spacing: .075em;
          text-indent: .075em;
          text-shadow: 0 0 14px rgba(167,139,250,.42), 0 0 28px rgba(139,92,246,.18);
        }
        .home-hero-subtitle {
          max-width: 600px;
          margin: 0 auto 2.8rem;
          color: rgba(243,240,255,.9);
          font-size: clamp(1rem, 2vw, 1.35rem);
          font-weight: 500;
          line-height: 1.65;
          letter-spacing: .015em;
        }
        .home-hero-actions {
          display: flex;
          min-height: 54px;
          align-items: center;
          justify-content: center;
          flex-wrap: wrap;
          gap: .8rem;
        }
        .home-tech-button,
        .home-tech-button-ghost {
          position: relative;
          display: inline-flex;
          min-width: 158px;
          min-height: 54px;
          align-items: center;
          justify-content: center;
          padding: .9rem 1.8rem;
          border-radius: var(--home-button-radius);
          overflow: hidden;
          color: #fff;
          font-family: var(--font-body);
          font-size: 1rem;
          font-weight: 700;
          letter-spacing: .04em;
          text-decoration: none;
          transition: transform 160ms ease, filter 160ms ease, background 160ms ease;
        }
        .home-tech-button {
          border: 1px solid var(--button-border);
          background: var(--button-gradient);
          color: var(--button-gradient-foreground);
          text-shadow: 0 1px 2px rgba(13,13,52,.65);
          box-shadow: inset 0 0 18px rgba(255,255,255,.08), 0 8px 32px rgba(79,70,229,.28);
        }
        .home-hero-actions .home-tech-button,
        .home-hero-actions .home-tech-button-ghost {
          isolation: isolate;
          border-color: rgba(235,241,255,.74);
          background: rgba(207,218,246,.13);
          text-shadow: 0 1px 4px rgba(0,0,0,.95), 0 0 10px rgba(0,0,0,.55);
          box-shadow: inset 0 2px 3px rgba(255,255,255,.5), inset 0 -2px 4px rgba(8,10,26,.48), 0 0 0 1px rgba(210,226,255,.16), 0 12px 32px rgba(0,0,0,.48);
        }
        .home-tech-button::before,
        .home-tech-button-ghost::before {
          content: '';
          position: absolute;
          z-index: -1;
          inset: 0;
          border-radius: inherit;
          pointer-events: none;
          background: radial-gradient(ellipse 120% 150% at 15% -30%, rgba(255,255,255,.46), transparent 64%), linear-gradient(175deg, rgba(255,255,255,.2), transparent 45%, rgba(8,10,26,.16));
        }
        .home-tech-button::after,
        .home-tech-button-ghost::after {
          content: '';
          position: absolute;
          z-index: 1;
          inset: 0;
          border-radius: inherit;
          padding: 1px;
          pointer-events: none;
          background: linear-gradient(145deg, rgba(255,255,255,.95), rgba(255,255,255,.15) 32%, rgba(255,255,255,.04) 60%, rgba(255,255,255,.64));
          -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
          -webkit-mask-composite: xor;
          mask-composite: exclude;
        }
        .home-tech-button-ghost {
          border: 1px solid var(--button-border);
          background: var(--button-gradient);
          color: var(--button-foreground);
        }
        .home-tech-button:hover,
        .home-tech-button-ghost:hover {
          transform: translateY(-2px);
          filter: brightness(1.12);
        }
        .home-tech-button:focus-visible,
        .home-tech-button-ghost:focus-visible,
        .home-gallery-trigger:focus-visible,
        .home-modal-close:focus-visible,
        .home-modal-nav:focus-visible {
          outline: 2px solid var(--accent-violet-glow);
          outline-offset: 4px;
        }
        @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
          .home-hero-actions .home-tech-button,
          .home-hero-actions .home-tech-button-ghost { background: rgba(20,18,34,.72); }
        }
        .home-scroll-cue {
          position: absolute;
          bottom: 2rem;
          left: 50%;
          display: grid;
          grid-template-columns: auto auto;
          align-items: center;
          gap: .5rem;
          transform: translateX(-50%);
          color: rgba(204,199,224,.62);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: .68rem;
          letter-spacing: .14em;
          text-decoration: none;
          cursor: pointer;
          transition: color 180ms ease, text-shadow 180ms ease;
          animation: homeCueFloat 2s ease-in-out infinite;
        }
        .home-scroll-cue:hover {
          color: var(--accent-highlight-glow);
          text-shadow: 0 0 12px rgba(var(--accent-highlight-rgb), .5);
        }
        .home-scroll-cue:focus-visible {
          color: var(--accent-highlight-glow);
          outline: 1px solid var(--accent-highlight);
          outline-offset: 7px;
        }
        @keyframes homeCueFloat {
          0%, 100% { transform: translateX(-50%) translateY(0); }
          50% { transform: translateX(-50%) translateY(-7px); }
        }
        .home-section {
          scroll-margin-top: 72px;
          min-height: 100svh;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 6rem 1.5rem;
        }
        .home-systems-shell {
          position: relative;
          width: min(100%, 1180px);
          border: 1px solid rgba(188,198,216,.22);
          background:
            linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px) 0 0 / 56px 56px,
            linear-gradient(rgba(255,255,255,.025) 1px, transparent 1px) 0 0 / 56px 56px,
            rgba(5,7,15,.78);
          box-shadow: 0 28px 90px rgba(0,0,0,.48), inset 0 0 48px rgba(var(--accent-highlight-rgb), .025);
          clip-path: polygon(18px 0, 100% 0, 100% calc(100% - 18px), calc(100% - 18px) 100%, 0 100%, 0 18px);
        }
        .home-systems-header {
          display: flex;
          min-height: 58px;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
          padding: .8rem 1.25rem;
          border-bottom: 1px solid rgba(188,198,216,.16);
          background: rgba(8,11,20,.82);
        }
        .home-systems-label {
          color: rgba(229,232,242,.88);
          font-family: var(--font-audiowide), Audiowide, sans-serif;
          font-size: .72rem;
          letter-spacing: .15em;
        }
        .home-systems-status {
          display: inline-flex;
          align-items: center;
          gap: .48rem;
          color: var(--accent-highlight-glow);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: .7rem;
          letter-spacing: .08em;
        }
        .home-systems-status::before {
          content: '';
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--accent-highlight);
          box-shadow: 0 0 14px rgba(var(--accent-highlight-rgb), .96);
        }
        .home-feature-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0,1fr));
        }
        .home-feature-unit {
          position: relative;
          min-height: 270px;
          padding: 2.15rem 2rem 2rem;
        }
        .home-feature-unit + .home-feature-unit { border-left: 1px solid rgba(188,198,216,.16); }
        .home-feature-unit::before,
        .home-feature-unit::after {
          content: '';
          position: absolute;
          pointer-events: none;
        }
        .home-feature-unit::before {
          top: 16px;
          left: 16px;
          width: 24px;
          height: 24px;
          border-top: 1px solid rgba(var(--accent-highlight-rgb), .8);
          border-left: 1px solid rgba(var(--accent-highlight-rgb), .8);
        }
        .home-feature-unit::after {
          right: 16px;
          bottom: 16px;
          width: 36px;
          height: 3px;
          background: rgba(var(--accent-highlight-rgb), .74);
        }
        .home-feature-index {
          display: block;
          margin-bottom: 3.7rem;
          color: rgba(var(--accent-highlight-glow-rgb), .96);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: .7rem;
          letter-spacing: .12em;
        }
        .home-feature-title {
          margin: 0 0 .85rem;
          color: #f4f2fa;
          font-family: var(--font-body);
          font-size: clamp(1.18rem, 2vw, 1.42rem);
          font-weight: 700;
          letter-spacing: -.01em;
        }
        .home-feature-description {
          max-width: 30ch;
          color: rgba(211,209,224,.76);
          font-family: var(--font-body);
          font-size: .96rem;
          font-weight: 500;
          line-height: 1.75;
        }
        .home-modal-backdrop {
          position: fixed;
          z-index: 1000;
          inset: 0;
          display: grid;
          place-items: center;
          padding: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right)) max(1rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
          background: rgba(0,1,5,.88);
          backdrop-filter: blur(10px);
          animation: homeModalFade 160ms ease-out both;
        }
        @keyframes homeModalFade { from { opacity: 0; } to { opacity: 1; } }
        .home-modal-frame {
          --frame-cut: 22px;
          position: relative;
          width: min(94vw, 980px);
          max-height: min(92svh, 880px);
          overflow: auto;
          border: 1px solid rgba(198,207,222,.36);
          background:
            linear-gradient(90deg, rgba(255,255,255,.025) 1px, transparent 1px) 0 0 / 32px 32px,
            linear-gradient(rgba(255,255,255,.02) 1px, transparent 1px) 0 0 / 32px 32px,
            #070910;
          clip-path: polygon(var(--frame-cut) 0, 100% 0, 100% calc(100% - var(--frame-cut)), calc(100% - var(--frame-cut)) 100%, 0 100%, 0 var(--frame-cut));
          box-shadow: 0 36px 120px rgba(0,0,0,.75), inset 0 0 44px rgba(var(--accent-highlight-rgb), .045);
          animation: homeModalDock 220ms cubic-bezier(.2,.8,.2,1) both;
        }
        @keyframes homeModalDock {
          from { opacity: 0; transform: translateY(12px) scale(.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .home-modal-frame::before,
        .home-modal-frame::after {
          content: '';
          position: absolute;
          z-index: 2;
          pointer-events: none;
        }
        .home-modal-frame::before {
          inset: 8px;
          border-top: 1px solid rgba(var(--accent-highlight-rgb), .56);
          border-left: 1px solid rgba(var(--accent-highlight-rgb), .56);
        }
        .home-modal-frame::after {
          top: 0;
          left: 84px;
          width: 120px;
          height: 3px;
          background: var(--accent-highlight);
          box-shadow: 0 0 16px rgba(var(--accent-highlight-rgb), .82);
        }
        .home-modal-header {
          position: sticky;
          top: 0;
          z-index: 3;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
          min-height: 64px;
          padding: .9rem 1rem .9rem 1.45rem;
          border-bottom: 1px solid rgba(198,207,222,.2);
          background: rgba(7,9,16,.94);
        }
        .home-modal-eyebrow,
        .home-telemetry-label {
          color: var(--accent-highlight-glow);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: .68rem;
          letter-spacing: .15em;
        }
        .home-modal-title {
          margin-top: .22rem;
          color: rgba(243,240,255,.9);
          font-family: var(--font-body);
          font-size: .98rem;
          letter-spacing: .025em;
        }
        .home-modal-close,
        .home-modal-nav {
          display: inline-grid;
          place-items: center;
          min-width: 44px;
          min-height: 44px;
          border-radius: var(--home-button-radius);
          border: 1px solid var(--button-border);
          background: var(--button-gradient);
          color: var(--button-foreground);
          font-family: var(--font-body);
          cursor: pointer;
          transition: border-color 160ms ease, color 160ms ease, background 160ms ease;
        }
        .home-modal-close:hover,
        .home-modal-nav:hover {
          border-color: var(--button-periwinkle);
          background: var(--button-gradient);
          color: #fff;
        }
        .home-modal-body {
          display: grid;
          grid-template-columns: minmax(0,1fr) 230px;
        }
        .home-modal-image-bay {
          position: relative;
          min-height: 0;
          padding: 1.25rem;
          border-right: 1px solid rgba(198,207,222,.16);
        }
        .home-modal-image-bay img {
          display: block;
          width: 100%;
          max-height: calc(92svh - 120px);
          object-fit: contain;
          background: #03050a;
        }
        .home-modal-image-bay::after {
          content: '';
          position: absolute;
          inset: 1.25rem;
          pointer-events: none;
          background: repeating-linear-gradient(0deg, transparent 0 4px, rgba(255,255,255,.018) 5px);
        }
        .home-modal-telemetry {
          display: flex;
          flex-direction: column;
          min-width: 0;
          padding: 1.4rem 1.2rem;
          background: rgba(8,11,18,.74);
        }
        .home-telemetry-label { margin-bottom: .45rem; color: rgba(var(--accent-highlight-glow-rgb), .92); }
        .home-modal-prompt {
          margin-bottom: auto;
          color: rgba(231,229,238,.9);
          font-family: var(--font-body);
          font-size: .92rem;
          line-height: 1.7;
          overflow-wrap: anywhere;
        }
        .home-modal-controls {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: .55rem;
          margin-top: 2rem;
        }
        .home-modal-counter {
          grid-column: 1 / -1;
          color: rgba(205,205,219,.58);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: .68rem;
          text-align: center;
          letter-spacing: .14em;
        }
        @media (max-width: 820px) {
          .home-feature-grid { grid-template-columns: 1fr; }
          .home-feature-unit { min-height: 220px; }
          .home-feature-unit + .home-feature-unit { border-top: 1px solid rgba(188,198,216,.16); border-left: 0; }
          .home-feature-index { margin-bottom: 2.4rem; }
          .home-modal-body { grid-template-columns: 1fr; }
          .home-modal-image-bay { border-right: 0; border-bottom: 1px solid rgba(198,207,222,.16); }
          .home-modal-image-bay img { max-height: 62svh; }
          .home-modal-prompt { margin-bottom: 0; }
        }
        @media (max-width: 520px) {
          .home-hero { padding-inline: 1rem; }
          .home-hero-title { font-size: clamp(2.45rem, 14vw, 4rem); letter-spacing: .035em; text-indent: .035em; }
          .home-hero-subtitle { margin-bottom: 2.25rem; }
          .home-hero-actions { flex-direction: column; }
          .home-tech-button,
          .home-tech-button-ghost { width: min(100%, 230px); }
          .home-scroll-cue span { display: none; }
          .home-systems-header { align-items: flex-start; flex-direction: column; }
          .home-section { padding-inline: 1rem; }
          .home-feature-unit { padding: 1.8rem 1.4rem; }
          .home-modal-backdrop { place-items: end center; padding: 0; }
          .home-modal-frame { --frame-cut: 16px; width: 100%; max-height: calc(100svh - env(safe-area-inset-top)); }
          .home-modal-header { padding-left: 1rem; }
          .home-modal-image-bay { padding: .75rem; }
          .home-modal-image-bay::after { inset: .75rem; }
          .home-modal-telemetry { padding: 1.1rem 1rem max(1.1rem, env(safe-area-inset-bottom)); }
        }
        html { scroll-behavior: smooth; }

        @media (prefers-reduced-motion: reduce) {
          html { scroll-behavior: auto; }
          .home-scroll-cue,
          .home-modal-backdrop,
          .home-modal-frame { animation: none; }
          .home-tech-button,
          .home-tech-button-ghost,
          .home-gallery-image-box { transition: none; }
        }
      `}</style>
    </div>
  );
}

function FeatureUnit({
  index,
  title,
  description,
}: {
  index: string;
  title: string;
  description: string;
}) {
  return (
    <div className="home-feature-unit">
      <span className="home-feature-index">{index} · STATUS: READY</span>
      <h3 className="home-feature-title">{title}</h3>
      <p className="home-feature-description">{description}</p>
    </div>
  );
}


function GalleryModal({
  item,
  index,
  total,
  onClose,
  onPrevious,
  onNext,
}: {
  item: GalleryItem;
  index: number;
  total: number;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeButtonRef.current?.focus();
  }, []);

  return (
    <div
      className="home-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="home-modal-frame"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gallery-modal-title"
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button');
          const first = buttons[0];
          const last = buttons[buttons.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <header className="home-modal-header">
          <div>
            <div className="home-modal-eyebrow">VISUAL ARCHIVE // {String(index + 1).padStart(2, '0')}</div>
            <h3 id="gallery-modal-title" className="home-modal-title">{item.title}</h3>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="home-modal-close"
            aria-label="이미지 창 닫기"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <div className="home-modal-body">
          <div className="home-modal-image-bay">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img key={item.src} src={item.src} alt={item.title} width={1024} height={1024} decoding="async" />
          </div>
          <aside className="home-modal-telemetry">
            <div className="home-telemetry-label">PROMPT DATA</div>
            <p className="home-modal-prompt" data-selectable>{item.prompt}</p>
            <div className="home-modal-controls">
              <button type="button" className="home-modal-nav" onClick={onPrevious} aria-label="이전 이미지">←</button>
              <button type="button" className="home-modal-nav" onClick={onNext} aria-label="다음 이미지">→</button>
              <div className="home-modal-counter">{String(index + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}</div>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
