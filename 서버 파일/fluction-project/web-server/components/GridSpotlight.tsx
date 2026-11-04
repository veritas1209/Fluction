'use client';

import { useEffect, useRef } from 'react';
import styles from './GridSpotlight.module.css';

/** A masked dot field on the existing grid; no render loop or React pointer state. */
export default function GridSpotlight() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const layer = ref.current, host = layer?.parentElement;
    if (!layer || !host) return;
    const media = matchMedia('(hover: hover) and (pointer: fine)');
    const radius = 165;
    let frame = 0, x = 0, y = 0, present = false;
    const hide = () => { present = false; layer.style.opacity = '0'; };
    const update = () => {
      frame = 0;
      if (!present || !media.matches || document.hidden) { layer.style.opacity = '0'; return; }
      const rect = host.getBoundingClientRect();
      if (!rect.width || !rect.height) { layer.style.opacity = '0'; return; }
      const dx = Math.max(rect.left - x, 0, x - rect.right);
      const dy = Math.max(rect.top - y, 0, y - rect.bottom);
      const distance = Math.hypot(dx, dy);
      if (distance >= radius) { layer.style.opacity = '0'; return; }
      layer.style.setProperty('--spotlight-x', `${x - rect.left - host.clientLeft}px`);
      layer.style.setProperty('--spotlight-y', `${y - rect.top - host.clientTop}px`);
      layer.style.opacity = String(1 - distance / radius);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const move = (event: PointerEvent) => {
      if (!media.matches || (event.pointerType !== 'mouse' && event.pointerType !== 'pen')) return;
      x = event.clientX; y = event.clientY; present = true; schedule();
    };
    const preference = () => { if (!media.matches) hide(); };
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('scroll', schedule, { passive: true, capture: true });
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('blur', hide);
    document.addEventListener('pointerleave', hide);
    document.addEventListener('visibilitychange', hide);
    media.addEventListener('change', preference);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('blur', hide);
      document.removeEventListener('pointerleave', hide);
      document.removeEventListener('visibilitychange', hide);
      media.removeEventListener('change', preference);
    };
  }, []);
  return <div ref={ref} className={styles.spotlight} data-grid-spotlight aria-hidden="true" />;
}
