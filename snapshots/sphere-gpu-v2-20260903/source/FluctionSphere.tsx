'use client';

import * as THREE from 'three';
import { useEffect, useRef } from 'react';

interface Props {
  scrollSync?: boolean;
  position?: 'center' | 'right';
  className?: string;
}

type QualityTier = 'low' | 'base' | 'high';

const SPHERE_ASSET_URL = '/assets/fluction-sphere-points-v1.bin';
const QUALITY: Record<QualityTier, { count: number; dpr: number }> = {
  low: { count: 14_000, dpr: 1 },
  base: { count: 20_000, dpr: 1.25 },
  high: { count: 30_000, dpr: 1.5 },
};

let positionCache: Float32Array | null = null;
let positionPromise: Promise<Float32Array> | null = null;
let phaseCache: Float32Array | null = null;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function buildFallbackPositions(count: number): Float32Array {
  const radius = 250;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const positions = new Float32Array(count * 3);

  for (let index = 0; index < count; index++) {
    const normalized = (index + 0.5) / count;
    const y = 1 - normalized * 2;
    const ringRadius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = index * goldenAngle;
    const x = Math.cos(theta) * ringRadius;
    const z = Math.sin(theta) * ringRadius;
    const landNoise = Math.sin(x * 8.7 + z * 3.1) * Math.cos(y * 7.3 - x * 2.4);
    const flare = index % 10 < 3 && landNoise > 0.12 ? 1.06 + (index % 6) * 0.018 : 1;
    const altitude = (0.985 + ((index * 16807) % 997) / 997 * 0.07) * flare;
    const offset = index * 3;
    positions[offset] = x * radius * altitude;
    positions[offset + 1] = y * radius * altitude;
    positions[offset + 2] = z * radius * altitude;
  }

  return positions;
}

