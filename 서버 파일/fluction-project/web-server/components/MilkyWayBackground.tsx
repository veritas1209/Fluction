'use client';

import * as THREE from 'three';
import { GPUComputationRenderer } from 'three/addons/misc/GPUComputationRenderer.js';
import { useEffect, useRef } from 'react';
import { mountGalaxyLenses } from '@/lib/galaxy-lenses';

// Geometry, palette and point styling follow the supplied Milky Way prototype.
// Its per-star CPU integration is replaced with analytic vertex-shader motion.
const CONFIG = {
  speed: .35, width: 3, depth: .22, warp: .71, winding: .76, arms: 6,
  twist: 1.19, starSize: 3, brightness: 1.11, glow: .31, zoom: .87,
  tilt: -.44, hover: 1.82, brush: .89, returnSpeed: .37, drag: 5.76,
  scrollEase: 14, acceleration: .95, twinkle: .1, coreSize: .27, coreLight: 1.5,
};
const MAX_POINTS = 68_000;
const FLOW_SIZE = Math.ceil(Math.sqrt(MAX_POINTS));
const TAU = Math.PI * 2;

type Tier = 'low' | 'base' | 'high';
type Diagnostics = {
  renderer: 'initializing' | 'webgl' | 'static';
  particles: number; tier: Tier; dpr: number; frames: number;
  fps: number; cpuParticleUpdates: number; suspended: boolean;
  reducedMotion: boolean; activeAnimationLoops: number;
  flowSimulation: string; flowSteps: number; pointerEvents: number;
  spread: number; targetSpread: number;
};
type GalaxyWindow = Window & { __FLUCTION_GALAXY_DIAGNOSTICS__?: Diagnostics };

const positionShader = /* glsl */ `
  float ease01(float x) { x=clamp(x,0.,1.); return x*x*(3.-2.*x); }
  vec4 streamPosition(vec4 stream, float arm, float seed) {
    float phase=fract(stream.x+uFlowTime*stream.y);
    float r=.025+6.475*(1.-phase)*(1.+.95*phase);
    float phi=arm-r*.76;
    float cs=cos(phi), sn=sin(phi);
    float tx=cs+.76*r*sn, ty=sn-.76*r*cs;
    float xyLength=max(.000001,length(vec2(tx,ty)));
    float envelope=r/(r+.5);
    float zWave=.75*sin(1.55*r+arm*.65)+.30*sin(.58*r+arm*1.4);
    float lift=.71*envelope*zWave;
    float tz=.71*(.5/((r+.5)*(r+.5))*zWave+envelope*(1.1625*cos(1.55*r+arm*.65)+.174*cos(.58*r+arm*1.4)));
    float tangentLength=max(.000001,length(vec3(tx,ty,tz)));
    vec3 normal=vec3(-ty/xyLength,tx/xyLength,0.);
    vec3 binormal=vec3(-tz*tx/(tangentLength*xyLength),-tz*ty/(tangentLength*xyLength),xyLength/tangentLength);
    float twist=1.19*r+seed*6.28318530718;
    float ct=cos(twist), st=sin(twist);
    float side=(stream.z*ct-stream.w*st)*(.228+.045*r)*3.;
    float height=(stream.z*st+stream.w*ct)*(.4125+.07875*r)*.22;
    vec3 p=vec3(cs*r,sn*r,lift)+normal*side+binormal*height;
    p=vec3(p.x,p.y*.47+p.z*.8,p.y*.8-p.z*.47);
    p*=r/max(.000001,length(p));
    float life=(.28+.72*ease01(phase/.28))*ease01((phase-.025)/.07)*(1.-ease01((phase-.997)/.0025));
    return vec4(p,life);
  }
`;

