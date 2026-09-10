'use client';

import Navbar from '@/components/Navbar';
import FluctionSphere from '@/components/FluctionSphere';
import CosmicBackground from '@/components/CosmicBackground';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

// ─── 갤러리 데이터 ───
interface GalleryItem {
  src: string;
  prompt: string;
}

const galleryItems: GalleryItem[] = [
  // 위 3개 — 캐주얼 한국어
  { src: '/gallery/1.webp', prompt: '신비로운 우주의 일출' },
  { src: '/gallery/2.webp', prompt: '사이버펑크 도시의 해커' },
  { src: '/gallery/3.webp', prompt: '귀여운 고양이 사진' },
  // 아래 3개 — 전문 영어
  { src: '/gallery/4.webp', prompt: 'Intricate geometric mandala pattern, sacred geometry, vibrant colors, symmetrical design, fractal details, glowing edges, ultra detailed, digital art' },
  { src: '/gallery/5.webp', prompt: 'Cozy cafe interior on a rainy day, warm yellow lights, raindrops on window, steam rising from coffee cup, soft bokeh, cinematic lighting, photorealistic' },
  { src: '/gallery/6.webp', prompt: 'Massive crystal cave with a colossal dragon resting inside, glowing purple and blue crystals, mystical atmosphere, dramatic lighting, fantasy art, highly detailed, epic scale' },
];

