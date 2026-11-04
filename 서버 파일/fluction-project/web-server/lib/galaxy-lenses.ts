import * as THREE from 'three';

const LENS_COMPRESSION = .60;

const vertexShader = /* glsl */ `
  precision highp float;
  attribute vec3 position;
  attribute vec2 uv;
  varying vec2 vUv;
  void main() { vUv=uv; gl_Position=vec4(position.xy,0.,1.); }
`;
const fragmentShader = /* glsl */ `
  precision highp float;
  uniform sampler2D uBackdrop;
  uniform vec2 uSize;
  uniform float uRadius, uStrength;
  varying vec2 vUv;
  void main() {
    vec2 p=(vUv-.5)*uSize;
    vec2 q=abs(p)-(uSize*.5-vec2(uRadius));
    float edge=length(max(q,0.))+min(max(q.x,q.y),0.)-uRadius;
    if(edge>0.) discard;
    // The rounded dome joins the unfiltered background exactly at its rim.
    // Center sampling at .40 scale makes the glass read as a strong 2.5x lens.
    float depth=clamp(-edge/max(1.,min(uSize.x,uSize.y)*.5),0.,1.);
    float compression=uStrength*smoothstep(0.,1.,depth);
    vec2 source=.5+(vUv-.5)*(1.-compression);
    gl_FragColor=texture2D(uBackdrop,source);
  }
`;

interface Lens {
  element: HTMLElement;
  texture: THREE.FramebufferTexture | null;
  x: number; y: number; width: number; height: number;
  size: THREE.Vector2; radius: number; visible: boolean;
}

/** Refract only the tiny button regions, using this frame's real galaxy pixels.
 * Shares the existing context and animation loop; never clones the galaxy/DOM. */