// The supplied HTML's flowStar() equations, evaluated without any approximation:
// displaced-position curl brush, per-star velocity, spring/damping and speed cap.
const flowShader = /* glsl */ `
  uniform sampler2D uStream, uMeta, uScatter;
  uniform mat4 uModelView;
  uniform float uFlowTime, uSpread, uProjectionY, uDt, uRadius, uActive;
  uniform vec2 uBrush, uStroke;
  ${positionShader}
  void main() {
    vec2 uv=gl_FragCoord.xy/resolution.xy;
    vec4 state=texture2D(textureFlow,uv);
    vec4 stream=texture2D(uStream,uv), meta=texture2D(uMeta,uv);
    vec3 p=streamPosition(stream,meta.x,meta.y).xyz;
    p=mix(p,texture2D(uScatter,uv).xyz,ease01(uSpread));
    vec4 mv=uModelView*vec4(p,1.);
    float worldPerScreen=max(.5,-mv.z/uProjectionY);
    vec2 offset=state.xy, velocity=state.zw;
    if(uActive>.5 && abs(uStroke.x)+abs(uStroke.y)>.000003) {
      vec2 d=(mv.xy+offset)/worldPerScreen-uBrush;
      float r2=uRadius*uRadius, q=dot(d,d)/r2;
      if(q<6.) {
        float psi=uStroke.x*d.y-uStroke.y*d.x;
        vec2 curl=vec2(uStroke.x-3.*d.y*psi/r2,uStroke.y+3.*d.x*psi/r2)*exp(-q*1.5);
        velocity+=curl*(.85+meta.y*.30)*worldPerScreen*1.82;
      }
    }
    float stiffness=(10.+meta.y*5.)*.37*.37;
    float damping=(5.5+meta.y*1.2)*.37;
    velocity+=(-stiffness*offset-damping*velocity)*uDt;
    float speed=length(velocity);
    if(speed>2.2) velocity*=2.2/speed;
    offset+=velocity*uDt;
    if(abs(offset.x)+abs(offset.y)+abs(velocity.x)+abs(velocity.y)<.00001) {offset=vec2(0.);velocity=vec2(0.);}
    gl_FragColor=vec4(offset,velocity);
  }
`;

const vertexShader = /* glsl */ `
  attribute vec4 aStream;
  attribute float aArm;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aSeed;
  attribute vec3 aScatter;
  attribute vec2 aReference;
  uniform float uTime, uFlowTime, uSpread, uDpr;
  uniform sampler2D uFlow;
  varying float vCore, vAlpha, vHero;
  varying vec3 vColor;
  ${positionShader}
  void main() {
    vec4 rest=streamPosition(aStream,aArm,aSeed);
    vec3 p=rest.xyz;
    float life=rest.w;
    float e=ease01(uSpread);
    vec3 displayed=mix(p,aScatter,e);
    vec4 mv=modelViewMatrix*vec4(displayed,1.);
    mv.xy+=texture2D(uFlow,aReference).xy;
    gl_Position=projectionMatrix*mv;
    float radius=length(p);
    vCore=exp(-radius*radius/(.27*.27*8.))*(1.-e)*1.5;
    float crowd=1.-smoothstep(.05,1.4,radius);
    vHero=smoothstep(.92,1.,aSeed);
    gl_PointSize=clamp(aSize*3.*uDpr*(22./max(2.,-mv.z))*(1.+e*.55)*(1.+vHero*5.5)*mix(.55+.45*life,1.,e),.6,42.);
    gl_PointSize*=mix(1.,.5,crowd*(1.-e));
    vColor=mix(aColor,vec3(1.),min(.95,.28+vCore*.4));
    vAlpha=mix(1.,.5,crowd*(1.-e))*(1.+vCore)*1.11*(.9+.1*sin(aSeed*60.+uTime*.65))*(1.-e*.14)*(.08+.40*smoothstep(.45,.90,aSeed)+vHero*.95)*mix(life,1.,e);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;
  varying float vCore, vAlpha, vHero;
  varying vec3 vColor;
  void main() {
    float d=length(gl_PointCoord-.5);
    if(d>.5) discard;
    float light=exp(-d*d*(75.+vHero*90.))+(.31+vCore*.35)*exp(-d*d*19.)*(.14+vHero*.26);
    float alpha=light*vAlpha;
    if(alpha<.0015) discard;
    gl_FragColor=vec4(vColor,alpha);
  }
`;

