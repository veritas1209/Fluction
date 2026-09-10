'use client';

import * as THREE from 'three';
import { useEffect, useRef } from 'react';

/**
 * Three.js 구체 컴포넌트
 *
 * props:
 *   - scrollSync: 스크롤 시 함께 움직이고 출렁임 (메인 페이지용)
 *                 false면 화면에 fixed (로그인/회원가입)
 *                 true면 viewport fixed지만 스크롤 velocity가 출렁임에 반영됨
 *   - position: 화면 어디에 구체를 배치할지 ('center' | 'right')
 *   - className: 추가 클래스
 */

interface Props {
  scrollSync?: boolean;
  position?: 'center' | 'right';
  className?: string;
}

export default function FluctionSphere({
  scrollSync = false,
  position = 'center',
  className = '',
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    let cancelled = false;

    (async () => {
      if (cancelled || !containerRef.current) return;

      const container = containerRef.current;
      const pixR = window.devicePixelRatio || 1;
      const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const deviceMemory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
      const isLowPowerDevice = navigator.hardwareConcurrency <= 4 || deviceMemory <= 4;
      const PARTICLE_COUNT = prefersReducedMotion ? 6000 : isMobile ? 12000 : isLowPowerDevice ? 20000 : 30000;
      const maxPixelRatio = isMobile || isLowPowerDevice ? 1.25 : 1.5;

      const startedAt = performance.now();

      // ─── Noise ───
      const noiseCache = new Map<number, number>();
      const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
      const lerp = (t: number, a: number, b: number) => a + t * (b - a);
      const grad = (hash: number, x: number, y: number, z: number) => {
        const h = hash & 15;
        const u = h < 8 ? x : y;
        const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
        return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
      };
      const noise3D = (x: number, y: number, z: number): number => {
        const key = ((Math.round(x * 100) + 512) * 2048 + (Math.round(y * 100) + 512)) * 2048
          + (Math.round(z * 100) + 512);
        if (noiseCache.has(key)) return noiseCache.get(key)!;
        const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
        x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
        const u = fade(x), v = fade(y), w = fade(z);
        const A = (X + Y + Z) % 256, B = (X + Y + Z + 1) % 256;
        const result = lerp(w,
          lerp(v, lerp(u, grad(A, x, y, z), grad(B, x - 1, y, z)),
            lerp(u, grad(A + 1, x, y - 1, z), grad(B + 1, x - 1, y - 1, z))),
          lerp(v, lerp(u, grad(A + 1, x, y, z - 1), grad(B + 1, x - 1, y, z - 1)),
            lerp(u, grad(A + 2, x, y - 1, z - 1), grad(B + 2, x - 1, y - 1, z - 1))));
        if (noiseCache.size < 10000) noiseCache.set(key, result);
        return result;
      };

      // ─── 파티클 구체 생성 ───
      const createContinentParticles = (size: number, color: THREE.Color, count: number, seed: number) => {
        const positions: number[] = [];
        const scale = 1.0, continentThreshold = 0.2;
        const backgroundRatio = 0.3, flareRatio = 0.3;
        const continentDensityMultiplier = 5;

        const backgroundCount = Math.floor(count * backgroundRatio);
        const flareCount = Math.floor(count * flareRatio);
        const continentBudget = count - backgroundCount - flareCount;

        let attempts = 0, continentPoints = 0;
        const maxAttempts = continentBudget * continentDensityMultiplier;
        while (continentPoints < continentBudget && attempts < maxAttempts) {
          attempts++;
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.acos(2 * Math.random() - 1);
          const x = Math.sin(phi) * Math.cos(theta);
          const y = Math.sin(phi) * Math.sin(theta);
          const z = Math.cos(phi);
          let n = noise3D(x * scale + seed * 10, y * scale + seed * 10, z * scale + seed * 10);
          n += noise3D(x * scale * 2 + seed * 10, y * scale * 2 + seed * 10, z * scale * 2 + seed * 10) * 0.5;
          if (n > continentThreshold) {
            const density = Math.max(0, (n - continentThreshold) / 0.1);
            if (Math.random() < density * 0.9 + 0.1) {
              const alt = 0.98 + Math.random() * 0.1;
              positions.push(x * size * alt, y * size * alt, z * size * alt);
              continentPoints++;
            }
          }
        }

        const flareStreaks = Math.floor(flareCount / 6);
        for (let streak = 0; streak < flareStreaks; streak++) {
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.acos(2 * Math.random() - 1);
          const x = Math.sin(phi) * Math.cos(theta);
          const y = Math.sin(phi) * Math.sin(theta);
          const z = Math.cos(phi);
          let n = noise3D(x * scale + seed * 10, y * scale + seed * 10, z * scale + seed * 10);
          n += noise3D(x * scale * 2 + seed * 10, y * scale * 2 + seed * 10, z * scale * 2 + seed * 10) * 0.5;
          if (n > continentThreshold) {
            const density = Math.max(0, (n - continentThreshold) / 0.1);
            const streakLen = Math.floor(5 + density * 5);
            for (let step = 0; step < streakLen; step++) {
              const dist = 1.05 + step * 0.02;
              const ro = 0.98 + Math.random() * 0.04;
              positions.push(x * size * dist * ro, y * size * dist * ro, z * size * dist * ro);
            }
          }
        }

        for (let i = 0; i < backgroundCount; i++) {
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.acos(2 * Math.random() - 1);
          const alt = 0.96 + Math.random() * 0.08;
          positions.push(
            Math.sin(phi) * Math.cos(theta) * size * alt,
            Math.sin(phi) * Math.sin(theta) * size * alt,
            Math.cos(phi) * size * alt
          );
        }

        const positionArray = new Float32Array(positions);
        const originalPositions = new Float32Array(positionArray);
        const velocities = new Float32Array(positionArray.length);
        const originalRadii = new Float32Array(positionArray.length / 3);
        for (let i = 0; i < originalRadii.length; i++) {
          const i3 = i * 3;
          const x = positionArray[i3], y = positionArray[i3 + 1], z = positionArray[i3 + 2];
          originalRadii[i] = Math.sqrt(x * x + y * y + z * z);
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positionArray, 3));

        const material = new THREE.PointsMaterial({
          size: 1.2,
          color: color,
          transparent: true,
          opacity: 0.84,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });

        const points = new THREE.Points(geometry, material);
        points.userData.particleState = { velocities, originalPositions, originalRadii };
        return points;
      };

      // ─── 씬 셋업 ───
      let camera = new THREE.OrthographicCamera(0, window.innerWidth, 0, window.innerHeight, -10000, 10000);
      camera.position.z = 5.0;

      const scene = new THREE.Scene();
      scene.background = null;
      scene.add(camera);

      const renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(pixR, maxPixelRatio));
      renderer.setSize(window.innerWidth, window.innerHeight, false);
      renderer.setClearColor(0x000000, 0);

      const world = new THREE.Object3D();
      scene.add(world);

      container.appendChild(renderer.domElement);
      renderer.domElement.style.position = 'absolute';
      renderer.domElement.style.top = '0';
      renderer.domElement.style.left = '0';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.pointerEvents = 'none';

      // ─── 구체 배치 위치 계산 ───
      const getSpherePosition = () => {
        const w = window.innerWidth;
        const h = window.innerHeight;
        if (position === 'right') {
          // 우측 60% 영역의 중앙
          return { x: w * 0.7, y: h * 0.5 };
        }
        return { x: w * 0.5, y: h * 0.5 };
      };

      const sphereGroup = new THREE.Group();
      const color = new THREE.Color('hsl(140, 100%, 50%)');
      const radius = 250;
      const particles = createContinentParticles(radius, color, PARTICLE_COUNT, 0);
      const particleMaterial = particles.material as THREE.PointsMaterial;
      const spherePalette = [
        new THREE.Color('#58ff8d'),
        new THREE.Color('#00ff84'),
        new THREE.Color('#00f5c4'),
        new THREE.Color('#45ff9a'),
        new THREE.Color('#58ff8d'),
      ];
      const sphereColor = new THREE.Color();
      sphereGroup.add(particles);
      const initPos = getSpherePosition();
      sphereGroup.position.x = initPos.x;
      sphereGroup.position.y = initPos.y;
      (sphereGroup.userData as { velocity: { x: number; y: number } }).velocity = { x: 0, y: 0 };
      world.add(sphereGroup);

      // ─── velocity source ───
      const mouseDelta = { x: 0, y: 0 };
      const lastMouse = { x: 0, y: 0 };
      const smoothDelta = { x: 0, y: 0 };
      let hasMousePosition = false;
      let deformationActive = false;

      const onMouseMove = (e: MouseEvent) => {
        if (!hasMousePosition) {
          lastMouse.x = e.clientX;
          lastMouse.y = e.clientY;
          hasMousePosition = true;
          return;
        }
        mouseDelta.x += e.clientX - lastMouse.x;
        mouseDelta.y += e.clientY - lastMouse.y;
        lastMouse.x = e.clientX;
        lastMouse.y = e.clientY;
        deformationActive = true;
      };
      window.addEventListener('mousemove', onMouseMove);

      let lastScrollY = window.scrollY;
      let scrollDelta = 0;
      const onScroll = () => {
        const cur = window.scrollY;
        scrollDelta += cur - lastScrollY;
        lastScrollY = cur;
        deformationActive = true;
      };
      if (scrollSync) {
        window.addEventListener('scroll', onScroll, { passive: true });
      }

      const updateSphereParticles = (group: THREE.Object3D) => {
        const sphereVel = (group.userData as { velocity: { x: number; y: number } }).velocity;
        const velocityMag = Math.sqrt(sphereVel.x * sphereVel.x + sphereVel.y * sphereVel.y);
        const radialPush = Math.min(velocityMag * 0.5 + 3, 10);
        let maxMotion = 0;

        for (let li = 0; li < group.children.length; li++) {
          const p = group.children[li] as THREE.Points;
          p.rotation.y += 0.0005;

          const positions = (p.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
          const state = p.userData.particleState as {
            velocities: Float32Array;
            originalPositions: Float32Array;
            originalRadii: Float32Array;
          };
          const { velocities, originalPositions: originals, originalRadii } = state;
          const count = positions.length / 3;

          for (let i = 0; i < count; i++) {
            const i3 = i * 3;
            const x = positions[i3], y = positions[i3 + 1], z = positions[i3 + 2];
            const ox = originals[i3], oy = originals[i3 + 1], oz = originals[i3 + 2];

            velocities[i3] += sphereVel.x * 0.034;
            velocities[i3 + 1] += sphereVel.y * 0.034;
            velocities[i3] += (ox - x) * 0.02;
            velocities[i3 + 1] += (oy - y) * 0.02;
            velocities[i3 + 2] += (oz - z) * 0.02;
            velocities[i3] *= 0.97;
            velocities[i3 + 1] *= 0.97;
            velocities[i3 + 2] *= 0.97;

            const cr = Math.sqrt(x * x + y * y + z * z);
            const or = originalRadii[i];
            if (cr > 0.01) {
              const inv = 1 / cr;
              const dx = x * inv, dy = y * inv, dz = z * inv;
              const push = -(dx * sphereVel.x + dy * sphereVel.y) / Math.max(velocityMag, 0.1);
              const ro = push * radialPush;
              const diff = (or + ro) - cr;
              positions[i3] = x + velocities[i3] + dx * diff * 0.12;
              positions[i3 + 1] = y + velocities[i3 + 1] + dy * diff * 0.12;
              positions[i3 + 2] = z + velocities[i3 + 2] + dz * diff * 0.12;
              maxMotion = Math.max(
                maxMotion,
                Math.abs(velocities[i3]) + Math.abs(velocities[i3 + 1]) + Math.abs(velocities[i3 + 2]) + Math.abs(diff)
              );
            }
          }
          (p.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        }

        if (velocityMag < 0.01 && maxMotion < 0.02) {
          for (const child of group.children) {
            const p = child as THREE.Points;
            const positions = (p.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
            const state = p.userData.particleState as {
              velocities: Float32Array;
              originalPositions: Float32Array;
            };
            positions.set(state.originalPositions);
            state.velocities.fill(0);
            (p.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
          }
          return false;
        }
        return true;
      };

      let rafId = 0;
      let lastRenderedAt = 0;

      const render = (now: number) => {
        rafId = 0;
        const frameInterval = prefersReducedMotion ? 1000 / 15 : deformationActive ? 1000 / 60 : 1000 / 30;
        if (now - lastRenderedAt < frameInterval) {
          rafId = requestAnimationFrame(render);
          return;
        }
        lastRenderedAt = now;
        const elapsed = (now - startedAt) / 1000;

        // 배경의 30초 보라→청록→푸른빛 사이클과 동기화한다.
        // 구체의 정체성인 초록은 유지하고 주변색을 최대 약 20%만 섞는다.
        const palettePosition = ((elapsed % 30) / 30) * (spherePalette.length - 1);
        const paletteIndex = Math.min(Math.floor(palettePosition), spherePalette.length - 2);
        const paletteMixRaw = palettePosition - paletteIndex;
        const paletteMix = paletteMixRaw * paletteMixRaw * (3 - 2 * paletteMixRaw);
        sphereColor.lerpColors(spherePalette[paletteIndex], spherePalette[paletteIndex + 1], paletteMix);
        particleMaterial.color.copy(sphereColor);

        const easing = 0.12;
        smoothDelta.x += (mouseDelta.x - smoothDelta.x) * easing;
        smoothDelta.y += (mouseDelta.y - smoothDelta.y) * easing;
        mouseDelta.x = 0;
        mouseDelta.y = 0;

        // 스크롤 → velocity y에 가산 (출렁임)
        // ★ position은 fixed로 유지 (parallax 없음) — 항상 viewport에 보임
        let scrollVelY = 0;
        if (scrollSync) {
          scrollVelY = scrollDelta * 0.6;
          scrollDelta = 0;
        }

        if (sphereGroup) {
          (sphereGroup.userData as { velocity: { x: number; y: number } }).velocity.x = smoothDelta.x;
          (sphereGroup.userData as { velocity: { x: number; y: number } }).velocity.y = smoothDelta.y + scrollVelY;

          sphereGroup.rotation.x = elapsed * 0.5;
          sphereGroup.rotation.y = elapsed * 0.3;
          if (deformationActive) {
            deformationActive = updateSphereParticles(sphereGroup);
          }
        }

        renderer.render(scene, camera);
        rafId = requestAnimationFrame(render);
      };
      rafId = requestAnimationFrame(render);

      const onVisibilityChange = () => {
        if (document.hidden) {
          cancelAnimationFrame(rafId);
          rafId = 0;
          return;
        }
        if (!rafId) {
          lastRenderedAt = 0;
          rafId = requestAnimationFrame(render);
        }
      };
      document.addEventListener('visibilitychange', onVisibilityChange);

      const onResize = () => {
        camera = new THREE.OrthographicCamera(0, window.innerWidth, 0, window.innerHeight, -10000, 10000);
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight, false);
        if (sphereGroup) {
          const pos = getSpherePosition();
          sphereGroup.position.x = pos.x;
          sphereGroup.position.y = pos.y;
        }
      };
      window.addEventListener('resize', onResize);

      cleanupRef.current = () => {
        cancelAnimationFrame(rafId);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('mousemove', onMouseMove);
        if (scrollSync) window.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onResize);
        try {
          container.removeChild(renderer.domElement);
        } catch {
          // ignore
        }
        renderer.dispose();
        sphereGroup.traverse((obj) => {
          const points = obj as THREE.Points;
          if (points.geometry) points.geometry.dispose();
          if (points.material) {
            const mat = points.material as THREE.Material | THREE.Material[];
            if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
            else mat.dispose();
          }
        });
      };
    })();

    return () => {
      cancelled = true;
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, [scrollSync, position]);

  return (
    <div
      ref={containerRef}
      className={`pointer-events-none ${className}`}
      style={{
        position: 'fixed',  // ★ 항상 fixed — 스크롤해도 viewport에 보임
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        zIndex: 0,
      }}
      aria-hidden="true"
    />
  );
}
