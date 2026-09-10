'use client';

import type * as THREE from 'three';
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
      const THREE = await import('three');
      if (cancelled || !containerRef.current) return;

      const container = containerRef.current;
      const pixR = window.devicePixelRatio || 1;
      const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      const PARTICLE_COUNT = isMobile ? 15000 : 30000;

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayTime = today.getTime();
      const getTime = () => (new Date().getTime() - todayTime) / 1000.0;

      // ─── Noise ───
      const noiseCache = new Map<string, number>();
      const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
      const lerp = (t: number, a: number, b: number) => a + t * (b - a);
      const grad = (hash: number, x: number, y: number, z: number) => {
        const h = hash & 15;
        const u = h < 8 ? x : y;
        const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
        return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
      };
      const noise3D = (x: number, y: number, z: number): number => {
        const key = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`;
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
        const positions: number[] = [], velocities: number[] = [];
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
              velocities.push(0, 0, 0);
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
              velocities.push(0, 0, 0);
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
          velocities.push(0, 0, 0);
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('velocity', new THREE.Float32BufferAttribute(velocities, 3));
        geometry.setAttribute('originalPosition', new THREE.BufferAttribute(new Float32Array(positions), 3));

        const material = new THREE.PointsMaterial({
          size: 1.2,
          color: color,
          transparent: true,
          opacity: 0.7,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });

        return new THREE.Points(geometry, material);
      };

      // ─── 씬 셋업 ───
      let camera = new THREE.OrthographicCamera(0, window.innerWidth, 0, window.innerHeight, -10000, 10000);
      camera.position.z = 5.0;

      const scene = new THREE.Scene();
      scene.background = null;
      scene.add(camera);

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(pixR, 2));
      renderer.setSize(window.innerWidth, window.innerHeight);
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

      scene.add(new THREE.AmbientLight(0x404040));
      const dirLight = new THREE.DirectionalLight(0xffffff, 1);
      dirLight.position.set(0, 128, 128);
      scene.add(dirLight);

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

      const onMouseMove = (e: MouseEvent) => {
        mouseDelta.x += e.clientX - lastMouse.x;
        mouseDelta.y += e.clientY - lastMouse.y;
        lastMouse.x = e.clientX;
        lastMouse.y = e.clientY;
      };
      window.addEventListener('mousemove', onMouseMove);

      let lastScrollY = window.scrollY;
      let scrollDelta = 0;
      const onScroll = () => {
        const cur = window.scrollY;
        scrollDelta += cur - lastScrollY;
        lastScrollY = cur;
      };
      if (scrollSync) {
        window.addEventListener('scroll', onScroll, { passive: true });
      }

      const updateSphereParticles = (group: THREE.Object3D) => {
        const sphereVel = (group.userData as { velocity: { x: number; y: number } }).velocity;
        const velocityMag = Math.sqrt(sphereVel.x * sphereVel.x + sphereVel.y * sphereVel.y);
        const radialPush = Math.min(velocityMag * 0.5 + 3, 10);

        for (let li = 0; li < group.children.length; li++) {
          const p = group.children[li] as THREE.Points;
          p.rotation.y += 0.0005;

          const positions = (p.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
          const velocities = (p.geometry.attributes.velocity as THREE.BufferAttribute).array as Float32Array;
          const originals = (p.geometry.attributes.originalPosition as THREE.BufferAttribute).array as Float32Array;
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
            const or = Math.sqrt(ox * ox + oy * oy + oz * oz);
            if (cr > 0.01) {
              const inv = 1 / cr;
              const dx = x * inv, dy = y * inv, dz = z * inv;
              const push = -(dx * sphereVel.x + dy * sphereVel.y) / Math.max(velocityMag, 0.1);
              const ro = push * radialPush;
              const diff = (or + ro) - cr;
              positions[i3] = x + velocities[i3] + dx * diff * 0.12;
              positions[i3 + 1] = y + velocities[i3 + 1] + dy * diff * 0.12;
              positions[i3 + 2] = z + velocities[i3 + 2] + dz * diff * 0.12;
            }
          }
          (p.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        }
      };

      let rafId = 0;

      const render = () => {
        const elapsed = getTime();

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
          updateSphereParticles(sphereGroup);
        }

        renderer.render(scene, camera);
        rafId = requestAnimationFrame(render);
      };
      render();

      const onResize = () => {
        camera = new THREE.OrthographicCamera(0, window.innerWidth, 0, window.innerHeight, -10000, 10000);
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
        if (sphereGroup) {
          const pos = getSpherePosition();
          sphereGroup.position.x = pos.x;
          sphereGroup.position.y = pos.y;
        }
      };
      window.addEventListener('resize', onResize);

      cleanupRef.current = () => {
        cancelAnimationFrame(rafId);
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
