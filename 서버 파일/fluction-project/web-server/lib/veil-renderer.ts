import { VEIL_VERTEX, VEIL_FIELD, VEIL_COMPOSITE } from './veil-shaders';

interface Program { program: WebGLProgram; uniforms: Record<string, WebGLUniformLocation | null> }
const MAX_SCREEN_PIXELS = 1_000_000;
const MAX_FIELD_PIXELS = 900_000;
const MAX_FPS = 30;
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const linear = (hex: string) => [1, 3, 5].map(start => Math.pow(parseInt(hex.slice(start, start + 2), 16) / 255, 2.2));
const primary = linear('#6b12ff');
const secondary = linear('#8fdced');

/** Approved S-fold variant: same two-pass surface, palette and pointer optics. */
export function mountGenerationVeil(host: HTMLElement, canvas: HTMLCanvasElement): () => void {
  host.dataset.renderStatus = 'fallback';
  let context: WebGL2RenderingContext | null;
  try {
    context = canvas.getContext('webgl2', {
      alpha: true, premultipliedAlpha: true, antialias: false,
      depth: false, stencil: false, powerPreference: 'low-power',
    });
  } catch { return () => {}; }
  if (!context) return () => {};
  const gl = context;
  const programs: WebGLProgram[] = [], shaders: WebGLShader[] = [];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let vao: WebGLVertexArrayObject | null = null, buffer: WebGLBuffer | null = null;
  let framebuffer: WebGLFramebuffer | null = null, texture: WebGLTexture | null = null;
  let resizeObserver: ResizeObserver | null = null, visibilityObserver: IntersectionObserver | null = null;
  let frame = 0, previous = 0, previousBucket = 0, fieldPaint = 0, lastPointer = -Infinity;
  let disposed = false, visible = false, cssWidth = 1, cssHeight = 1, fieldWidth = 1, fieldHeight = 1;
  const target = { x: 0, y: 0, inside: false };
  const state = { x: 0, y: 0, touch: 0, dragX: 0, dragY: 0, lightX: .5, lightY: .15, clock: 0, intro: reduced.matches ? 1 : 0 };
  const removers: Array<() => void> = [];

  function stop() { cancelAnimationFrame(frame); frame = previous = previousBucket = 0; }
  function dispose() {
    if (disposed) return;
    disposed = true; stop(); resizeObserver?.disconnect(); visibilityObserver?.disconnect();
    for (const remove of removers) remove();
    if (texture) gl.deleteTexture(texture);
    if (framebuffer) gl.deleteFramebuffer(framebuffer);
    if (buffer) gl.deleteBuffer(buffer);
    if (vao) gl.deleteVertexArray(vao);
    for (const program of programs) gl.deleteProgram(program);
    for (const shader of shaders) gl.deleteShader(shader);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  function fail() { host.dataset.renderStatus = 'fallback'; host.dataset.motion = 'still'; dispose(); }
  function compile(type: number, source: string) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Shader allocation failed');
    shaders.push(shader); gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('Shader compilation failed');
    return shader;
  }
  function link(source: string): Program {
    const vertex = compile(gl.VERTEX_SHADER, VEIL_VERTEX), fragment = compile(gl.FRAGMENT_SHADER, source);
    const program = gl.createProgram();
    if (!program) throw new Error('Program allocation failed');
    programs.push(program); gl.attachShader(program, vertex); gl.attachShader(program, fragment);
    gl.bindAttribLocation(program, 0, 'aPosition'); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Program link failed');
    const uniforms: Program['uniforms'] = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const info = gl.getActiveUniform(program, i);
      if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name);
    }
    return { program, uniforms };
  }

  try {
    const field = link(VEIL_FIELD), composite = link(VEIL_COMPOSITE);
    const floatField = !!gl.getExtension('EXT_color_buffer_float');
    vao = gl.createVertexArray(); buffer = gl.createBuffer(); framebuffer = gl.createFramebuffer();
    if (!vao || !buffer || !framebuffer) throw new Error('Renderer allocation failed');
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const offsets = [1, 2, 3].map(index => {
      const value = Math.sin(10 * 12.9898 + index * 78.233) * 43758.5453;
      return value - Math.floor(value) - .5;
    });

    function schedule() {
      if (!disposed && !frame && visible && !document.hidden) frame = requestAnimationFrame(tick);
    }
    function sizeTarget() {
      if (texture) gl.deleteTexture(texture);
      texture = gl.createTexture();
      if (!texture) throw new Error('Field allocation failed');
      gl.bindTexture(gl.TEXTURE_2D, texture);
      const levels = Math.floor(Math.log2(Math.max(fieldWidth, fieldHeight))) + 1;
      gl.texStorage2D(gl.TEXTURE_2D, levels, floatField ? gl.RGBA16F : gl.RGBA8, fieldWidth, fieldHeight);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Field framebuffer unavailable');
    }
    function resize() {
      if (disposed) return;
      try {
        cssWidth = Math.max(1, host.clientWidth); cssHeight = Math.max(1, host.clientHeight);
        const scale = Math.min(1, window.devicePixelRatio || 1, Math.sqrt(MAX_SCREEN_PIXELS / (cssWidth * cssHeight)));
        canvas.width = Math.max(1, Math.floor(cssWidth * scale)); canvas.height = Math.max(1, Math.floor(cssHeight * scale));
        const quality = Math.min(.5, Math.sqrt(MAX_FIELD_PIXELS / (cssWidth * cssHeight)));
        fieldWidth = Math.max(1, Math.floor(cssWidth * quality)); fieldHeight = Math.max(1, Math.floor(cssHeight * quality));
        sizeTarget(); fieldPaint = 0; previous = 0; schedule();
      } catch { fail(); }
    }
    function paintField(presence: number) {
      const u = field.uniforms, angle = -172 * Math.PI / 180;
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer); gl.viewport(0, 0, fieldWidth, fieldHeight); gl.useProgram(field.program);
      gl.uniform2f(u.uView, cssWidth, cssHeight); gl.uniform2f(u.uScale, cssWidth / fieldWidth, cssHeight / fieldHeight);
      gl.uniform1f(u.uZoom, .96); gl.uniform2f(u.uTurn, Math.cos(angle), Math.sin(angle));
      gl.uniform1f(u.uTime, state.clock); gl.uniform1f(u.uFlow, 1); gl.uniform1f(u.uWarp, 1.25);
      gl.uniform3f(u.uSeed, .3948333106474662 + offsets[0], .36 + offsets[1], .14 + offsets[2]);
      gl.uniform4f(u.uPointer, state.x, state.y, state.touch * 1.8 * .9, .42);
      gl.uniform2f(u.uDrag, 2 * state.dragX / cssHeight, 2 * state.dragY / cssHeight);
      gl.uniform1f(u.uUnfold, (1 - presence) * .45); gl.uniform1f(u.uDither, floatField ? 0 : 1 / 255);
      gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindTexture(gl.TEXTURE_2D, texture); gl.generateMipmap(gl.TEXTURE_2D);
    }
    function paintComposite(presence: number) {
      const u = composite.uniforms;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.useProgram(composite.program);
      gl.uniform2f(u.uResolution, canvas.width, canvas.height); gl.uniform2f(u.uTexel, 1 / fieldWidth, 1 / fieldHeight);
      gl.uniform3fv(u.uColor, primary); gl.uniform3fv(u.uSecondaryColor, secondary);
      // The dark theme uses the emissive branch; ink uniforms remain explicit.
      gl.uniform3fv(u.uInk, primary); gl.uniform3fv(u.uSecondaryInk, secondary);
      gl.uniform1f(u.uGain, 1.15); gl.uniform1f(u.uSheen, 0); gl.uniform1f(u.uGlow, .4); gl.uniform1f(u.uPresence, presence);
      gl.uniform1f(u.uGrain, .05); gl.uniform1f(u.uFade, 0); gl.uniform1f(u.uOpacity, 1); gl.uniform1f(u.uTime, state.clock % 1000); gl.uniform1f(u.uLightMode, 0);
      gl.uniform4f(u.uLight, state.lightX * cssWidth / cssHeight, 1 - state.lightY, state.touch * 1.8, 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture); gl.uniform1i(u.uField, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
      host.dataset.renderStatus = 'ready';
    }
    function tick(now: number) {
      frame = 0;
      if (disposed || !visible || document.hidden) return;
      const interval = 1000 / MAX_FPS;
      if (previousBucket && Math.floor((now + .5) / interval) === Math.floor((previousBucket + .5) / interval)) { schedule(); return; }
      previousBucket = now;
      const dt = previous ? Math.min(.05, (now - previous) / 1000) : 1 / 60; previous = now;
      const still = reduced.matches, pointer = target.inside && !still, ease = (speed: number) => 1 - Math.exp(-speed * dt);
      if (!still) state.clock += dt * .5;
      if (still) state.intro = 1; else state.intro = Math.min(1, state.intro + dt / 1.8);
      if (pointer && state.touch < .01) { state.x = target.x; state.y = target.y; }
      const oldX = state.x, oldY = state.y;
      state.x += (target.x - state.x) * ease(9); state.y += (target.y - state.y) * ease(9);
      state.dragX += (clamp(.12 * (state.x - oldX) / Math.max(dt, .001), -120, 120) - state.dragX) * ease(5);
      state.dragY += (clamp(-.12 * (state.y - oldY) / Math.max(dt, .001), -120, 120) - state.dragY) * ease(5);
      state.touch += ((pointer ? 1 : 0) - state.touch) * ease(pointer ? 3 : 1.6);
      state.lightX += ((pointer ? target.x / cssWidth : .5) - state.lightX) * ease(4);
      state.lightY += ((pointer ? target.y / cssHeight : .15) - state.lightY) * ease(4);
      if (still) { state.touch = state.dragX = state.dragY = 0; state.lightX = .5; state.lightY = .15; }
      const i = state.intro, presence = i * i * i * (i * (6 * i - 15) + 10);
      gl.bindVertexArray(vao);
      if (!fieldPaint || still || state.intro < 1 || now - lastPointer < 150 || now - fieldPaint >= 2 * interval - .5) {
        paintField(presence); fieldPaint = now;
      }
      paintComposite(presence);
      if (!still) schedule(); else previous = 0;
    }
    const onPointer = (event: PointerEvent) => {
      if (disposed || reduced.matches || event.pointerType === 'touch') return;
      const bounds = host.getBoundingClientRect(); lastPointer = performance.now();
      target.x = event.clientX - bounds.left; target.y = event.clientY - bounds.top;
      target.inside = target.x >= 0 && target.y >= 0 && target.x <= bounds.width && target.y <= bounds.height;
      schedule();
    };
    const onLeave = () => { target.inside = false; schedule(); };
    const onVisibility = () => { if (!visible || document.hidden) stop(); else schedule(); };
    const onMotion = () => { host.dataset.motion = reduced.matches ? 'still' : 'animated'; fieldPaint = 0; stop(); schedule(); };
    const onContextLost = (event: Event) => { event.preventDefault(); fail(); };
    window.addEventListener('pointermove', onPointer, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    document.addEventListener('visibilitychange', onVisibility);
    reduced.addEventListener('change', onMotion);
    canvas.addEventListener('webglcontextlost', onContextLost);
    removers.push(() => window.removeEventListener('pointermove', onPointer),
      () => document.documentElement.removeEventListener('pointerleave', onLeave),
      () => document.removeEventListener('visibilitychange', onVisibility),
      () => reduced.removeEventListener('change', onMotion),
      () => canvas.removeEventListener('webglcontextlost', onContextLost));
    resizeObserver = new ResizeObserver(resize); resizeObserver.observe(host);
    visibilityObserver = new IntersectionObserver(entries => { visible = entries.some(entry => entry.isIntersecting); onVisibility(); });
    visibilityObserver.observe(host); host.dataset.motion = reduced.matches ? 'still' : 'animated'; resize();
  } catch { fail(); }
  return dispose;
}