async function loadSpherePositions(): Promise<Float32Array> {
  if (positionCache) return positionCache;
  if (positionPromise) return positionPromise;

  positionPromise = fetch(SPHERE_ASSET_URL, { cache: 'force-cache' })
    .then(async (response) => {
      if (!response.ok) throw new Error(`sphere asset HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength % 12 !== 0) throw new Error('invalid sphere asset length');
      const pointCount = buffer.byteLength / 12;
      if (pointCount < QUALITY.low.count) throw new Error('sphere asset has too few points');
      const availableCount = Math.min(pointCount, QUALITY.high.count);
      positionCache = new Float32Array(buffer.slice(0, availableCount * 12));
      return positionCache;
    })
    .catch((error) => {
      console.warn('[FluctionSphere] using lightweight fallback geometry', error);
      positionCache = buildFallbackPositions(QUALITY.base.count);
      return positionCache;
    });

  return positionPromise;
}

function getPhaseAttribute(count: number): Float32Array {
  if (phaseCache && phaseCache.length >= count) return phaseCache.subarray(0, count);
  phaseCache = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    const hash = Math.sin(index * 12.9898 + 78.233) * 43758.5453;
    phaseCache[index] = (hash - Math.floor(hash)) * Math.PI * 2;
  }
  return phaseCache;
}

const vertexShader = /* glsl */ `
  uniform float uPixelRatio;
  uniform float uPointSize;
  uniform float uTime;
  uniform vec2 uDeformation;
  uniform float uWobble;

  attribute float aPhase;
  varying float vBrightness;

  void main() {
    vec3 normalDirection = normalize(position);
    float deformationLength = min(length(uDeformation), 26.0);
    vec2 deformationDirection = deformationLength > 0.001
      ? normalize(uDeformation)
      : vec2(0.0, 1.0);
    float directional = dot(normalDirection.xy, deformationDirection);
    float quadrupole = directional * directional - 0.333333;
    float ripple = sin(aPhase + uTime * 1.65 + normalDirection.z * 4.0)
      * min(abs(uWobble), 14.0) * 0.075;
    float radialOffset = -directional * deformationLength * 0.42
      + quadrupole * min(abs(uWobble), 14.0) * 0.24
      + ripple;

    vec3 displaced = position + normalDirection * radialOffset;
    displaced.xy += uDeformation * (0.055 + max(0.0, -directional) * 0.025);

    vec4 modelViewPosition = modelViewMatrix * vec4(displaced, 1.0);
    gl_Position = projectionMatrix * modelViewPosition;
    gl_PointSize = uPointSize * uPixelRatio * (0.92 + max(0.0, normalDirection.z) * 0.12);
    vBrightness = 0.9 + max(0.0, -directional) * 0.16 + abs(ripple) * 0.015;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vBrightness;

  void main() {
    vec2 centered = gl_PointCoord - vec2(0.5);
    float distanceFromCenter = length(centered);
    if (distanceFromCenter > 0.5) discard;
    float alpha = smoothstep(0.5, 0.08, distanceFromCenter) * uOpacity;
    gl_FragColor = vec4(uColor * vBrightness, alpha);
  }
`;

export default function FluctionSphere({
  scrollSync = false,
  position = 'center',
  className = '',
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | null = null;

    const initialize = async () => {
      const container = containerRef.current;
      if (!container) return;

      const positions = await loadSpherePositions();
      if (cancelled || !containerRef.current) return;

      const availableCount = positions.length / 3;
      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const nativePixelRatio = window.devicePixelRatio || 1;
      const startedAt = performance.now();

      const camera = new THREE.OrthographicCamera(0, window.innerWidth, 0, window.innerHeight, -10_000, 10_000);
      camera.position.z = 5;

      const scene = new THREE.Scene();
      scene.background = null;

      const renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
      renderer.setClearColor(0x000000, 0);

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('aPhase', new THREE.BufferAttribute(getPhaseAttribute(availableCount), 1));

      const uniforms = {
        uColor: { value: new THREE.Color('#58ff8d') },
        uDeformation: { value: new THREE.Vector2() },
        uWobble: { value: 0 },
        uTime: { value: 0 },
        uPointSize: { value: 1.2 },
        uPixelRatio: { value: 1 },
        uOpacity: { value: 0.84 },
      };
      const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        transparent: true,
        opacity: 0.84,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const particles = new THREE.Points(geometry, material);
      particles.frustumCulled = false;

      const sphereGroup = new THREE.Group();
      sphereGroup.add(particles);
      scene.add(sphereGroup);

      const getSpherePosition = () => {
        if (position === 'right') return { x: window.innerWidth * 0.7, y: window.innerHeight * 0.5 };
        return { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
      };

      const updateSpherePosition = () => {
        const nextPosition = getSpherePosition();
        sphereGroup.position.set(nextPosition.x, nextPosition.y, 0);
      };
      updateSpherePosition();

      renderer.domElement.style.position = 'absolute';
      renderer.domElement.style.inset = '0';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      renderer.domElement.style.pointerEvents = 'none';
      container.appendChild(renderer.domElement);

      let currentTier: QualityTier = prefersReducedMotion ? 'low' : 'base';
      let currentCount = 0;
      let currentDpr = 1;
      let lastMeasuredFps = 0;
      let highQualityWindows = 0;

      const applyQuality = (tier: QualityTier) => {
        currentTier = tier;
        currentCount = Math.min(QUALITY[tier].count, availableCount);
        currentDpr = Math.min(nativePixelRatio, QUALITY[tier].dpr);
        geometry.setDrawRange(0, currentCount);
        uniforms.uPixelRatio.value = currentDpr;
        renderer.setPixelRatio(currentDpr);
        renderer.setSize(window.innerWidth, window.innerHeight, false);
      };
      applyQuality(currentTier);

      const palette = [
        new THREE.Color('#58ff8d'),
        new THREE.Color('#00ff84'),
        new THREE.Color('#00f5c4'),
        new THREE.Color('#45ff9a'),
        new THREE.Color('#58ff8d'),
      ];
      const sphereColor = new THREE.Color();

      let pendingX = 0;
      let pendingY = 0;
      let deformationX = 0;
      let deformationY = 0;
      let velocityX = 0;
      let velocityY = 0;
      let wobble = 0;
      let wobbleVelocity = 0;
      let deformationActive = false;
      let hasPointerPosition = false;
      let lastPointerX = 0;
      let lastPointerY = 0;
      let lastScrollY = window.scrollY;

      const addImpulse = (x: number, y: number) => {
        pendingX = clamp(pendingX + x, -120, 120);
        pendingY = clamp(pendingY + y, -120, 120);
        deformationActive = true;
      };

      const onPointerMove = (event: PointerEvent) => {
        if (!hasPointerPosition) {
          lastPointerX = event.clientX;
          lastPointerY = event.clientY;
          hasPointerPosition = true;
          return;
        }
        addImpulse(event.clientX - lastPointerX, event.clientY - lastPointerY);
        lastPointerX = event.clientX;
        lastPointerY = event.clientY;
      };

      const onScroll = () => {
        const nextScrollY = window.scrollY;
        addImpulse(0, (nextScrollY - lastScrollY) * 0.6);
        lastScrollY = nextScrollY;
      };

      window.addEventListener('pointermove', onPointerMove, { passive: true });
      if (scrollSync) window.addEventListener('scroll', onScroll, { passive: true });

      const fixedStep = 1 / 120;
      let physicsAccumulator = 0;
      let lastPhysicsAt = startedAt;

      const updatePhysics = (now: number) => {
        const elapsedSeconds = Math.min((now - lastPhysicsAt) / 1000, 0.05);
        lastPhysicsAt = now;
        physicsAccumulator = Math.min(physicsAccumulator + elapsedSeconds, 0.05);

        if (pendingX !== 0 || pendingY !== 0) {
          const impulseMagnitude = Math.hypot(pendingX, pendingY);
          velocityX += pendingX * 8.5;
          velocityY += pendingY * 8.5;
          wobbleVelocity += Math.min(impulseMagnitude, 90) * 1.15;
          pendingX = 0;
          pendingY = 0;
        }

        let steps = 0;
        while (physicsAccumulator >= fixedStep && steps < 6) {
          const spring = 25;
          const damping = 8.2;
          velocityX += (-spring * deformationX - damping * velocityX) * fixedStep;
          velocityY += (-spring * deformationY - damping * velocityY) * fixedStep;
          deformationX += velocityX * fixedStep;
          deformationY += velocityY * fixedStep;

          const wobbleSpring = 34;
          const wobbleDamping = 7.4;
          wobbleVelocity += (-wobbleSpring * wobble - wobbleDamping * wobbleVelocity) * fixedStep;
          wobble += wobbleVelocity * fixedStep;

          physicsAccumulator -= fixedStep;
          steps += 1;
        }

        if (
          Math.abs(deformationX) < 0.004
          && Math.abs(deformationY) < 0.004
          && Math.abs(velocityX) < 0.02
          && Math.abs(velocityY) < 0.02
          && Math.abs(wobble) < 0.004
          && Math.abs(wobbleVelocity) < 0.02
        ) {
          deformationX = 0;
          deformationY = 0;
          velocityX = 0;
          velocityY = 0;
          wobble = 0;
          wobbleVelocity = 0;
          deformationActive = false;
        }

        uniforms.uDeformation.value.set(deformationX, deformationY);
        uniforms.uWobble.value = wobble;
      };

      let performanceWindowStart = 0;
      let performanceLastFrame = 0;
      let performanceFrameTotal = 0;
      let performanceSamples = 0;
      let calibrationComplete = prefersReducedMotion;

      const resetPerformanceWindow = (now: number) => {
        performanceWindowStart = now;
        performanceLastFrame = now;
        performanceFrameTotal = 0;
        performanceSamples = 0;
      };

      const samplePerformance = (now: number, enabled: boolean) => {
        if (!enabled) {
          resetPerformanceWindow(now);
          return;
        }
        if (!performanceWindowStart) {
          resetPerformanceWindow(now);
          return;
        }

        const frameTime = now - performanceLastFrame;
        performanceLastFrame = now;
        if (frameTime > 0 && frameTime < 120) {
          performanceFrameTotal += frameTime;
          performanceSamples += 1;
        }

        if (now - performanceWindowStart < 2_000 || performanceSamples < 20) return;

        lastMeasuredFps = 1000 / (performanceFrameTotal / performanceSamples);
        let targetTier: QualityTier = 'base';
        if (lastMeasuredFps < 30) {
          targetTier = 'low';
          highQualityWindows = 0;
        } else if (lastMeasuredFps >= 50) {
          highQualityWindows += 1;
          targetTier = highQualityWindows >= 2 ? 'high' : currentTier;
        } else {
          highQualityWindows = 0;
          targetTier = 'base';
        }

        if (targetTier !== currentTier) applyQuality(targetTier);
        resetPerformanceWindow(now);
      };

      const diagnosticWindow = window as Window & {
        __FLUCTION_SPHERE_DIAGNOSTICS__?: {
          renderer: THREE.WebGLRenderer['info'];
          getState: () => Record<string, number | string | boolean>;
        };
      };
      const diagnostics = {
        renderer: renderer.info,
        getState: () => ({
          tier: currentTier,
          particleCount: currentCount,
          pixelRatio: currentDpr,
          measuredFps: Number(lastMeasuredFps.toFixed(1)),
          calibrationComplete,
          assetPointCount: availableCount,
          deformationActive,
        }),
      };
      diagnosticWindow.__FLUCTION_SPHERE_DIAGNOSTICS__ = diagnostics;

      let rafId = 0;
      let lastRenderedAt = 0;

      const render = (now: number) => {
        rafId = 0;
        if (!calibrationComplete && now - startedAt > 6_500) calibrationComplete = true;
        const fullRate = !calibrationComplete || deformationActive;
        const frameInterval = prefersReducedMotion ? 1000 / 15 : fullRate ? 0 : 1000 / 30;
        if (frameInterval > 0 && now - lastRenderedAt < frameInterval - 1) {
          rafId = requestAnimationFrame(render);
          return;
        }

        lastRenderedAt = now;
        const elapsed = (now - startedAt) / 1000;
        updatePhysics(now);

        const palettePosition = ((elapsed % 30) / 30) * (palette.length - 1);
        const paletteIndex = Math.min(Math.floor(palettePosition), palette.length - 2);
        const mixValue = palettePosition - paletteIndex;
        const smoothMix = mixValue * mixValue * (3 - 2 * mixValue);
        sphereColor.lerpColors(palette[paletteIndex], palette[paletteIndex + 1], smoothMix);
        uniforms.uColor.value.copy(sphereColor);
        uniforms.uTime.value = elapsed;

        sphereGroup.rotation.x = elapsed * 0.5;
        sphereGroup.rotation.y = elapsed * 0.3;
        renderer.render(scene, camera);
        samplePerformance(now, !prefersReducedMotion && (!calibrationComplete || deformationActive));
        rafId = requestAnimationFrame(render);
      };
      rafId = requestAnimationFrame(render);

      const onVisibilityChange = () => {
        if (document.hidden) {
          cancelAnimationFrame(rafId);
          rafId = 0;
          return;
        }
        lastPhysicsAt = performance.now();
        physicsAccumulator = 0;
        resetPerformanceWindow(lastPhysicsAt);
        if (!rafId) rafId = requestAnimationFrame(render);
      };

      const onResize = () => {
        camera.left = 0;
        camera.right = window.innerWidth;
        camera.top = 0;
        camera.bottom = window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight, false);
        updateSpherePosition();
      };

      document.addEventListener('visibilitychange', onVisibilityChange);
      window.addEventListener('resize', onResize);

      cleanup = () => {
        cancelAnimationFrame(rafId);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('pointermove', onPointerMove);
        if (scrollSync) window.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onResize);
        if (diagnosticWindow.__FLUCTION_SPHERE_DIAGNOSTICS__ === diagnostics) {
          delete diagnosticWindow.__FLUCTION_SPHERE_DIAGNOSTICS__;
        }
        if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
        geometry.dispose();
        material.dispose();
        renderer.dispose();
      };

      if (cancelled) cleanup();
    };

    void initialize().catch((error) => {
      console.error('[FluctionSphere] initialization failed', error);
    });

    return () => {
      cancelled = true;
      cleanup?.();
      cleanup = null;
    };
  }, [scrollSync, position]);

  return (
    <div
      ref={containerRef}
      className={`pointer-events-none ${className}`}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        zIndex: 0,
        contain: 'strict',
      }}
      aria-hidden="true"
    />
  );
}
