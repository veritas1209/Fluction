'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';

export interface GalleryItem {
  src: string;
  thumbnail: string;
  title: string;
  language: 'KO' | 'EN';
  prompt: string;
}

const wrap = (value: number, count: number) => ((value % count) + count) % count;

// Project six equally spaced positions onto an ellipse. The front three stay sharp.
function orbitPose(index: number, turn: number, count: number) {
  const angle = ((index - turn) / count) * Math.PI * 2;
  const depth = Math.cos(angle);
  const scale = 0.5 + 0.5 * Math.pow((depth + 1) / 2, 2);
  return {
    transform: `translate(-50%, -50%) translate(calc(var(--orbit-radius) * ${Math.sin(angle).toFixed(5)}), calc(var(--orbit-depth) * ${depth.toFixed(5)} + var(--orbit-center-shift, 0px))) scale(${scale.toFixed(5)})`,
    opacity: 0.42 + 0.58 * Math.max(0, Math.min(1, (depth + 0.2) / 0.4)),
    filter: `blur(${(Math.max(0, -depth) * 6).toFixed(2)}px)`,
    zIndex: Math.round((depth + 1) * 20),
  };
}

export default function SpaceGallery({ items, modalOpen, onSelect }: {
  items: GalleryItem[];
  modalOpen: boolean;
  onSelect: (index: number, trigger: HTMLButtonElement) => void;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const slidesRef = useRef<(HTMLElement | null)[]>([]);
  const animationsRef = useRef<Animation[]>([]);
  const turnRef = useRef(0);
  const lockedRef = useRef(false);
  const mountedRef = useRef(true);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);
  const [active, setActive] = useState(0);
  const [moving, setMoving] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(true);

  useEffect(() => {
    mountedRef.current = true;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotion = () => setReducedMotion(media.matches);
    const updateVisibility = () => setPageVisible(!document.hidden);
    updateMotion();
    updateVisibility();
    media.addEventListener('change', updateMotion);
    document.addEventListener('visibilitychange', updateVisibility);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.2 });
    if (sectionRef.current) observer.observe(sectionRef.current);
    const resize = new ResizeObserver(([entry]) => {
      const stage = stageRef.current;
      if (!stage) return;
      const { width, height } = entry.contentRect;
      const mobile = width <= 640;
      const depth = Math.min(72, height * 0.16);
      // At the back, cards are half-size: the full rotating silhouette needs
      // max(card, 2 * depth + .75 * card), not card + 2 * depth.
      // Use that space on desktop; keep the approved mobile composition unchanged.
      const card = mobile
        ? Math.max(80, Math.min(width * 0.64, 440, height - depth * 2 - 12))
        : Math.max(80, Math.min(width * 0.35, 520, height - 12, (height - depth * 2 - 12) / 0.75));
      stage.style.setProperty('--card-width', card + 'px');
      stage.style.setProperty('--orbit-depth', depth + 'px');
      stage.style.setProperty('--orbit-center-shift', (mobile ? 0 : -Math.min(depth, card / 8)) + 'px');
      stage.style.setProperty('--orbit-radius', Math.min(width * 0.58, card * 1.16) + 'px');
    });
    if (stageRef.current) resize.observe(stageRef.current);
    return () => {
      mountedRef.current = false;
      animationsRef.current.forEach((animation) => animation.cancel());
      media.removeEventListener('change', updateMotion);
      document.removeEventListener('visibilitychange', updateVisibility);
      observer.disconnect();
      resize.disconnect();
    };
  }, []);

  const rotate = useCallback((steps: number) => {
    if (lockedRef.current || !steps || items.length < 2) return;
    const from = turnRef.current;
    const to = from + steps;
    turnRef.current = wrap(to, items.length);
    setActive(wrap(to, items.length));
    if (reducedMotion) return;

    lockedRef.current = true;
    setMoving(true);
    // Sample the ellipse once per interaction; browser animations handle every frame.
    const animations = slidesRef.current.flatMap((slide, index) => {
      if (!slide) return [];
      const frames = Array.from({ length: 33 }, (_, frame) => ({
        ...orbitPose(index, from + steps * frame / 32, items.length),
        offset: frame / 32,
      }));
      return [slide.animate(frames, { duration: 720, easing: 'cubic-bezier(.22,.7,.2,1)' })];
    });
    animationsRef.current = animations;
    void Promise.all(animations.map((animation) => animation.finished.catch(() => undefined))).then(() => {
      animations.forEach((animation) => animation.cancel());
      lockedRef.current = false;
      if (mountedRef.current) setMoving(false);
    });
  }, [items.length, reducedMotion]);

  const moveTo = (index: number) => {
    let steps = wrap(index - active, items.length);
    if (steps > items.length / 2) steps -= items.length;
    rotate(steps);
  };

  const rotating = !paused && !hovered && !focused && !modalOpen && !moving && visible && pageVisible && !reducedMotion;
  useEffect(() => {
    if (!rotating) return;
    const timer = window.setTimeout(() => rotate(1), 4500);
    return () => window.clearTimeout(timer);
  }, [active, rotating, rotate]);

  useEffect(() => {
    if (reducedMotion) animationsRef.current.forEach((animation) => animation.cancel());
  }, [reducedMotion]);

  if (!items.length) return null;
  const current = items[active];

  return (
    <section id="gallery" ref={sectionRef} className="orbit-gallery" aria-label="FLUCTION 우주 갤러리" aria-roledescription="캐러셀">
      <header className="orbit-heading">
        <span className="orbit-eyebrow">FLUCTION / GALLERY</span>
        <h2>당신의 언어로 펼치는 우주</h2>
        <p>짧은 한국어 한 문장부터 섬세한 영어 묘사까지.</p>
      </header>
      <div
        ref={stageRef}
        className="orbit-stage"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => { setHovered(false); dragRef.current = null; }}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            rotate(event.key === 'ArrowLeft' ? -1 : 1);
          }
        }}
        onPointerDown={(event) => {
          suppressClickRef.current = false;
          if (event.button !== 0 || (event.target as HTMLElement).closest('.orbit-arrow')) return;
          dragRef.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerCancel={() => { dragRef.current = null; }}
        onPointerUp={(event) => {
          const start = dragRef.current;
          dragRef.current = null;
          if (!start) return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            suppressClickRef.current = true;
            setPaused(true);
            rotate(dx < 0 ? 1 : -1);
          }
        }}
        onClickCapture={(event) => {
          if (suppressClickRef.current) {
            event.preventDefault();
            event.stopPropagation();
            suppressClickRef.current = false;
          }
        }}
      >
        {items.map((item, index) => {
          const relative = wrap(index - active, items.length);
          const front = relative === 0 || relative === 1 || relative === items.length - 1;
          return (
            <article
              key={item.src}
              ref={(element) => { slidesRef.current[index] = element; }}
              className={'orbit-slide' + (active === index ? ' is-active' : '')}
              data-index={index}
              data-front={front}
              style={orbitPose(index, active, items.length) as CSSProperties}
              aria-hidden={!front}
              aria-label={String(index + 1) + ' / ' + items.length}
              aria-roledescription="슬라이드"
            >
              <button className="orbit-card" type="button" tabIndex={front ? 0 : -1} onClick={(event) => onSelect(index, event.currentTarget)} aria-label={item.title + ' 이미지와 프롬프트 크게 보기'}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.thumbnail} alt={item.title} width={720} height={720} loading="lazy" decoding="async" draggable={false} />
                <span className="orbit-image-number">{String(index + 1).padStart(2, '0')}</span>
                <span className="orbit-expand" aria-hidden="true">↗</span>
              </button>
            </article>
          );
        })}
        <button className="orbit-arrow orbit-previous" type="button" onClick={() => rotate(-1)} aria-label="갤러리 이전 이미지">
          <svg width="28" height="40" viewBox="0 0 28 40" fill="none" aria-hidden="true"><path d="M20 6L6 20L20 34" stroke="currentColor" strokeWidth="2" /></svg>
        </button>
        <button className="orbit-arrow orbit-next" type="button" onClick={() => rotate(1)} aria-label="갤러리 다음 이미지">
          <svg width="28" height="40" viewBox="0 0 28 40" fill="none" aria-hidden="true"><path d="M8 6L22 20L8 34" stroke="currentColor" strokeWidth="2" /></svg>
        </button>
      </div>
      <div className="orbit-caption" aria-live={paused ? 'polite' : 'off'}>
        <div className="orbit-title-row"><h3>{current.title}</h3><span className="orbit-language">{current.language === 'KO' ? '한국어' : 'ENGLISH'}</span></div>
        <p>{current.prompt}</p>
      </div>
      <div className="orbit-bottom">
        <div className="orbit-navigation">
          <span className="orbit-count">{String(active + 1).padStart(2, '0')} <i>/ {String(items.length).padStart(2, '0')}</i></span>
          <div className="orbit-dots" aria-label="갤러리 이미지 선택">
            {items.map((item, index) => <button type="button" key={item.src} aria-label={item.title + ' 선택'} aria-current={active === index ? 'true' : undefined} onClick={() => moveTo(index)} />)}
          </div>
          <button className="orbit-pause" type="button" onClick={() => setPaused((value) => !value)} aria-pressed={paused} aria-label={paused ? '자동 넘김 재개' : '자동 넘김 일시정지'} disabled={reducedMotion}>{paused || reducedMotion ? '▶' : 'Ⅱ'}</button>
        </div>
      </div>
      <style jsx>{`
        .orbit-gallery { --card-width: 260px; --orbit-radius: 300px; --orbit-depth: 56px; position: relative; isolation: isolate; width: 100%; height: calc(100svh - 88px); min-height: 480px; display: grid; grid-template-rows: auto minmax(0, 1fr) auto auto; gap: 6px; padding: 18px 0 12px; scroll-margin-top: 88px; }
        .orbit-gallery::before { content: ''; position: absolute; z-index: -1; inset: -240px 0 -180px; pointer-events: none; background: linear-gradient(180deg, rgba(3,8,13,0) 0%, rgba(3,8,13,.08) 12%, rgba(3,8,13,.3) 26%, rgba(3,8,13,.64) 42%, rgba(3,8,13,.76) 58%, rgba(3,8,13,.52) 75%, rgba(3,8,13,.18) 90%, rgba(3,8,13,0) 100%); }
        .orbit-heading { padding: 0 1.5rem; margin: 0 auto; text-align: center; position: relative; z-index: 1; }
        .orbit-eyebrow { color: var(--accent-highlight-glow); font: .7rem ui-monospace, monospace; letter-spacing: .2em; }
        .orbit-heading h2 { margin: .55rem 0 .4rem; font-family: var(--font-body); font-size: clamp(1.4rem, 3vw, 2.3rem); line-height: 1.3; word-break: keep-all; }
        .orbit-heading p { color: var(--text-muted); font-size: .95rem; word-break: keep-all; }
        .orbit-stage { position: relative; width: 100%; max-width: 1560px; min-height: 0; margin: 0 auto; touch-action: pan-y; isolation: isolate; overflow: clip; }
        .orbit-slide { position: absolute; left: 50%; top: 50%; width: var(--card-width); aspect-ratio: 1; transform-origin: center; }
        .orbit-slide[data-front=false] { pointer-events: none; }
        .orbit-card { position: relative; display: block; width: 100%; height: 100%; appearance: none; padding: 0; border: 1px solid rgba(var(--accent-highlight-rgb), .35); color: inherit; background: #02070b; cursor: zoom-in; font-family: var(--font-body); overflow: hidden; clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px); }
        .orbit-card img { display: block; width: 100%; height: 100%; object-fit: cover; user-select: none; }
        .is-active .orbit-card { border-color: var(--accent-highlight); }
        .orbit-card:hover { border-color: var(--accent-highlight-glow); }
        .orbit-image-number { position: absolute; top: 14px; left: 16px; font: .75rem ui-monospace, monospace; color: var(--text-primary); text-shadow: 0 1px 5px #000; }
        .orbit-expand { position: absolute; right: 14px; bottom: 12px; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 8px; border: 1px solid var(--border-subtle); background: #02080ac9; color: var(--text-primary); }
        .orbit-arrow { position: absolute; z-index: 60; top: calc(50% + var(--orbit-depth) * .5 + var(--orbit-center-shift, 0px)); transform: translateY(-50%); width: 64px; height: 96px; display: grid; place-items: center; border: 0; border-radius: var(--home-button-radius, 12px); overflow: hidden; background: linear-gradient(110deg,rgba(79,70,229,.38),rgba(129,140,248,.38)); color: rgba(243,240,255,.8); cursor: pointer; transition: background .2s, color .2s; }
        .orbit-arrow:hover { background: linear-gradient(110deg,rgba(79,70,229,.72),rgba(129,140,248,.72)); color: var(--button-foreground); }
        .orbit-previous { left: max(8px, calc(50% - var(--orbit-radius) * .86603 - var(--card-width) * .39063 - 76px)); }
        .orbit-next { right: max(8px, calc(50% - var(--orbit-radius) * .86603 - var(--card-width) * .39063 - 76px)); }
        .orbit-caption { width: 100%; max-width: 630px; margin: 0 auto; padding: 0 1.25rem; text-align: center; height: 88px; }
        .orbit-title-row { display: flex; justify-content: center; gap: .75rem; align-items: center; margin-bottom: .7rem; }
        .orbit-title-row h3 { margin: 0; font: 700 clamp(1.1rem, 2vw, 1.4rem) var(--font-body); }
        .orbit-language { flex-shrink: 0; color: var(--text-muted); font-size: .62rem; letter-spacing: .07em; border: 1px solid var(--border-subtle); padding: .2rem .4rem; }
        .orbit-caption p { overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-height: 1.7; color: #c9c1d8; font-size: .88rem; margin: 0; }
        .orbit-bottom { width: 100%; margin: 0 auto; padding: 0 1rem; text-align: center; color: var(--text-muted); font-size: .78rem; }
        .orbit-navigation { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 1.25rem; }
        .orbit-count { justify-self: end; color: var(--accent-highlight-glow); font: .8rem ui-monospace, monospace; }
        .orbit-count i { font-style: normal; color: var(--text-muted); font-size: .65rem; }
        .orbit-dots { display: flex; gap: 5px; }
        .orbit-dots button { width: 28px; height: 44px; padding: 20px 3px; border: 0; border-radius: var(--home-button-radius, 12px); background: transparent; cursor: pointer; }
        .orbit-dots button::after { content: ''; display: block; height: 3px; border-radius: 999px; background: #42364f; }
        .orbit-dots button[aria-current=true]::after { background: var(--accent-highlight); }
        .orbit-pause { justify-self: start; width: 44px; height: 44px; border: 0; border-radius: var(--home-button-radius, 12px); color: var(--text-muted); background: transparent; cursor: pointer; }
        .orbit-pause:disabled { opacity: .4; cursor: default; }
        button:focus-visible { outline: 2px solid var(--accent-violet-glow); outline-offset: 4px; }
        @media (max-width: 640px) {
          .orbit-gallery { padding: 14px 0 8px; }
          .orbit-heading { padding: 0 1rem; }
          .orbit-heading p { font-size: .83rem; line-height: 1.6; }
          .orbit-arrow { width: 42px; height: 72px; }
          .orbit-arrow svg { width: 20px; height: 32px; }
          .orbit-previous { left: 4px; } .orbit-next { right: 4px; }
          .orbit-caption { padding: 0 1rem; height: 96px; }
          .orbit-title-row { gap: .5rem; }
          .orbit-caption p { font-size: .8rem; }
          .orbit-navigation { gap: .4rem; }
          .orbit-dots { gap: 2px; }
          .orbit-dots button { width: 25px; }
        }
        @media (prefers-reduced-motion: reduce) { .orbit-arrow { transition: none; } }
      `}</style>
    </section>
  );
}
