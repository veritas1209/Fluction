'use client';

import { useEffect, useRef } from 'react';
import { mountGenerationVeil } from '@/lib/veil-renderer';
import CosmicBackground from './CosmicBackground';
import styles from './GenerationVeilBackground.module.css';

/** Shared veil with the original star field; galaxy/sphere routes keep their own scene. */
export default function GenerationVeilBackground() {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!host.current || !canvas.current) return;
    return mountGenerationVeil(host.current, canvas.current);
  }, []);
  return (
    <div ref={host} className={styles.background} data-generation-veil data-render-status="fallback" aria-hidden="true">
      <canvas ref={canvas} className={styles.canvas} />
      <CosmicBackground position="center" still desktopMotion starsOnly />
    </div>
  );
}