export default function Home() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [selectedGalleryIndex, setSelectedGalleryIndex] = useState<number | null>(null);
  const lastGalleryTriggerRef = useRef<HTMLButtonElement | null>(null);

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

  useEffect(() => {
    if (selectedGalleryIndex === null) return;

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
  }, [selectedGalleryIndex]);

  return (
    <>
      <CosmicBackground position="center" />
      <Navbar variant="default" />

      <FluctionSphere scrollSync position="center" />

      <main style={{ position: 'relative', zIndex: 1, paddingTop: '72px' }}>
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
                <Link href="/generate" className="home-tech-button">
                  이미지 만들기
                </Link>
              )}
              {isAuthenticated === false && (
                <>
                  <Link href="/register" className="home-tech-button">
                    시작하기
                  </Link>
                  <Link href="/login" className="home-tech-button-ghost">
                    로그인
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
        <section className="home-gallery-section">
          <div style={{ maxWidth: '1200px', width: '100%', margin: '0 auto' }}>
            <h2 className="home-gallery-heading">
              GALLERY
            </h2>
            <p className="home-gallery-intro">
              FLUCTION으로 만들어진 작품들
            </p>

            <div className="gallery-grid">
              {galleryItems.map((item, i) => (
                <GalleryCard
                  key={i}
                  item={item}
                  index={i}
                  onSelect={(trigger) => {
                    lastGalleryTriggerRef.current = trigger;
                    setSelectedGalleryIndex(i);
                  }}
                />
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
          --button-cut: 10px;
          position: relative;
          display: inline-flex;
          min-width: 158px;
          min-height: 54px;
          align-items: center;
          justify-content: center;
          padding: .9rem 1.8rem;
          clip-path: polygon(var(--button-cut) 0, calc(100% - var(--button-cut)) 0, 100% var(--button-cut), 100% 100%, 0 100%, 0 var(--button-cut));
          color: #fff;
          font-family: var(--font-body);
          font-size: 1rem;
          font-weight: 700;
          letter-spacing: .04em;
          text-decoration: none;
          transition: transform 160ms ease, filter 160ms ease, background 160ms ease;
        }
        .home-tech-button {
          border: 1px solid rgba(190,166,255,.9);
          background: linear-gradient(90deg, rgba(255,255,255,.13), transparent 25%), #7540e8;
          box-shadow: inset 0 0 18px rgba(255,255,255,.08), 0 8px 32px rgba(108,45,220,.28);
        }
        .home-tech-button::after,
        .home-tech-button-ghost::after {
          content: '';
          position: absolute;
          right: 8px;
          bottom: 7px;
          width: 18px;
          height: 2px;
          background: currentColor;
          opacity: .58;
        }
        .home-tech-button-ghost {
          border: 1px solid rgba(196,202,221,.26);
          background: rgba(5,7,15,.74);
          color: rgba(243,240,255,.9);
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
          color: var(--accent-green-glow);
          text-shadow: 0 0 12px rgba(0,255,106,.5);
        }
        .home-scroll-cue:focus-visible {
          color: var(--accent-green-glow);
          outline: 1px solid var(--accent-green);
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
          box-shadow: 0 28px 90px rgba(0,0,0,.48), inset 0 0 48px rgba(67,219,154,.025);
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
          color: var(--accent-green-glow);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: .7rem;
          letter-spacing: .08em;
        }
        .home-systems-status::before {
          content: '';
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--accent-green);
          box-shadow: 0 0 14px rgba(0,255,106,.96);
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
          border-top: 1px solid rgba(84,255,151,.8);
          border-left: 1px solid rgba(84,255,151,.8);
        }
        .home-feature-unit::after {
          right: 16px;
          bottom: 16px;
          width: 36px;
          height: 3px;
          background: rgba(50,255,131,.74);
        }
        .home-feature-index {
          display: block;
          margin-bottom: 3.7rem;
          color: rgba(118,255,173,.96);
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
        .home-gallery-section {
          min-height: 100svh;
          padding: 6rem 1.5rem;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .home-gallery-heading {
          margin: 0 0 .8rem;
          text-align: center;
          font-family: var(--font-audiowide), Audiowide, sans-serif;
          font-size: clamp(2rem, 5vw, 3.5rem);
          letter-spacing: .1em;
        }
        .home-gallery-intro {
          margin-bottom: 4rem;
          text-align: center;
          color: rgba(211,209,224,.74);
        }
        .gallery-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 1.5rem;
        }
        .home-gallery-trigger {
          appearance: none;
          width: 100%;
          padding: 0;
          border: 0;
          background: none;
          color: inherit;
          font-family: var(--font-body);
          text-align: left;
          cursor: zoom-in;
        }
        .home-gallery-image-box {
          position: relative;
          aspect-ratio: 1 / 1;
          overflow: hidden;
          border: 1px solid rgba(193,201,218,.22);
          background: #080a12;
          clip-path: polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px);
          transition: transform 180ms ease, border-color 180ms ease, box-shadow 180ms ease;
        }
        .home-gallery-image-box::after {
          content: 'OPEN // VIEW';
          position: absolute;
          right: 12px;
          bottom: 10px;
          padding: .3rem .45rem;
          background: rgba(2,4,9,.82);
          color: rgba(255,255,255,.8);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: .58rem;
          letter-spacing: .1em;
        }
        .home-gallery-trigger:hover .home-gallery-image-box {
          transform: translateY(-4px);
          border-color: rgba(167,139,250,.72);
          box-shadow: 0 14px 50px rgba(73,43,139,.25);
        }
        .home-gallery-prompt {
          min-height: 4em;
          display: flex;
          align-items: center;
          margin-top: .7rem;
          padding: .82rem .95rem;
          border-left: 2px solid rgba(167,139,250,.68);
          background: rgba(7,8,16,.74);
          color: rgba(224,221,235,.78);
          font-size: .84rem;
          line-height: 1.5;
        }
        .home-gallery-prompt span {
          display: -webkit-box;
          overflow: hidden;
          -webkit-box-orient: vertical;
          -webkit-line-clamp: 3;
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
          box-shadow: 0 36px 120px rgba(0,0,0,.75), inset 0 0 44px rgba(0,255,106,.045);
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
          border-top: 1px solid rgba(84,255,151,.56);
          border-left: 1px solid rgba(84,255,151,.56);
        }
        .home-modal-frame::after {
          top: 0;
          left: 84px;
          width: 120px;
          height: 3px;
          background: var(--accent-green);
          box-shadow: 0 0 16px rgba(0,255,106,.82);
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
          color: var(--accent-green-glow);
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
          border: 1px solid rgba(198,207,222,.26);
          background: rgba(255,255,255,.025);
          color: rgba(243,240,255,.88);
          font-family: var(--font-body);
          cursor: pointer;
          transition: border-color 160ms ease, color 160ms ease, background 160ms ease;
        }
        .home-modal-close:hover,
        .home-modal-nav:hover {
          border-color: var(--accent-violet-glow);
          background: rgba(139,92,246,.12);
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
        .home-telemetry-label { margin-bottom: .45rem; color: rgba(118,255,173,.92); }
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
          .home-section,
          .home-gallery-section { padding-inline: 1rem; }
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
    </>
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

// ─── 갤러리 카드 — 이미지 박스 + 프롬프트 박스 ───
function GalleryCard({
  item,
  index,
  onSelect,
}: {
  item: GalleryItem;
  index: number;
  onSelect: (trigger: HTMLButtonElement) => void;
}) {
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
      <button
        type="button"
        className="home-gallery-trigger"
        aria-label={`${item.prompt} 크게 보기`}
        onClick={(event) => onSelect(event.currentTarget)}
      >
        <div className="home-gallery-image-box">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={item.src}
            alt=""
            loading="lazy"
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            onError={(event) => {
              (event.target as HTMLImageElement).style.display = 'none';
            }}
          />
        </div>
        <div className="home-gallery-prompt">
          <span>{item.prompt}</span>
        </div>
      </button>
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
  }, [index]);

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
      >
        <header className="home-modal-header">
          <div>
            <div className="home-modal-eyebrow">VISUAL ARCHIVE // {String(index + 1).padStart(2, '0')}</div>
            <h3 id="gallery-modal-title" className="home-modal-title">{item.prompt}</h3>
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
            <img src={item.src} alt={item.prompt} />
          </div>
          <aside className="home-modal-telemetry">
            <div className="home-telemetry-label">PROMPT DATA</div>
            <p className="home-modal-prompt">{item.prompt}</p>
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
