'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import styles from './cosmic.module.css';

/**
 * 우주 배경 컴포넌트
 *
 * 구성:
 *  - 별: 3층 (먼/중간/가까운) 패럴랙스
 *        외부 공전축과 내부 자전축을 결합한 이중 궤도
 *        30% 별이 5-10초 주기로 깜빡임, 30% 별이 컬러시프트
 *  - 유성: 좌상→우하, 3-5초마다 새로 등장
 *  - 베이스 색: 보라→청록→푸른→보라 30초 사이클
 *
 * props:
 *   - position: 'center' | 'right'  (로그인 페이지에선 'right')
 */

interface Props {
  position?: 'center' | 'right';
  /** Stable, deterministic backdrop for image workspaces (no composited motion). */
  still?: boolean;
  /** Allow the original motion only on desktop/fine-pointer workspaces. */
  desktopMotion?: boolean;
}

interface StarData {
  x: number;
  y: number;
  size: number;
  brightness: number;
  twinkles: boolean;
  shiftsColor: boolean;
  delay: number;
}

// Deterministic random (seed 기반)
function seededRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state * 9301 + 49297) % 233280;
    return state / 233280;
  };
}

function generateStars(count: number, seed: number): StarData[] {
  const rand = seededRandom(seed);
  const stars: StarData[] = [];
  for (let i = 0; i < count; i++) {
    stars.push({
      x: rand() * 100,           // %
      y: rand() * 100,           // %
      size: rand() * 1.5 + 0.5,  // 0.5 ~ 2px
      brightness: rand() * 0.6 + 0.4, // 0.4 ~ 1.0
      twinkles: rand() < 0.3,
      shiftsColor: rand() < 0.3,
      delay: rand() * 10,        // 깜빡임 시작 지연 0~10s
    });
  }
  return stars;
}

export default function CosmicBackground({ position = 'center', still = false, desktopMotion = false }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const layer1Ref = useRef<HTMLDivElement>(null); // 먼 별
  const layer2Ref = useRef<HTMLDivElement>(null); // 중간 별
  const layer3Ref = useRef<HTMLDivElement>(null); // 가까운 별
  // SSR and the first client render use the same quiet background. Resolve the
  // viewport after mount, and react to resizing/accessibility changes in place.
  const [desktopCanAnimate, setDesktopCanAnimate] = useState(false);
  useEffect(() => {
    if (!desktopMotion) return;
    const query = window.matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    const update = () => setDesktopCanAnimate(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [desktopMotion]);
  const stationary = still && !(desktopMotion && desktopCanAnimate);

  // 별 데이터 (마운트 시 한 번만 생성, deterministic)
  const isMobile = typeof window !== 'undefined' &&
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  const total = stationary ? 80 : isMobile ? 200 : 500;
  // 레이어별 분배: 먼 50%, 중간 30%, 가까운 20%
  const farCount = Math.floor(total * 0.5);
  const midCount = Math.floor(total * 0.3);
  const nearCount = total - farCount - midCount;

  const farStars = useMemo(() => generateStars(farCount, 1001), [farCount]);
  const midStars = useMemo(() => generateStars(midCount, 2002), [midCount]);
  const nearStars = useMemo(() => generateStars(nearCount, 3003), [nearCount]);

  // 마우스가 움직인 뒤 레이어가 목표 위치에 도달할 때까지만 RAF를 사용한다.
  useEffect(() => {
    if (stationary) return;
    let rafId = 0;
    let targetX = 0, targetY = 0;
    let currentX = 0, currentY = 0;

    const applyTransforms = () => {
      if (layer1Ref.current) {
        layer1Ref.current.style.transform =
          'translate(' + currentX * 5 + 'px, ' + currentY * 5 + 'px)';
      }
      if (layer2Ref.current) {
        layer2Ref.current.style.transform =
          'translate(' + currentX * 10 + 'px, ' + currentY * 10 + 'px)';
      }
      if (layer3Ref.current) {
        layer3Ref.current.style.transform =
          'translate(' + currentX * 15 + 'px, ' + currentY * 15 + 'px)';
      }
    };

    const tick = () => {
      currentX += (targetX - currentX) * 0.06;
      currentY += (targetY - currentY) * 0.06;
      applyTransforms();

      if (Math.abs(targetX - currentX) + Math.abs(targetY - currentY) > 0.0001) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentX = targetX;
        currentY = targetY;
        applyTransforms();
        rafId = 0;
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      targetX = e.clientX / window.innerWidth - 0.5;
      targetY = e.clientY / window.innerHeight - 0.5;
      if (rafId === 0) rafId = requestAnimationFrame(tick);
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      cancelAnimationFrame(rafId);
    };
  }, [stationary]);

  // 위치 — 로그인 페이지일 땐 우측으로 이동 (구체와 동일)
  const offsetX = position === 'right' ? '20vw' : '0';

  return (
    <div
      ref={containerRef}
      className={stationary ? `${styles.cosmos} ${styles.still}` : styles.cosmos}
      data-cosmic-background
      data-motion={stationary ? 'still' : 'animated'}
      style={{
        // CSS variable로 X 오프셋 주입
        ['--cosmos-offset-x' as string]: offsetX,
      }}
      aria-hidden="true"
    >
      {/* 베이스 색 시프트 레이어 */}
      <div className={styles.colorShift} />

      {/* 공전 좌표계 안에서 별 필드가 별도 축으로 자전한다. */}
      <div className={styles.orbit}>
        <div className={styles.rotator}>
          <div ref={layer1Ref} className={styles.parallaxLayer}>
            <StarLayer stars={farStars} layerClass={styles.farLayer} />
          </div>
          <div ref={layer2Ref} className={styles.parallaxLayer}>
            <StarLayer stars={midStars} layerClass={styles.midLayer} />
          </div>
          <div ref={layer3Ref} className={styles.parallaxLayer}>
            <StarLayer stars={nearStars} layerClass={styles.nearLayer} />
          </div>
        </div>
      </div>

      {/* 유성은 회전 좌표계 밖에서 고정된 진행 벡터를 사용한다. */}
      <div className={styles.meteorContainer}>
        {[...Array(8)].map((_, i) => (
          <div
            key={i}
            className={styles.meteor}
            style={{
              top: `${(i * 13) % 60}%`,
              left: `${(i * 17) % 30}%`,
              animationDelay: `${i * 0.6}s`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

// 별 한 레이어 렌더링
function StarLayer({ stars, layerClass }: { stars: StarData[]; layerClass: string }) {
  return (
    <div className={layerClass}>
      {stars.map((s, i) => (
        <div
          key={i}
          className={
            s.shiftsColor && s.twinkles ? styles.starShiftTwinkle :
            s.shiftsColor ? styles.starShift :
            s.twinkles ? styles.starTwinkle :
            styles.star
          }
          style={{
            left: `${s.x}%`,
            top: `${s.y}%`,
            width: `${s.size}px`,
            height: `${s.size}px`,
            ['--star-opacity' as string]: s.brightness,
            animationDelay: `${s.delay}s`,
          }}
        />
      ))}
    </div>
  );
}
