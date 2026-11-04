'use client';

import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

export default function ImageLightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (trigger?.isConnected) trigger.focus();
    };
  }, []);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <dialog ref={dialogRef} className="image-lightbox" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('a[href],button:not([disabled])'));
        const first = items[0], last = items[items.length - 1];
        if (!first || !last) return;
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="viewer-content">
        <header className="viewer-toolbar">
          <h2 id={titleId}>{alt}</h2>
          <span className="viewer-ai-label">AI로 생성됨</span>
          <a href={src} download={`fluction-${Date.now()}.png`} className="viewer-download btn-ghost">다운로드</a>
          <button ref={closeRef} type="button" className="viewer-close btn-ghost" onClick={onClose} aria-label="이미지 확대 닫기">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
          </button>
        </header>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} className="viewer-image" draggable={false} />
      </div>
      <style jsx>{`
        .image-lightbox { position:fixed; inset:0; margin:0; width:100vw; height:100dvh; max-width:none; max-height:none; border:0; padding:24px; background:transparent; color:var(--text-primary); overflow:auto; }
        .image-lightbox[open] { display:grid; align-items:center; justify-items:center; }
        .image-lightbox::backdrop { background:rgba(3,2,9,.95); }
        .viewer-content { display:flex; flex-direction:column; align-items:center; gap:16px; max-width:100%; pointer-events:none; }
        .viewer-toolbar { width:100%; min-height:44px; display:flex; align-items:center; gap:16px; pointer-events:auto; }
        .viewer-toolbar h2 { font:500 13px/1.4 var(--font-body); color:var(--text-muted); }
        .viewer-ai-label { font-size:11px; color:var(--accent-highlight-glow); }
        .viewer-download { margin-left:auto; padding:10px 16px; border:1px solid var(--button-border); background:var(--button-gradient); color:var(--button-foreground); font-size:13px; text-decoration:none; }
        .viewer-close { flex-shrink:0; display:grid; place-items:center; width:44px; height:44px; padding:0; border:1px solid var(--button-border); background:var(--button-gradient); color:var(--button-foreground); cursor:pointer; }
        .viewer-image { display:block; width:auto; height:auto; max-width:100%; max-height:calc(100dvh - 124px); object-fit:contain; pointer-events:auto; touch-action:pan-x pan-y pinch-zoom; }
        .viewer-download:hover,.viewer-close:hover { border-color:var(--button-periwinkle); background:var(--button-gradient); }
        .viewer-download:focus-visible,.viewer-close:focus-visible { outline:2px solid var(--accent-highlight-glow); outline-offset:4px; }
        @media(max-width:640px) { .image-lightbox { padding:16px 10px; } .viewer-content { gap:12px; } .viewer-toolbar { gap:10px; } .viewer-toolbar h2 { font-size:11px; } .viewer-ai-label { display:none; } .viewer-download { padding:10px 12px; font-size:12px; } .viewer-image { max-height:calc(100dvh - 108px); } }
      `}</style>
    </dialog>, document.body,
  );
}
