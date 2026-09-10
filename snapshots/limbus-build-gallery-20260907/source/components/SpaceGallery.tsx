'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface GalleryItem {
  src: string;
  thumbnail: string;
  title: string;
  language: 'KO' | 'EN';
  prompt: string;
}

export default function SpaceGallery({
  items, modalOpen, onSelect,
}: {
  items: GalleryItem[];
  modalOpen: boolean;
  onSelect: (index: number, trigger: HTMLButtonElement) => void;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(true);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updateMotion = () => setReducedMotion(media.matches);
    const updateVisibility = () => setPageVisible(!document.hidden);
    updateMotion();
    updateVisibility();
    media.addEventListener('change', updateMotion);
    document.addEventListener('visibilitychange', updateVisibility);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.2 });
    if (sectionRef.current) observer.observe(sectionRef.current);
    return () => {
      media.removeEventListener('change', updateMotion);
      document.removeEventListener('visibilitychange', updateVisibility);
      observer.disconnect();
    };
  }, []);

  const moveTo = useCallback((index: number, smooth = true) => {
    const viewport = viewportRef.current;
    const card = viewport?.querySelectorAll<HTMLElement>('.orbit-slide')[index];
    if (!viewport || !card) return;
    const left = card.getBoundingClientRect().left - viewport.getBoundingClientRect().left
      + viewport.scrollLeft - (viewport.clientWidth - card.offsetWidth) / 2;
    viewport.scrollTo({ left, behavior: smooth && !reducedMotion ? 'smooth' : 'instant' });
  }, [reducedMotion]);

  const rotating = !paused && !hovered && !focused && !modalOpen && visible && pageVisible && !reducedMotion;

  useEffect(() => {
    if (!rotating) return;
    const timer = window.setTimeout(() => {
      // 마지막 이미지 뒤에는 첫 이미지로 바로 순환한다.
      moveTo((active + 1) % items.length, active < items.length - 1);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [active, rotating, items.length, moveTo]);

  return (
    <section ref={sectionRef} className="orbit-gallery" aria-label="FLUCTION 우주 갤러리" aria-roledescription="캐러셀">
      <div className="orbit-heading">
        <div>
          <span className="orbit-eyebrow">FLUCTION / GALLERY</span>
          <h2>당신의 언어로 펼치는 우주</h2>
          <p>짧은 한국어 한 문장부터 섬세한 영어 묘사까지.</p>
        </div>
        <div className="orbit-controls">
          <span className="orbit-count">{String(active + 1).padStart(2, '0')} <i>/ {String(items.length).padStart(2, '0')}</i></span>
          <button type="button" onClick={() => moveTo((active - 1 + items.length) % items.length)} aria-label="갤러리 이전 이미지">←</button>
          <button type="button" onClick={() => setPaused((value) => !value)} aria-pressed={paused} aria-label={paused ? '자동 넘김 재개' : '자동 넘김 일시정지'} disabled={reducedMotion}>{paused || reducedMotion ? '▶' : 'Ⅱ'}</button>
          <button type="button" onClick={() => moveTo((active + 1) % items.length)} aria-label="갤러리 다음 이미지">→</button>
        </div>
      </div>
      <div
        ref={viewportRef}
        className="orbit-viewport"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onTouchStart={() => setPaused(true)}
        onFocusCapture={() => setFocused(true)}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
        }}
        onScroll={() => {
          const viewport = viewportRef.current;
          if (!viewport) return;
          const center = viewport.getBoundingClientRect().left + viewport.clientWidth / 2;
          const cards = Array.from(viewport.querySelectorAll<HTMLElement>('.orbit-slide'));
          let nearest = 0;
          let distance = Infinity;
          cards.forEach((card, index) => {
            const rect = card.getBoundingClientRect();
            const nextDistance = Math.abs(rect.left + rect.width / 2 - center);
            if (nextDistance < distance) { nearest = index; distance = nextDistance; }
          });
          setActive(nearest);
        }}
      >
        {items.map((item, index) => (
          <article className={'orbit-slide' + (active === index ? ' is-active' : '')} key={item.src} aria-label={String(index + 1) + ' / ' + items.length} aria-roledescription="슬라이드">
            <button className="orbit-card" type="button" onClick={(event) => onSelect(index, event.currentTarget)} aria-label={item.title + ' 이미지와 프롬프트 크게 보기'}>
              <div className="orbit-image">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.thumbnail} alt={item.title} width={720} height={720} loading="lazy" decoding="async" draggable={false} />
                <span className="orbit-image-number">{String(index + 1).padStart(2, '0')}</span>
                <span className="orbit-expand" aria-hidden="true">↗</span>
              </div>
              <div className="orbit-caption">
                <div className="orbit-title-row"><h3>{item.title}</h3><span className="orbit-language">{item.language === 'KO' ? '한국어' : 'ENGLISH'}</span></div>
                <p>{item.prompt}</p>
              </div>
            </button>
          </article>
        ))}
      </div>
      <div className="orbit-bottom">
        <span>이미지를 눌러 프롬프트를 살펴보세요</span>
        <div className="orbit-dots" aria-label="갤러리 이미지 선택">
          {items.map((item, index) => <button type="button" key={item.src} aria-label={item.title + '로 이동'} aria-current={active === index ? 'true' : undefined} onClick={() => moveTo(index)} />)}
        </div>
      </div>
      <style jsx>{`
        .orbit-gallery { --card-width: clamp(260px, 36vw, 420px); width: 100%; padding: 6rem 0; overflow: hidden; background: linear-gradient(180deg, transparent, rgba(3,8,13,.78) 14%, rgba(3,8,13,.78) 88%, transparent); }
        .orbit-heading { max-width: 1200px; padding: 0 1.5rem; margin: 0 auto 2.5rem; display: flex; align-items: flex-end; justify-content: space-between; gap: 2rem; }
        .orbit-eyebrow { color: var(--accent-green-glow); font: .7rem ui-monospace, monospace; letter-spacing: .2em; }
        .orbit-heading h2 { margin: .85rem 0 .7rem; font-family: var(--font-body); font-size: clamp(1.5rem, 3vw, 2.5rem); line-height: 1.3; word-break: keep-all; }
        .orbit-heading p { color: var(--text-muted); font-size: .95rem; word-break: keep-all; }
        .orbit-controls { display: flex; align-items: center; gap: .5rem; flex-shrink: 0; }
        .orbit-count { margin-right: .8rem; color: var(--accent-green-glow); font: 1rem ui-monospace, monospace; }
        .orbit-count i { font-style: normal; font-size: .75rem; color: var(--text-muted); }
        .orbit-controls button { width: 44px; height: 44px; border: 1px solid rgba(164,184,184,.28); color: #eafcf5; background: #080e16; cursor: pointer; font-size: 1rem; }
        .orbit-controls button:hover { border-color: var(--accent-green); }
        .orbit-controls button:disabled { opacity: .45; cursor: default; }
        .orbit-viewport { display: flex; position: relative; gap: 24px; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x mandatory; padding: 16px calc((100% - var(--card-width)) / 2) 22px; scrollbar-width: none; }
        .orbit-viewport::-webkit-scrollbar { display: none; }
        .orbit-slide { flex: 0 0 var(--card-width); min-width: 0; scroll-snap-align: center; }
        .orbit-card { display: block; width: 100%; appearance: none; padding: 0; border: 0; text-align: left; color: inherit; background: transparent; cursor: zoom-in; font-family: var(--font-body); }
        .orbit-image { position: relative; overflow: hidden; aspect-ratio: 1; border: 1px solid rgba(130,182,162,.28); clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px); background: #02070b; transition: border-color .25s; }
        .orbit-image img { display: block; width: 100%; height: 100%; object-fit: cover; }
        .orbit-image::after { content: ''; position: absolute; inset: 0; pointer-events: none; background: linear-gradient(transparent 72%, rgba(0,5,10,.5)); }
        .is-active .orbit-image, .orbit-card:hover .orbit-image { border-color: #47ed9b; }
        .orbit-image-number { position: absolute; top: 14px; left: 16px; font: .75rem ui-monospace, monospace; color: #d6f7e8; text-shadow: 0 1px 5px #000; }
        .orbit-expand { position: absolute; right: 14px; bottom: 12px; z-index: 1; display: grid; place-items: center; width: 30px; height: 30px; border: 1px solid #809b8a; background: #02080ac9; color: #f2fff6; }
        .orbit-caption { padding: 1.1rem .15rem 0; }
        .orbit-title-row { display: flex; justify-content: space-between; gap: .75rem; align-items: center; margin-bottom: .6rem; }
        .orbit-title-row h3 { margin: 0; font: 700 1.15rem var(--font-body); }
        .orbit-language { flex-shrink: 0; color: #9db9ad; font-size: .65rem; letter-spacing: .07em; border: 1px solid #345148; padding: .2rem .4rem; }
        .orbit-caption p { height: 3.2em; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-height: 1.6; color: #bbbfcf; font-size: .84rem; margin: 0; }
        .orbit-bottom { max-width: 1200px; padding: 0 1.5rem; margin: 1.5rem auto 0; display: flex; justify-content: space-between; align-items: center; gap: 1rem; color: var(--text-muted); font-size: .8rem; }
        .orbit-dots { display: flex; gap: 5px; }
        .orbit-dots button { width: 27px; height: 32px; padding: 14px 3px; border: 0; background: transparent; cursor: pointer; }
        .orbit-dots button::after { content: ''; display: block; height: 3px; background: #39424b; }
        .orbit-dots button[aria-current=true]::after { background: var(--accent-green); }
        button:focus-visible { outline: 2px solid var(--accent-violet-glow); outline-offset: 4px; }
        @media (max-width: 640px) {
          .orbit-gallery { --card-width: 78vw; padding: 4rem 0; }
          .orbit-heading { padding-inline: 1rem; flex-direction: column; align-items: flex-start; gap: 1.25rem; margin-bottom: 1rem; }
          .orbit-viewport { gap: 16px; }
          .orbit-bottom { padding-inline: 1rem; flex-direction: column; align-items: flex-start; gap: .6rem; }
        }
        @media (prefers-reduced-motion: reduce) { .orbit-image { transition: none; } }
      `}</style>
    </section>
  );
}
