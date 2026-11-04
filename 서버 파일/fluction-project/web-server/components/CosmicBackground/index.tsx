'use client';

import { useEffect, useRef } from 'react';
import { mountCosmicStarfield } from '@/lib/cosmic-starfield';
import styles from './cosmic.module.css';

interface Props {
  position?: 'center' | 'right';
  still?: boolean;
  desktopMotion?: boolean;
  starsOnly?: boolean;
}

/** Preserve the original seeded stars, palette, double orbit and parallax.
 * Animated stars use one GPU batch; mobile/reduced-motion keeps a still canvas. */
export default function CosmicBackground({ position = 'center', still = false, desktopMotion = false, starsOnly = false }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fallback = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!host.current || !canvas.current || !fallback.current) return;
    return mountCosmicStarfield(host.current, canvas.current, fallback.current, {
      still, desktopMotion, right: position === 'right', stillClass: styles.still,
    });
  }, [position, still, desktopMotion]);

  return (
    <div ref={host} className={[styles.cosmos, still && styles.still, starsOnly && styles.starsOnly].filter(Boolean).join(' ')}
      data-cosmic-background data-cosmic-stars-only={starsOnly || undefined} data-motion={still ? 'still' : 'animated'} aria-hidden="true">
      {!starsOnly && <div className={styles.colorShift} />}
      <canvas key={`gpu-${position}-${still}-${desktopMotion}`} ref={canvas} className={styles.starCanvas} data-cosmic-star-canvas />
      <canvas ref={fallback} className={styles.starCanvas} data-cosmic-static-canvas />
      <div className={styles.meteorContainer}>
        {Array.from({ length: 8 }, (_, i) => <div key={i} className={styles.meteor}
          style={{ top: `${(i * 13) % 60}%`, left: `${(i * 17) % 30}%`, animationDelay: `${i * .6}s` }} />)}
      </div>
    </div>
  );
}
