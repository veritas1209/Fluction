'use client';

import { useEffect, useRef } from 'react';

/** Measure variable-height UI without tying preview size to output resolution. */
export function useGenerationLayout() {
  const workspaceRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const announcementsRef = useRef<HTMLDivElement>(null);
  const noticesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = workspaceRef.current;
    if (!root) return;
    const viewport = window.visualViewport;
    const narrow = window.matchMedia('(max-width: 1099px)');
    let frame = 0, focusFrame = 0, keyboardWasOpen = false, compactWasActive = false;
    const measure = () => {
      frame = 0;
      const focused = document.activeElement instanceof HTMLElement && document.activeElement.matches('input, textarea, [contenteditable="true"]');
      const unzoomed = !viewport || Math.abs(viewport.scale - 1) < .02;
      const covered = viewport && unzoomed ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
      const keyboard = Boolean(narrow.matches && focused && covered > 100);
      const visibleHeight = keyboard && viewport ? viewport.height : window.innerHeight;
      const compact = narrow.matches && visibleHeight < 520;
      root.style.setProperty('--layout-viewport-height', `${Math.round(visibleHeight)}px`);
      root.style.setProperty('--keyboard-inset', `${keyboard ? Math.round(covered) : 0}px`);
      root.dataset.compactViewport = String(compact);
      root.style.setProperty('--composer-height', `${Math.ceil(composerRef.current?.getBoundingClientRect().height ?? 120)}px`);
      const notices = (announcementsRef.current?.getBoundingClientRect().height ?? 0) + (noticesRef.current?.getBoundingClientRect().height ?? 0);
      root.style.setProperty('--notice-height', `${Math.ceil(notices)}px`);
      // In a short visual viewport the composer uses normal flow. Let the
      // composer come into view on entry, including keyboard resize animations.
      if (keyboard && compact && (!keyboardWasOpen || !compactWasActive)) {
        focusFrame = requestAnimationFrame(() => composerRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
      }
      keyboardWasOpen = keyboard;
      compactWasActive = compact;
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    for (const element of [composerRef.current, announcementsRef.current, noticesRef.current]) if (element) observer.observe(element);
    window.addEventListener('resize', schedule, { passive: true });
    viewport?.addEventListener('resize', schedule, { passive: true });
    viewport?.addEventListener('scroll', schedule, { passive: true });
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    narrow.addEventListener('change', schedule);
    measure();
    return () => {
      observer.disconnect(); cancelAnimationFrame(frame); cancelAnimationFrame(focusFrame);
      window.removeEventListener('resize', schedule);
      viewport?.removeEventListener('resize', schedule); viewport?.removeEventListener('scroll', schedule);
      document.removeEventListener('focusin', schedule); document.removeEventListener('focusout', schedule);
      narrow.removeEventListener('change', schedule);
    };
  }, []);
  return { workspaceRef, composerRef, announcementsRef, noticesRef };
}