export function mountGalaxyLenses(renderer: THREE.WebGLRenderer, host: HTMLElement, invalidate: () => void) {
  const actions = document.querySelector('.home-hero-actions');
  if (!actions) return { render() {}, dispose() {} };
  const copy = actions.closest('.home-hero-copy');
  const scene = new THREE.Scene(), camera = new THREE.Camera();
  const geometry = new THREE.PlaneGeometry(2, 2);
  const uniforms = { uBackdrop: { value: null as THREE.Texture | null }, uSize: { value: new THREE.Vector2() }, uRadius: { value: 12 }, uStrength: { value: LENS_COMPRESSION } };
  const material = new THREE.RawShaderMaterial({ vertexShader, fragmentShader, uniforms,
    depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  const quad = new THREE.Mesh(geometry, material); quad.frustumCulled = false; scene.add(quad);
  const lenses: Lens[] = [];
  const buffer = new THREE.Vector2(), origin = new THREE.Vector2();
  const viewport = new THREE.Vector4(), scissor = new THREE.Vector4();
  let dirty = true, movingUntil = 0, disposed = false, failed = false;

  const refresh = () => { dirty = true; invalidate(); };
  const moving = () => { movingUntil = performance.now() + 240; refresh(); };
  const resize = new ResizeObserver(refresh);
  function sync() {
    const elements = Array.from(actions!.querySelectorAll<HTMLElement>('[data-galaxy-lens]')).slice(0, 3);
    for (let i = lenses.length - 1; i >= 0; i--) {
      const lens = lenses[i];
      if (elements.includes(lens.element)) continue;
      resize.unobserve(lens.element); lens.texture?.dispose();
      delete lens.element.dataset.galaxyLensReady; lenses.splice(i, 1);
    }
    for (const element of elements) {
      if (lenses.some(lens => lens.element === element)) continue;
      lenses.push({ element, texture: null, x: 0, y: 0, width: 0, height: 0, size: new THREE.Vector2(), radius: 12, visible: false });
      resize.observe(element);
    }
    // Follow the existing hero's entrance transform while its links fade in.
    movingUntil = performance.now() + 1200;
    refresh();
  }
  const mutation = new MutationObserver(sync);
  mutation.observe(actions, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-galaxy-lens'] });
  resize.observe(actions);
  actions.addEventListener('pointerover', moving, { passive: true });
  actions.addEventListener('pointerout', moving, { passive: true });
  window.addEventListener('resize', refresh, { passive: true });
  window.addEventListener('scroll', refresh, { passive: true });
  // Reduced-motion rendering sleeps between updates, including CSS animations.
  copy?.addEventListener('animationend', refresh);
  copy?.addEventListener('animationcancel', refresh);
  // Defer the first invalidation until the enclosing renderer has initialized.
  queueMicrotask(() => { if (!disposed) sync(); });

  function measure() {
    dirty = false;
    const bounds = host.getBoundingClientRect();
    uniforms.uStrength.value = LENS_COMPRESSION * (copy ? parseFloat(getComputedStyle(copy).opacity) : 1);
    renderer.getDrawingBufferSize(buffer);
    const sx = buffer.x / Math.max(1, bounds.width), sy = buffer.y / Math.max(1, bounds.height);
    for (const lens of lenses) {
      const rect = lens.element.getBoundingClientRect();
      lens.visible = rect.width > 0 && rect.height > 0 && rect.left >= bounds.left && rect.right <= bounds.right && rect.top >= bounds.top && rect.bottom <= bounds.bottom;
      if (!lens.visible) continue;
      const x = Math.floor((rect.left - bounds.left) * sx), right = Math.ceil((rect.right - bounds.left) * sx);
      const y = buffer.y - Math.ceil((rect.bottom - bounds.top) * sy), top = buffer.y - Math.floor((rect.top - bounds.top) * sy);
      const width = right - x, height = top - y;
      if (!lens.texture || width !== lens.width || height !== lens.height) {
        lens.texture?.dispose();
        lens.texture = new THREE.FramebufferTexture(width, height);
        lens.texture.minFilter = lens.texture.magFilter = THREE.LinearFilter;
      }
      lens.x = x; lens.y = y; lens.width = width; lens.height = height;
      lens.size.set(width / sx, height / sy);
      lens.radius = Math.min(parseFloat(getComputedStyle(lens.element).borderTopLeftRadius) || 12, rect.width / 2, rect.height / 2);
    }
  }

  return {
    render() {
      if (disposed || failed || !lenses.length) return;
      if (dirty || performance.now() < movingUntil) measure();
      const visible = lenses.filter(lens => lens.visible && lens.texture);
      if (!visible.length) return;
      const autoClear = renderer.autoClear, scissorTest = renderer.getScissorTest(), dpr = renderer.getPixelRatio();
      renderer.getViewport(viewport); renderer.getScissor(scissor);
      try {
        // Capture all inputs before drawing either lens, so neighboring buttons
        // can never sample the other lens's already-refracted output.
        for (const lens of visible) renderer.copyFramebufferToTexture(lens.texture!, origin.set(lens.x, lens.y));
        renderer.autoClear = false; renderer.setScissorTest(true);
        for (const lens of visible) {
          uniforms.uBackdrop.value = lens.texture; uniforms.uSize.value.copy(lens.size); uniforms.uRadius.value = lens.radius;
          renderer.setViewport(lens.x / dpr, lens.y / dpr, lens.width / dpr, lens.height / dpr);
          renderer.setScissor(lens.x / dpr, lens.y / dpr, lens.width / dpr, lens.height / dpr);
          renderer.render(scene, camera);
          lens.element.dataset.galaxyLensReady = 'true';
        }
      } catch {
        // Plain clear glass remains usable if a driver rejects a framebuffer copy.
        failed = true;
        for (const lens of lenses) delete lens.element.dataset.galaxyLensReady;
      } finally {
        renderer.autoClear = autoClear; renderer.setViewport(viewport); renderer.setScissor(scissor); renderer.setScissorTest(scissorTest);
      }
    },
    dispose() {
      disposed = true; mutation.disconnect(); resize.disconnect();
      actions.removeEventListener('pointerover', moving); actions.removeEventListener('pointerout', moving);
      window.removeEventListener('resize', refresh); window.removeEventListener('scroll', refresh);
      copy?.removeEventListener('animationend', refresh); copy?.removeEventListener('animationcancel', refresh);
      for (const lens of lenses) { lens.texture?.dispose(); delete lens.element.dataset.galaxyLensReady; }
      lenses.length = 0; geometry.dispose(); material.dispose();
    },
  };
}
