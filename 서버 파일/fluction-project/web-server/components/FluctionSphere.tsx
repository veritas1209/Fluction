'use client';

import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import { useEffect, useRef } from 'react';

interface Props {
  scrollSync?: boolean;
  position?: 'center' | 'right';
  className?: string;
}

type QualityTier = 'low' | 'base' | 'high';

const SPHERE_ASSET_URL = '/assets/fluction-sphere-points-v1.bin';
const TEXTURE_WIDTH = 256;
const TEXTURE_HEIGHT = 128;
const QUALITY: Record<QualityTier, { count: number; dpr: number }> = {
  low: { count: 14_000, dpr: 1 },
  base: { count: 20_000, dpr: 1.25 },
  high: { count: 30_000, dpr: 1.5 },
};

let positionCache: Float32Array | null = null;
let positionPromise: Promise<Float32Array> | null = null;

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

const velocityShader = /* glsl */ `
  uniform sampler2D originalPosition;
  uniform vec2 sphereVelocity;

  void main() {
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    vec3 current = texture2D(texturePosition, uv).xyz;
    vec3 original = texture2D(originalPosition, uv).xyz;
    vec3 velocity = texture2D(textureVelocity, uv).xyz;

    velocity.xy += sphereVelocity * 0.034;
    velocity += (original - current) * 0.02;
    velocity *= 0.97;

    gl_FragColor = vec4(velocity, 1.0);
  }
`;

const positionShader = /* glsl */ `
  uniform sampler2D originalPosition;
  uniform vec2 sphereVelocity;

  void main() {
    vec2 uv = gl_FragCoord.xy / resolution.xy;
    vec3 current = texture2D(texturePosition, uv).xyz;
    vec3 original = texture2D(originalPosition, uv).xyz;
    vec3 velocity = texture2D(textureVelocity, uv).xyz;

    velocity.xy += sphereVelocity * 0.034;
    velocity += (original - current) * 0.02;
    velocity *= 0.97;

    float currentRadius = length(current);
    float originalRadius = length(original);
    float velocityMagnitude = length(sphereVelocity);
    float radialPush = min(velocityMagnitude * 0.5 + 3.0, 10.0);

    if (currentRadius > 0.01) {
      vec3 normalDirection = current / currentRadius;
      float push = -dot(normalDirection.xy, sphereVelocity)
        / max(velocityMagnitude, 0.1);
      float radiusDifference = (originalRadius + push * radialPush) - currentRadius;
      current += velocity + normalDirection * radiusDifference * 0.12;
    }

    gl_FragColor = vec4(current, 1.0);
  }
`;

const renderVertexShader = /* glsl */ `
  uniform sampler2D positionTexture;
  uniform float pixelRatio;
  uniform float pointSize;
  attribute vec2 reference;

  void main() {
    vec3 particlePosition = texture2D(positionTexture, reference).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(particlePosition, 1.0);
    gl_PointSize = pointSize * pixelRatio;
  }
`;

