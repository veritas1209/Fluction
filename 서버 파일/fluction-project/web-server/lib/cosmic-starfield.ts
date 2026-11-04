/** One GPU point batch replaces the independently animated DOM stars.
 * Existing gradients and meteors remain separate compositor layers. */
interface Star { x:number; y:number; size:number; brightness:number; twinkle:boolean; shift:boolean; delay:number; depth:number }
interface Options { still:boolean; desktopMotion:boolean; right:boolean; stillClass:string }
const MAX_PIXELS = 4_000_000;
const VERTEX = `#version 300 es
precision highp float;
in vec4 aPosition;
in vec4 aMotion;
uniform vec2 uSize, uPointer;
uniform float uTime, uScale, uRight, uMotion;
out vec3 vColor, vGlow;
out float vAlpha, vSize, vDiameter;
vec2 turn(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
float ease(float x){float t=x;for(int i=0;i<5;i++){float q=1.-t;float b=1.26*q*q*t+1.74*q*t*t+t*t*t;float d=1.26*q*q+.96*q*t+1.26*t*t;t=clamp(t-(b-x)/max(.001,d),0.,1.);}return t*t*(3.-2.*t);}
vec3 colorAt(float i){if(i<.5)return vec3(216.,180.,255.)/255.;if(i<1.5)return vec3(216.,196.,255.)/255.;if(i<2.5)return vec3(135.,206.,235.)/255.;if(i<3.5)return vec3(183.,148.,244.)/255.;return vec3(216.,180.,255.)/255.;}
vec3 glowAt(float i){if(i>.5&&i<1.5)return vec3(129.,140.,248.)/255.;return colorAt(i);}
void main(){
 vec2 p=aPosition.xy*uSize+vec2(aPosition.z*.5);
 if(uMotion>.5){
  vec2 orbit=uSize*1.36,rotator=orbit*1.24;
  p=aPosition.xy*(rotator*1.32)+vec2(aPosition.z*.5)-rotator*.16+uPointer*aMotion.w;
  vec2 r=rotator*vec2(.42,.38)+vec2(uRight*uSize.x,0.);
  p=turn(p-r,-uTime*6.28318530718/74.)+r-orbit*.12;
  vec2 o=orbit*vec2(.58,.64)+vec2(uRight*uSize.x,0.);
  p=turn(p-o,uTime*6.28318530718/150.)+o-uSize*.18;
 }
 vColor=aMotion.y>.5?colorAt(0.):vec3(1.);vGlow=vColor;
 vAlpha=aPosition.w;vSize=aPosition.z;
 if(uMotion>.5&&uTime>=aMotion.z){
  float t=uTime-aMotion.z;
  if(aMotion.y>.5){float phase=mod(t,30.)/7.5;float i=floor(phase),m=ease(fract(phase));vColor=mix(colorAt(i),colorAt(i+1.),m);vGlow=mix(glowAt(i),glowAt(i+1.),m);}
  if(aMotion.x>.5){float phase=fract(t/(aMotion.y>.5?8.:7.));vAlpha*=mix(1.,.25,ease(phase<.5?phase*2.:2.-phase*2.));}
 }
 vDiameter=vSize+6.;
 gl_Position=vec4(p.x/uSize.x*2.-1.,1.-p.y/uSize.y*2.,0.,1.);
 gl_PointSize=vDiameter*uScale;
}
`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vColor,vGlow;
in float vAlpha,vSize,vDiameter;
uniform float uScale,uMotion;
out vec4 outputColor;
void main(){
 float d=length((gl_PointCoord-.5)*vDiameter),r=vSize*.5;
 float aa=.5/uScale;
 float core=1.-smoothstep(max(0.,r-aa),r+aa,d);
 float glow=exp(-pow(max(0.,d-r),2.)/1.25)*.24*(1.-core)*uMotion;
 float amount=core+glow;
 if(amount*vAlpha<.002)discard;
 outputColor=vec4((vColor*core+vGlow*glow)/max(.001,amount),clamp(amount*vAlpha,0.,1.));
}
`;

function stars(total:number):Star[] {
  const result:Star[]=[];
  const counts=[Math.floor(total*.5),Math.floor(total*.3)];counts.push(total-counts[0]-counts[1]);
  counts.forEach((count,layer)=>{
    let state=(layer+1)*1001;
    const random=()=>{state=(state*9301+49297)%233280;return state/233280;};
    for(let i=0;i<count;i++)result.push({x:random(),y:random(),size:random()*1.5+.5,brightness:random()*.6+.4,twinkle:random()<.3,shift:random()<.3,delay:random()*10,depth:(layer+1)*5});
  });
  return result;
}

export function mountCosmicStarfield(host:HTMLElement,canvas:HTMLCanvasElement,fallback:HTMLCanvasElement,options:Options):()=>void {
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const desktop=matchMedia('(min-width:1024px) and (hover:hover) and (pointer:fine)');
  const mobile=/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  let data:Star[]=[],gl:WebGL2RenderingContext|null=null,program:WebGLProgram|null=null;
  let vao:WebGLVertexArrayObject|null=null,buffer:WebGLBuffer|null=null;
  let uniforms:Record<string,WebGLUniformLocation|null>={};
  let disposed=false,failed=false,lost=false,animated=false,stationary=true;
  let width=1,height=1,scale=1,raf=0,last=0,lastPaint=0,lastPointer=-Infinity,clock=0,painted=0;
  let px=0,py=0,targetX=0,targetY=0;
  const debug={renderer:'static',stars:0,frames:0,loops:0,geometries:1,textures:0,drawCalls:1,triangles:0,maxPixels:MAX_PIXELS};
  const diagnostic=host as HTMLElement&{__cosmicStars?:typeof debug};diagnostic.__cosmicStars=debug;
  const staticContext=fallback.getContext('2d');

  function stop(){cancelAnimationFrame(raf);raf=0;last=lastPaint=0;debug.loops=0;}
  function schedule(){if(!disposed&&!failed&&!lost&&animated&&!document.hidden&&!raf){raf=requestAnimationFrame(tick);debug.loops=1;}}
  function destroyGpu(){
    if(!gl)return;
    if(buffer)gl.deleteBuffer(buffer);if(vao)gl.deleteVertexArray(vao);if(program)gl.deleteProgram(program);
    buffer=null;vao=null;program=null;uniforms={};
  }
  function staticPaint(){
    if(!staticContext)return;
    fallback.width=Math.max(1,Math.floor(width*scale));fallback.height=Math.max(1,Math.floor(height*scale));
    staticContext.setTransform(scale,0,0,scale,0,0);staticContext.clearRect(0,0,width,height);
    for(const s of data){
      const x=(stationary?s.x*width:(s.x*2.226048-.613024)*width)+s.size/2;
      const y=(stationary?s.y*height:(s.y*2.226048-.613024)*height)+s.size/2;
      staticContext.globalAlpha=s.brightness;staticContext.fillStyle=s.shift?'#d8b4ff':'#fff';
      staticContext.shadowColor='rgba(255,255,255,.4)';staticContext.shadowBlur=!s.twinkle&&!s.shift?2:0;
      staticContext.beginPath();staticContext.arc(x,y,s.size/2,0,Math.PI*2);staticContext.fill();
    }
    staticContext.globalAlpha=1;
  }
  function showStatic(){canvas.style.visibility='hidden';fallback.style.visibility='visible';host.dataset.starRenderer='static';debug.renderer='static';staticPaint();}
  function compile(type:number,source:string){
    const shader=gl!.createShader(type);if(!shader)throw new Error('Star shader allocation failed');
    gl!.shaderSource(shader,source);gl!.compileShader(shader);
    if(!gl!.getShaderParameter(shader,gl!.COMPILE_STATUS)){gl!.deleteShader(shader);throw new Error('Star shader compilation failed');}
    return shader;
  }
  function initialize(){
    if(program)return true;
    let vertex:WebGLShader|null=null,fragment:WebGLShader|null=null;
    try{
      gl??=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false,depth:false,stencil:false,powerPreference:'low-power'});
      if(!gl||gl.isContextLost())throw new Error('Star context unavailable');
      vertex=compile(gl.VERTEX_SHADER,VERTEX);fragment=compile(gl.FRAGMENT_SHADER,FRAGMENT);
      program=gl.createProgram();if(!program)throw new Error('Star program allocation failed');
      gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.bindAttribLocation(program,0,'aPosition');gl.bindAttribLocation(program,1,'aMotion');gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error('Star program link failed');
      vao=gl.createVertexArray();buffer=gl.createBuffer();if(!vao||!buffer)throw new Error('Star buffer allocation failed');
      gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,4,gl.FLOAT,false,32,0);
      gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,4,gl.FLOAT,false,32,16);
      for(const name of ['uSize','uPointer','uTime','uScale','uRight','uMotion'])uniforms[name]=gl.getUniformLocation(program,name);
      gl.disable(gl.DEPTH_TEST);gl.disable(gl.STENCIL_TEST);gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.clearColor(0,0,0,0);
      return true;
    }catch{failed=true;destroyGpu();showStatic();return false;}
    finally{if(vertex)gl?.deleteShader(vertex);if(fragment)gl?.deleteShader(fragment);}
  }
  function upload(){
    if(!gl||!program||!buffer)return;
    const values=new Float32Array(data.length*8);
    data.forEach((s,i)=>values.set([s.x,s.y,s.size,s.brightness,s.twinkle?1:0,s.shift?1:0,s.delay,s.depth],i*8));
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,values,gl.STATIC_DRAW);
  }
  function resize(){
    if(disposed)return;
    width=Math.max(1,host.clientWidth);height=Math.max(1,host.clientHeight);
    scale=Math.min(devicePixelRatio||1,1.5,Math.sqrt(MAX_PIXELS/(width*height)));
    const w=stationary?1:Math.max(1,Math.floor(width*scale)),h=stationary?1:Math.max(1,Math.floor(height*scale));
    if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
    if(stationary||failed||lost)showStatic();else{paint();schedule();}
  }
  function paint(){
    if(!gl||!program||lost||disposed)return;
    gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.COLOR_BUFFER_BIT);gl.useProgram(program);gl.bindVertexArray(vao);
    gl.uniform2f(uniforms.uSize,width,height);gl.uniform2f(uniforms.uPointer,px,py);
    gl.uniform1f(uniforms.uTime,clock);gl.uniform1f(uniforms.uScale,scale);gl.uniform1f(uniforms.uRight,options.right ? .2 : 0);gl.uniform1f(uniforms.uMotion,stationary?0:1);
    gl.drawArrays(gl.POINTS,0,data.length);painted++;debug.frames=painted;
    if(debug.renderer!=='webgl'){
      canvas.style.visibility='visible';fallback.style.visibility='hidden';
      fallback.width=fallback.height=1;
      host.dataset.starRenderer='webgl';debug.renderer='webgl';
    }
  }
  function tick(now:number){
    raf=0;if(disposed||failed||lost||!animated||document.hidden){debug.loops=0;return;}
    const interval=now-lastPointer<300?1000/60:1000/30;
    if(lastPaint&&now-lastPaint<interval-1){schedule();return;}
    const dt=last?Math.min(.05,(now-last)/1000):1/30;last=lastPaint=now;clock+=dt;
    const ease=1-Math.exp(-3.712*dt);px+=(targetX-px)*ease;py+=(targetY-py)*ease;
    paint();schedule();
  }
  function configure(){
    stop();stationary=reduced.matches||(options.still&&!(options.desktopMotion&&desktop.matches));animated=!stationary;
    host.classList.toggle(options.stillClass,stationary);host.dataset.motion=animated?'animated':'still';
    data=stars(stationary?80:mobile?200:500);debug.stars=data.length;
    if(animated&&!failed&&!lost&&initialize())upload();
    resize();if(stationary)showStatic();else schedule();
  }
  const pointer=(event:PointerEvent)=>{if(!animated||event.pointerType==='touch')return;lastPointer=performance.now();targetX=event.clientX/width-.5;targetY=event.clientY/height-.5;};
  const visibility=()=>{if(document.hidden)stop();else if(animated){paint();schedule();}};
  const contextLost=(event:Event)=>{event.preventDefault();lost=true;stop();destroyGpu();showStatic();};
  const contextRestored=()=>{lost=false;failed=false;configure();};
  const observer=new ResizeObserver(resize);observer.observe(host);
  window.addEventListener('pointermove',pointer,{passive:true});window.addEventListener('resize',resize,{passive:true});
  document.addEventListener('visibilitychange',visibility);reduced.addEventListener('change',configure);desktop.addEventListener('change',configure);
  canvas.addEventListener('webglcontextlost',contextLost);canvas.addEventListener('webglcontextrestored',contextRestored);
  configure();
  return()=>{
    disposed=true;stop();observer.disconnect();window.removeEventListener('pointermove',pointer);window.removeEventListener('resize',resize);
    document.removeEventListener('visibilitychange',visibility);reduced.removeEventListener('change',configure);desktop.removeEventListener('change',configure);
    canvas.removeEventListener('webglcontextlost',contextLost);canvas.removeEventListener('webglcontextrestored',contextRestored);
    destroyGpu();gl?.getExtension('WEBGL_lose_context')?.loseContext();delete diagnostic.__cosmicStars;
    canvas.width=canvas.height=fallback.width=fallback.height=1;
  };
}