function hash(index: number, salt: number): number {
  let h = Math.imul((index + 1) ^ salt, 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function normalHash(index: number, salt: number): number {
  return Math.max(-2.5, Math.min(2.5,
    Math.sqrt(-2 * Math.log(Math.max(.000001, hash(index, salt)))) * Math.cos(TAU * hash(index, salt + 97))));
}

function makeGeometry(): THREE.BufferGeometry {
  const scatter = new Float32Array(MAX_POINTS * 3);
  const streams = new Float32Array(MAX_POINTS * 4);
  const colors = new Float32Array(MAX_POINTS * 3);
  const sizes = new Float32Array(MAX_POINTS);
  const seeds = new Float32Array(MAX_POINTS);
  const arms = new Float32Array(MAX_POINTS);
  const references = new Float32Array(MAX_POINTS * 2);
  let seed = 82717;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const normal = () => Math.sqrt(-2 * Math.log(Math.max(.000001, random()))) * Math.cos(TAU * random());
  for (let i = 0; i < MAX_POINTS; i++) {
    const k = i * 3;
    // Preserve the prototype's seeded palette and scatter sequence, including
    // random draws formerly used for the now shader-generated rest geometry.
    const core = random() < .2;
    random();
    if (core) random(); else normal();
    normal(); normal();
    const angle = random() * TAU, y = random() * 2 - 1;
    const r = 9 + Math.sqrt(random()) * 19, across = Math.sqrt(1 - y * y);
    scatter[k] = Math.cos(angle) * across * r;
    scatter[k + 1] = y * r * .72;
    scatter[k + 2] = Math.sin(angle) * across * r * .35;
    const warm = core || random() < .24;
    let color = warm ? [1, .53 + .3 * random(), .29 + .38 * random()] : [.3 + .4 * random(), .56 + .33 * random(), 1];
    if (random() < .10) color = [.86, .94, 1];
    colors.set(color, k);
    sizes[i] = i % 117 === 0 ? 4.5 : .65 + Math.pow(random(), 3) * 2.3;
    seeds[i] = random();
    arms[i] = (i % CONFIG.arms) / CONFIG.arms * TAU;
    streams.set([hash(i, 1291), .0333 + hash(i, 1667) * .0045, normalHash(i, 419), normalHash(i, 853)], i * 4);
    references.set([((i % FLOW_SIZE) + .5) / FLOW_SIZE, (Math.floor(i / FLOW_SIZE) + .5) / FLOW_SIZE], i * 2);
  }
  const geometry = new THREE.BufferGeometry();
  const scatterAttribute = new THREE.BufferAttribute(scatter, 3);
  geometry.setAttribute('position', scatterAttribute);
  geometry.setAttribute('aScatter', scatterAttribute);
  geometry.setAttribute('aStream', new THREE.BufferAttribute(streams, 4));
  geometry.setAttribute('aArm', new THREE.BufferAttribute(arms, 1));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geometry.setAttribute('aReference', new THREE.BufferAttribute(references, 2));
  return geometry;
}

function makeFlowTextures(geometry: THREE.BufferGeometry) {
  const stream = new Float32Array(FLOW_SIZE * FLOW_SIZE * 4);
  const meta = new Float32Array(stream.length), scatter = new Float32Array(stream.length);
  stream.set(geometry.getAttribute('aStream').array);
  for (let i = 0; i < MAX_POINTS; i++) {
    meta[i * 4] = geometry.getAttribute('aArm').getX(i);
    meta[i * 4 + 1] = geometry.getAttribute('aSeed').getX(i);
    const attribute = geometry.getAttribute('aScatter');
    scatter.set([attribute.getX(i), attribute.getY(i), attribute.getZ(i), 0], i * 4);
  }
  return [stream, meta, scatter].map(data => {
    const texture = new THREE.DataTexture(data, FLOW_SIZE, FLOW_SIZE, THREE.RGBAFormat, THREE.FloatType);
    texture.needsUpdate = true;
    return texture;
  });
}

export default function MilkyWayBackground({ paused = false }: { paused?: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(paused);
  const reconcileRef = useRef<(() => void) | null>(null);

  useEffect(() => { pausedRef.current = paused; reconcileRef.current?.(); }, [paused]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const narrow = window.matchMedia('(max-width: 699px)').matches;
    const qualities: Record<Tier, { count: number; dpr: number }> = narrow
      ? { low: { count: 12_000, dpr: 1 }, base: { count: 24_000, dpr: 1.15 }, high: { count: 36_000, dpr: 1.35 } }
      : { low: { count: 20_000, dpr: 1 }, base: { count: 48_000, dpr: 1.25 }, high: { count: MAX_POINTS, dpr: 1.5 } };
    const diagnostics: Diagnostics = {
      renderer: 'initializing', particles: qualities.base.count, tier: 'base', dpr: 1,
      frames: 0, fps: 0, cpuParticleUpdates: 0, suspended: false,
      reducedMotion: motionQuery.matches, activeAnimationLoops: 0,
      flowSimulation: 'original-spring-curl-gpu', flowSteps: 0, pointerEvents: 0,
      spread: 0, targetSpread: 0,
    };
    const diagnosticWindow = window as GalaxyWindow;
    diagnosticWindow.__FLUCTION_GALAXY_DIAGNOSTICS__ = diagnostics;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'default' });
    } catch {
      diagnostics.renderer = 'static';
      host.dataset.renderer = 'static';
      return () => { if (diagnosticWindow.__FLUCTION_GALAXY_DIAGNOSTICS__ === diagnostics) delete diagnosticWindow.__FLUCTION_GALAXY_DIAGNOSTICS__; };
    }

    renderer.setClearColor(0x02050a, 0);
    renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none';
    host.appendChild(renderer.domElement);
    host.dataset.renderer = 'webgl';
    diagnostics.renderer = 'webgl';
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, .1, 100);
    const group = new THREE.Group();
    const rig = new THREE.Group();
    rig.add(group); scene.add(rig);
    const geometry = makeGeometry();
    const gpu = new GPUComputationRenderer(FLOW_SIZE, FLOW_SIZE, renderer);
    const initialFlow = gpu.createTexture();
    const flow = gpu.addVariable('textureFlow', flowShader, initialFlow);
    gpu.setVariableDependencies(flow, [flow]);
    const flowTextures = makeFlowTextures(geometry);
    const flowUniforms = {
      uStream: { value: flowTextures[0] }, uMeta: { value: flowTextures[1] }, uScatter: { value: flowTextures[2] },
      uModelView: { value: new THREE.Matrix4() }, uFlowTime: { value: 0 }, uSpread: { value: 0 },
      uProjectionY: { value: 1 }, uDt: { value: 0 }, uRadius: { value: .2 }, uActive: { value: 0 },
      uBrush: { value: new THREE.Vector2(20, 20) }, uStroke: { value: new THREE.Vector2() },
    };
    Object.assign(flow.material.uniforms, flowUniforms);
    const flowError = gpu.init();
    if (flowError) diagnostics.flowSimulation = 'unavailable';
    const uniforms = {
      uTime: { value: 0 }, uFlowTime: { value: 0 }, uSpread: { value: 0 }, uDpr: { value: 1 },
      uFlow: { value: flowError ? initialFlow : gpu.getCurrentRenderTarget(flow).texture },
    };
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms,
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    group.add(points);
    const lenses = mountGalaxyLenses(renderer, host, () => reconcile());
    let raf = 0, disposed = false, contextLost = false, last = performance.now(), lastRender = 0;
    let time = 0, flowTime = 0, spread = 0, targetSpread = 0;
    let tier: Tier = 'base', lastQualityChange = 0, sampleTime = last, sampleCount = 0;
    const startedAt = last;
    let width = window.innerWidth, height = window.innerHeight, top = 0, flowUntil = -1;
    const pointer = { x: 20, y: 20, targetX: 20, targetY: 20, ready: false, active: false, lastEvent: -100,
      dragX: 0, dragY: 0, pitch: 0, yaw: 0, vPitch: 0, vYaw: 0, targetPitch: 0, targetYaw: 0, dragging: false };

    const resize = () => {
      top = document.querySelector('.site-navbar')?.getBoundingClientRect().bottom ?? 72;
      width = window.innerWidth; height = Math.max(1, window.innerHeight - top);
      host.style.top = `${top}px`;
      camera.aspect = width / height;
      // Fit the complete 6.5-unit stream below the fixed navbar, including depth.
      camera.position.z = width < 700 ? 20 : 18.8;
      camera.updateProjectionMatrix();
      const quality = qualities[tier];
      const dpr = Math.min(window.devicePixelRatio || 1, quality.dpr);
      renderer.setPixelRatio(dpr); renderer.setSize(width, height, false);
      uniforms.uDpr.value = dpr;
      geometry.setDrawRange(0, quality.count);
      diagnostics.particles = quality.count; diagnostics.tier = tier; diagnostics.dpr = dpr;
      flowUniforms.uRadius.value = Math.max(.14, Math.min(.30, 210 / height)) * CONFIG.brush;
    };
    const onScroll = () => {
      const start = 48;
      const distance = Math.max(216, Math.min(360, window.innerHeight * .36));
      targetSpread = Math.min(1, Math.max(0, (window.scrollY - start) / distance));
      diagnostics.targetSpread = targetSpread;
      reconcile();
    };
    const isInteractive = (target: EventTarget | null) => target instanceof Element && !!target.closest('button,a,input,textarea,select,[contenteditable],[role="dialog"]');
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || motionQuery.matches || pausedRef.current || isInteractive(event.target)) return;
      const x = (event.clientX * 2 - width) / height;
      const y = 1 - (event.clientY - top) * 2 / height;
      if (!pointer.ready) { pointer.x = x; pointer.y = y; pointer.ready = true; }
      pointer.targetX = x; pointer.targetY = y; pointer.active = true; pointer.lastEvent = time;
      diagnostics.pointerEvents++;
      if (pointer.dragging) {
        const scale = CONFIG.drag / Math.min(window.innerWidth, window.innerHeight);
        pointer.targetYaw = THREE.MathUtils.clamp(pointer.targetYaw + THREE.MathUtils.clamp(event.clientX - pointer.dragX, -42, 42) * scale, -2.6, 2.6);
        pointer.targetPitch = THREE.MathUtils.clamp(pointer.targetPitch + THREE.MathUtils.clamp(event.clientY - pointer.dragY, -42, 42) * scale, -1.4, 1.4);
        pointer.dragX = event.clientX; pointer.dragY = event.clientY;
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || event.button !== 0 || motionQuery.matches || pausedRef.current || isInteractive(event.target)) return;
      pointer.dragging = true; pointer.dragX = event.clientX; pointer.dragY = event.clientY;
    };
    const release = () => { pointer.dragging = false; pointer.targetYaw = pointer.targetPitch = 0; };
    const leave = () => { release(); pointer.ready = false; pointer.active = false; };

    const tick = (now: number) => {
      raf = 0;
      if (disposed || contextLost || document.hidden || pausedRef.current) { diagnostics.activeAnimationLoops = 0; return; }
      const dt = Math.min(.05, (now - last) / 1000);
      last = now;
      const reduced = motionQuery.matches;
      diagnostics.reducedMotion = reduced;
      const measuring = now - startedAt < 6500 || pointer.dragging || time - pointer.lastEvent < .65 || time < flowUntil;
      const fullRate = measuring && !reduced;
      if (!reduced && !fullRate && now - lastRender < 1000 / 30 - 1) { raf = requestAnimationFrame(tick); return; }
      const renderDt = Math.min(.05, (now - lastRender) / 1000 || dt);
      lastRender = now;
      if (!reduced) { time += renderDt; flowTime += renderDt * CONFIG.speed; }
      spread = reduced ? targetSpread : spread + (targetSpread - spread) * (1 - Math.exp(-renderDt * CONFIG.scrollEase));
      diagnostics.spread = spread;
      const stiffness = pointer.dragging ? 65 : 16, damping = pointer.dragging ? 16 : 8.2;
      pointer.vPitch += ((pointer.targetPitch - pointer.pitch) * stiffness - pointer.vPitch * damping) * renderDt;
      pointer.vYaw += ((pointer.targetYaw - pointer.yaw) * stiffness - pointer.vYaw * damping) * renderDt;
      pointer.pitch += pointer.vPitch * renderDt; pointer.yaw += pointer.vYaw * renderDt;
      rig.rotation.set(pointer.pitch, pointer.yaw, 0, 'YXZ');
      group.rotation.set(CONFIG.tilt + spread * .3, Math.sin(time * .08) * .09 * spread + spread * .35, -.15 + time * .008 * spread + spread * .2);
      group.scale.setScalar((1 + spread * .18) * CONFIG.zoom);
      if (pointer.ready && !reduced) {
        const previousX = pointer.x, previousY = pointer.y;
        if (pointer.active) {
          const lag = 1 - Math.exp(-renderDt * 15);
          pointer.x += (pointer.targetX - pointer.x) * lag;
          pointer.y += (pointer.targetY - pointer.y) * lag;
        }
        let dx = pointer.x - previousX, dy = pointer.y - previousY;
        const length = Math.hypot(dx, dy);
        if (length > .000003) {
          if (length > .060) { dx *= .060 / length; dy *= .060 / length; }
          flowUntil = time + 24;
        }
        flowUniforms.uBrush.value.set(pointer.x, pointer.y);
        flowUniforms.uStroke.value.set(dx, dy);
      } else flowUniforms.uStroke.value.set(0, 0);
      if (!flowError && !reduced && time < flowUntil) {
        scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
        flowUniforms.uModelView.value.multiplyMatrices(camera.matrixWorldInverse, group.matrixWorld);
        flowUniforms.uProjectionY.value = camera.projectionMatrix.elements[5];
        flowUniforms.uFlowTime.value = flowTime; flowUniforms.uSpread.value = spread;
        flowUniforms.uDt.value = renderDt; flowUniforms.uActive.value = pointer.active ? 1 : 0;
        gpu.compute(); diagnostics.flowSteps++;
        uniforms.uFlow.value = gpu.getCurrentRenderTarget(flow).texture;
      }
      uniforms.uTime.value = time; uniforms.uFlowTime.value = flowTime; uniforms.uSpread.value = spread;
      renderer.render(scene, camera);
      lenses.render();
      diagnostics.frames++;
      if (measuring && !reduced) {
        sampleCount++;
        const windowMs = now - sampleTime;
        if (windowMs > 2200) {
          const fps = sampleCount * 1000 / windowMs;
          diagnostics.fps = Math.round(fps);
          if (now - lastQualityChange > 6000) {
            const next: Tier = fps < 31 ? (tier === 'high' ? 'base' : 'low') : fps > 52 && now - startedAt < 6500 ? 'high' : tier;
            if (next !== tier) { tier = next; resize(); lastQualityChange = now; }
          }
          sampleTime = now; sampleCount = 0;
        }
      } else { sampleTime = now; sampleCount = 0; }
      if (!reduced) { raf = requestAnimationFrame(tick); diagnostics.activeAnimationLoops = 1; }
      else diagnostics.activeAnimationLoops = 0;
    };

    function reconcile() {
      const suspended = document.hidden || pausedRef.current || contextLost;
      diagnostics.suspended = suspended;
      if (suspended) { if (raf) cancelAnimationFrame(raf); raf = 0; diagnostics.activeAnimationLoops = 0; return; }
      if (!raf) { last = lastRender = performance.now(); sampleTime = last; sampleCount = 0; raf = requestAnimationFrame(tick); diagnostics.activeAnimationLoops = 1; }
    }
    const onResize = () => { resize(); onScroll(); reconcile(); };
    const onContextLost = (event: Event) => {
      event.preventDefault(); contextLost = true; diagnostics.renderer = 'static';
      host.dataset.renderer = 'static'; renderer.domElement.style.display = 'none'; reconcile();
    };
    reconcileRef.current = reconcile;
    resize(); onScroll(); reconcile();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', leave);
    window.addEventListener('blur', leave);
    document.documentElement.addEventListener('pointerleave', leave);
    document.addEventListener('visibilitychange', reconcile);
    motionQuery.addEventListener('change', reconcile);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    return () => {
      disposed = true; if (raf) cancelAnimationFrame(raf); diagnostics.activeAnimationLoops = 0;
      reconcileRef.current = null;
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', leave);
      window.removeEventListener('blur', leave);
      document.documentElement.removeEventListener('pointerleave', leave);
      document.removeEventListener('visibilitychange', reconcile);
      motionQuery.removeEventListener('change', reconcile);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      geometry.dispose(); material.dispose(); gpu.dispose();
      lenses.dispose();
      flowTextures.forEach(texture => texture.dispose()); initialFlow.dispose();
      renderer.dispose(); renderer.forceContextLoss();
      renderer.domElement.remove();
      if (diagnosticWindow.__FLUCTION_GALAXY_DIAGNOSTICS__ === diagnostics) delete diagnosticWindow.__FLUCTION_GALAXY_DIAGNOSTICS__;
    };
  }, []);

  return (
    <div ref={hostRef} data-background="milky-way" aria-hidden="true"
      style={{ position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none', contain: 'strict', overflow: 'hidden' }}>
      <div className="galaxy-static-fallback" />
      <style jsx>{`
        .galaxy-static-fallback {
          position: absolute; inset: 0;
          background:
            radial-gradient(ellipse 5% 3% at 50% 49%, rgba(255,221,183,.7), transparent),
            radial-gradient(ellipse 28% 10% at 43% 48%, rgba(132,181,255,.20), transparent 72%),
            radial-gradient(ellipse 25% 11% at 60% 54%, rgba(121,164,244,.17), transparent 72%);
          transform: rotate(-14deg) scale(1.15);
        }
        div[data-renderer='webgl'] > .galaxy-static-fallback { display: none; }
      `}</style>
    </div>
  );
}