const renderFragmentShader = /* glsl */ `
  uniform vec3 sphereColor;
  uniform float opacity;

  void main() {
    gl_FragColor = vec4(sphereColor, opacity);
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
      const renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
      renderer.setClearColor(0x000000, 0);

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const references = new Float32Array(availableCount * 2);
      for (let index = 0; index < availableCount; index++) {
        references[index * 2] = ((index % TEXTURE_WIDTH) + 0.5) / TEXTURE_WIDTH;
        references[index * 2 + 1] = (Math.floor(index / TEXTURE_WIDTH) + 0.5) / TEXTURE_HEIGHT;
      }
      geometry.setAttribute('reference', new THREE.BufferAttribute(references, 2));

      const gpuCompute = new GPUComputationRenderer(TEXTURE_WIDTH, TEXTURE_HEIGHT, renderer);
      const positionTexture = gpuCompute.createTexture();
      const velocityTexture = gpuCompute.createTexture();
      const originalTexture = gpuCompute.createTexture();
      const positionData = positionTexture.image.data as Float32Array;
      const originalData = originalTexture.image.data as Float32Array;

      for (let index = 0; index < availableCount; index++) {
        const sourceOffset = index * 3;
        const textureOffset = index * 4;
        const x = positions[sourceOffset];
        const y = positions[sourceOffset + 1];
        const z = positions[sourceOffset + 2];
        positionData[textureOffset] = originalData[textureOffset] = x;
        positionData[textureOffset + 1] = originalData[textureOffset + 1] = y;
        positionData[textureOffset + 2] = originalData[textureOffset + 2] = z;
        positionData[textureOffset + 3] = originalData[textureOffset + 3] = 1;
      }
      originalTexture.needsUpdate = true;

      const velocityVariable = gpuCompute.addVariable('textureVelocity', velocityShader, velocityTexture);
      const positionVariable = gpuCompute.addVariable('texturePosition', positionShader, positionTexture);
      gpuCompute.setVariableDependencies(velocityVariable, [velocityVariable, positionVariable]);
      gpuCompute.setVariableDependencies(positionVariable, [velocityVariable, positionVariable]);

      const sphereVelocity = new THREE.Vector2();
      velocityVariable.material.uniforms.originalPosition = { value: originalTexture };
      velocityVariable.material.uniforms.sphereVelocity = { value: sphereVelocity };
      positionVariable.material.uniforms.originalPosition = { value: originalTexture };
      positionVariable.material.uniforms.sphereVelocity = { value: sphereVelocity };

      const computeError = gpuCompute.init();
      if (computeError) throw new Error(`GPU particle simulation unavailable: ${computeError}`);

      const uniforms = {
        positionTexture: { value: gpuCompute.getCurrentRenderTarget(positionVariable).texture },
        sphereColor: { value: new THREE.Color('#c4b5fd') },
        pointSize: { value: 1.35 },
        pixelRatio: { value: 1 },
        opacity: { value: 0.84 },
      };
      const material = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: renderVertexShader,
        fragmentShader: renderFragmentShader,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const particles = new THREE.Points(geometry, material);
      particles.frustumCulled = false;

      const sphereGroup = new THREE.Group();
      sphereGroup.add(particles);
      scene.add(sphereGroup);

      const getSpherePosition = () => position === 'right'
        ? { x: window.innerWidth * 0.7, y: window.innerHeight * 0.5 }
        : { x: window.innerWidth * 0.5, y: window.innerHeight * 0.5 };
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
        uniforms.pixelRatio.value = currentDpr;
        renderer.setPixelRatio(currentDpr);
        renderer.setSize(window.innerWidth, window.innerHeight, false);
      };
      applyQuality(currentTier);

      const palette = [
        new THREE.Color('#c4b5fd'), new THREE.Color('#a78bfa'),
        new THREE.Color('#8f4cff'), new THREE.Color('#d8c4ff'),
        new THREE.Color('#c4b5fd'),
      ];
      const currentColor = new THREE.Color();
      const mouseDelta = { x: 0, y: 0 };
      const smoothDelta = { x: 0, y: 0 };
      let hasPointerPosition = false;
      let lastPointerX = 0;
      let lastPointerY = 0;
      let lastScrollY = window.scrollY;
      let scrollDelta = 0;
      let activeFrames = prefersReducedMotion ? 0 : 1;

      const onPointerMove = (event: PointerEvent) => {
        if (!hasPointerPosition) {
          lastPointerX = event.clientX;
          lastPointerY = event.clientY;
          hasPointerPosition = true;
          return;
        }
        mouseDelta.x += event.clientX - lastPointerX;
        mouseDelta.y += event.clientY - lastPointerY;
        lastPointerX = event.clientX;
        lastPointerY = event.clientY;
        activeFrames = 360;
      };
      const onScroll = () => {
        const nextScrollY = window.scrollY;
        scrollDelta += nextScrollY - lastScrollY;
        lastScrollY = nextScrollY;
        activeFrames = 360;
      };
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      if (scrollSync) window.addEventListener('scroll', onScroll, { passive: true });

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
        if (!enabled || !performanceWindowStart) {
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
          simulation: 'gpu-original-physics', tier: currentTier,
          particleCount: currentCount, pixelRatio: currentDpr,
          pointSize: uniforms.pointSize.value,
          measuredFps: Number(lastMeasuredFps.toFixed(1)),
          calibrationComplete, assetPointCount: availableCount,
          deformationActive: activeFrames > 0,
        }),
      };
      diagnosticWindow.__FLUCTION_SPHERE_DIAGNOSTICS__ = diagnostics;

      let rafId = 0;
      let lastRenderedAt = 0;
      const render = (now: number) => {
        rafId = 0;
        if (!calibrationComplete && now - startedAt > 6_500) calibrationComplete = true;
        const deformationActive = activeFrames > 0;
        const fullRate = !calibrationComplete || deformationActive;
        const frameInterval = prefersReducedMotion ? 1000 / 15 : fullRate ? 0 : 1000 / 30;
        if (frameInterval > 0 && now - lastRenderedAt < frameInterval - 1) {
          rafId = requestAnimationFrame(render);
          return;
        }

        lastRenderedAt = now;
        // RAF's frame timestamp can precede initialization within that frame.
        const elapsed = Math.max(0, now - startedAt) / 1000;
        smoothDelta.x += (mouseDelta.x - smoothDelta.x) * 0.12;
        smoothDelta.y += (mouseDelta.y - smoothDelta.y) * 0.12;
        mouseDelta.x = 0;
        mouseDelta.y = 0;
        const scrollVelocityY = scrollSync ? scrollDelta * 0.6 : 0;
        scrollDelta = 0;
        sphereVelocity.set(smoothDelta.x, smoothDelta.y + scrollVelocityY);

        gpuCompute.compute();
        uniforms.positionTexture.value = gpuCompute.getCurrentRenderTarget(positionVariable).texture;
        const palettePosition = ((elapsed % 30) / 30) * (palette.length - 1);
        const paletteIndex = Math.min(Math.floor(palettePosition), palette.length - 2);
        const mixValue = palettePosition - paletteIndex;
        const smoothMix = mixValue * mixValue * (3 - 2 * mixValue);
        currentColor.lerpColors(palette[paletteIndex], palette[paletteIndex + 1], smoothMix);
        uniforms.sphereColor.value.copy(currentColor);
        sphereGroup.rotation.x = elapsed * 0.5;
        sphereGroup.rotation.y = elapsed * 0.3;
        particles.rotation.y += 0.0005;
        renderer.render(scene, camera);
        samplePerformance(now, !prefersReducedMotion && (!calibrationComplete || deformationActive));
        if (activeFrames > 0) activeFrames -= 1;
        rafId = requestAnimationFrame(render);
      };
      rafId = requestAnimationFrame(render);

      const onVisibilityChange = () => {
        if (document.hidden) {
          cancelAnimationFrame(rafId);
          rafId = 0;
          return;
        }
        resetPerformanceWindow(performance.now());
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
        gpuCompute.dispose();
        originalTexture.dispose();
        renderer.dispose();
      };
      if (cancelled) cleanup();
    };

    void initialize().catch((error) => console.error('[FluctionSphere] initialization failed', error));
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
      style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', zIndex: 0, contain: 'strict' }}
      aria-hidden="true"
    />
  );
}
