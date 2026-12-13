/* A page of WRITN is one field of ink. There is no glyph run and no advance table: every letter is a
   64x64 distance field made for that keypress, and all of them are summed into one body before anything
   is drawn, so neighbours lean, touch and fuse.

   InkField  draws a set of letters as one field (WebGL2)
   Writer    holds the passage: asks the model for letters, sets them against each other, animates them */
(function () {
'use strict';
const M = window.WritnModel, N = M.N, COLS = 24, SLOTS = COLS * COLS;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t;
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.2831853 * Math.random());

/* ------------------------------------------------------------------ InkField */
const VS_LETTER = `#version 300 es
in vec2 q; in vec4 pos; in vec4 form; in vec2 look; uniform vec2 res; out vec2 uv; flat out vec2 tile; flat out float size; flat out vec2 lk;
void main(){ uv=q; tile=vec2(mod(form.w,${COLS}.),floor(form.w/${COLS}.)); size=pos.z*sqrt(form.y*form.z); lk=look;
  vec2 e=vec2(${M.X0.toFixed(2)},${M.Y0.toFixed(2)})+q*${M.SPAN.toFixed(2)}; e.x-=e.y*form.x; e*=form.yz; float c=cos(pos.w),s=sin(pos.w);
  vec2 p=pos.xy+pos.z*vec2(c*e.x-s*e.y,s*e.x+c*e.y); gl_Position=vec4(p/res*vec2(2,-2)+vec2(-1,1),0,1); }`;
/* The atlas resolution is independent of the decoder and point editor. */
const FS_LETTER = N => `#version 300 es
precision highp float; in vec2 uv; flat in vec2 tile; flat in float size; flat in vec2 lk; uniform sampler2D atlas; uniform float soft; out vec4 o;
float at(vec2 p){ return texture(atlas,(tile*${N}.+clamp(p,vec2(.5),vec2(${N}.-.5)))/${(COLS * N)}.).r; }
float cubic(vec2 u){ vec2 p=u*${N}.-.5,i=floor(p),f=p-i,f2=f*f,f3=f2*f; vec2 w0=(1.-f)*(1.-f)*(1.-f)/6.,w1=(4.-6.*f2+3.*f3)/6.,w3=f3/6.,w2=1.-w0-w1-w3,g0=w0+w1,g1=w2+w3,a=i-1.+w1/g0,b=i+1.+w3/g1;
  return mix(mix(at(b+.5),at(vec2(a.x,b.y)+.5),g0.x),mix(at(vec2(b.x,a.y)+.5),at(a+.5),g0.x),g0.y); }
void main(){ float v=cubic(uv)*2.-1.; float edge=min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y)); v=mix(-1.,v,smoothstep(0.,.03,edge));
  float d=(v*${M.CLIP.toFixed(2)}+lk.x)*size; float e=exp(clamp(d/soft,-7.,7.)); o=vec4(e,e*lk.y,0,1); }`;
const VS = `#version 300 es
in vec2 q; out vec2 uv; void main(){ uv=q; gl_Position=vec4(q*2.-1.,0,1); }`;
const FS_SEED = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D ink; uniform float soft; out vec4 o;
void main(){ float d=log(max(texture(ink,uv).r,1e-4))*soft; o=d>0.?vec4(gl_FragCoord.xy,min(d,4.),1):vec4(-9999.,-9999.,0,0); }`;
const FS_JUMP = `#version 300 es
precision highp float; uniform sampler2D seeds; uniform float jump; uniform float k; out vec4 o;
void main(){ vec2 p=gl_FragCoord.xy; float best=1e9; o=vec4(-9999.,-9999.,0,0); ivec2 sz=textureSize(seeds,0);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ ivec2 c=ivec2(p)+ivec2(x,y)*int(jump); if(c.x<0||c.y<0||c.x>=sz.x||c.y>=sz.y)continue; vec4 s=texelFetch(seeds,c,0); if(s.x<-9000.)continue; float d=distance(p,s.xy)*k-s.z; if(d<best){best=d;o=s;} } }`;
/* The finished ink. fx[] are the knobs (knobs.js): swell, flip, hollow, ribs, slice, wave, block, spike. The first pair of
   lines bends the page, so a wave runs through every letter; the rest reshape distance, so a hollow is one subtraction. */
const FS_SHOW = `#version 300 es
precision highp float; in vec2 uv; uniform sampler2D ink,seeds; uniform float soft,k,gap,lines,phase,reach,dpr,em,fx[8]; uniform vec3 paper,body,live,line; uniform vec4 ring; out vec4 o; vec2 R;
float hash(float n){ return fract(n*.618034+.13); }
float far(vec2 u){ vec2 sz=vec2(textureSize(seeds,0)),p=u*sz-.5,i=floor(p),f=p-i; float r=0.; for(int y=0;y<2;y++)for(int x=0;x<2;x++){ ivec2 c=clamp(ivec2(i)+ivec2(x,y),ivec2(0),ivec2(sz)-1); vec4 s=texelFetch(seeds,c,0); float d=s.x<-9000.?9999.:distance(vec2(c)+.5,s.xy)*k-s.z; r+=d*(x==0?1.-f.x:f.x)*(y==0?1.-f.y:f.y);} return r; }
float at(vec2 p){ return log(max(texture(ink,p/R).r,1e-4))*soft; }
vec2 bend(vec2 p){ if(fx[4]>0.){ float b=em*mix(.16,.07,fx[4]),r=floor(p.y/b); p.x+=(hash(r)-.5)*em*.42*fx[4]; } if(fx[5]>0.) p+=em*.11*fx[5]*vec2(sin(p.y/em*8.+phase*5.),.75*sin(p.x/em*6.+phase*4.)); return p; }
void main(){ R=vec2(textureSize(ink,0)); vec2 p=uv*R,q=p; if(fx[6]>0.){ float b=max(2.,em*mix(.012,.1,fx[6])); q=(floor(p/b)+.5)*b; } q=bend(q); vec4 t=texture(ink,q/R); float d=at(q),heat=t.r>1e-4?clamp(t.g/t.r,0.,1.):0.; vec3 c=paper;
  if(fx[1]>0.){ float e=max(1.,em*.012); vec2 g=vec2(at(q+vec2(e,0))-at(q-vec2(e,0)),at(q+vec2(0,e))-at(q-vec2(0,e)))/(2.*e); d+=em*.075*fx[1]*(g.y*g.y-g.x*g.x)/max(dot(g,g),.4); }
  d+=em*.085*fx[0]; if(fx[7]>0.){ vec2 s=abs(fract(q/em*mix(4.,8.,fx[7]))-.5); d+=em*.16*fx[7]*(s.x+s.y-.5); }
  if(fx[3]>0.&&d>0.){ float s=em*mix(.075,.032,fx[3]); d=min(d,s*.29-abs(mod(d,s)-s*.29)); } if(fx[2]>0.) d=min(d,em*mix(.085,.014,fx[2])-d);
  if(lines>0.){ float f=0.; vec2 u0=bend(p)/R,px=1./R; for(int i=0;i<4;i++) f+=far(u0+px*k*.8*vec2(i%2==0?-.5:.5,i<2?-.5:.5)); f=max(f*.25-em*.085*max(fx[0],0.),0.);
    float u=sqrt(f/gap*1.15)*2.1-phase,w=max(fwidth(u),1e-4),g=abs(fract(u)-.5)/w; float a=(1.-smoothstep(.35*dpr,.35*dpr+1.,(.5/w-g)))*exp(-f/reach)*smoothstep(1.5,4.,f/dpr)*step(w,.6);
    float n=length(p-ring.xy); a*=1.+1.6*ring.w*exp(-pow((n-ring.z)/(60.*dpr),2.)); c=mix(c,line,clamp(a*lines,0.,1.)); }
  c=mix(c,mix(body,live,heat),smoothstep(-.6,.6,d)); o=vec4(c,1); }`;

const NOFX = new Float32Array(8);
function resample(field, size) {
  const n = Math.sqrt(field.length);
  if (n === size) return field;
  const out = new Float32Array(size * size), step = n / size;
  for (let y = 0; y < size; y++) {
    const v = clamp((y + 0.5) * step - 0.5, 0, n - 1.001), j = Math.floor(v), q = v - j;
    for (let x = 0; x < size; x++) {
      const u = clamp((x + 0.5) * step - 0.5, 0, n - 1.001), i = Math.floor(u), p = u - i, k = j * n + i;
      out[y * size + x] = mix(mix(field[k], field[k + 1], p), mix(field[k + n], field[k + n + 1], p), q);
    }
  }
  return out;
}
class InkField {
  constructor(canvas, highResolution = false) {
    this.cv = canvas; const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WRITN draws with WebGL2, which this browser does not offer.');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('This graphics card cannot draw to float textures.');
    const N = this.tileSize = highResolution && gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 160 * COLS ? 160 : M.N;
    this.p = { letter: this.prog(VS_LETTER, FS_LETTER(N)), seed: this.prog(VS, FS_SEED), jump: this.prog(VS, FS_JUMP), show: this.prog(VS, FS_SHOW) };
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.inst = gl.createBuffer(); this.data = new Float32Array(SLOTS * 10);
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    [[1, 4, 0], [2, 4, 16], [3, 2, 32]].forEach(([l, n, at]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 40, at); gl.vertexAttribDivisor(l, 1); });
    this.flat = gl.createVertexArray(); gl.bindVertexArray(this.flat); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.atlas = this.tex(gl.R8, COLS * N, COLS * N, gl.RED, gl.UNSIGNED_BYTE, gl.LINEAR);
    this.free = Array.from({ length: SLOTS }, (_, i) => SLOTS - 1 - i); this.bytes = new Uint8Array(N * N);
    this.colours = { paper: [1, 1, 1], body: [0.1, 0.17, 0.84], live: [0.9, 1, 0.2], line: [0.1, 0.17, 0.84] }; this.lines = 1; this.ring = [0, 0, 0, 0];
  }
  prog(v, f) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }
    ['q', 'pos', 'form', 'look'].forEach((n, i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p);
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }
  tex(fmt, w, h, f, t, filter) { const gl = this.gl, x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); return x; }
  target(fmt, w, h, filter) { const gl = this.gl, t = this.tex(fmt, w, h, 0, 0, filter), f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; }
  size() {
    const gl = this.gl, dpr = Math.min(2, devicePixelRatio || 1), w = Math.max(2, Math.round(this.cv.clientWidth * dpr)), h = Math.max(2, Math.round(this.cv.clientHeight * dpr));
    if (w === this.w && h === this.h) return false;
    for (const t of [this.ink, this.s0, this.s1]) if (t) { gl.deleteTexture(t.t); gl.deleteFramebuffer(t.f); }
    this.cv.width = this.w = w; this.cv.height = this.h = h; this.dpr = dpr; this.k = dpr > 1 ? 3 : 2;
    this.ink = this.target(gl.RGBA16F, w, h, gl.LINEAR); const sw = Math.ceil(w / this.k), sh = Math.ceil(h / this.k); this.s0 = this.target(gl.RGBA16F, sw, sh, gl.NEAREST); this.s1 = this.target(gl.RGBA16F, sw, sh, gl.NEAREST); return true;
  }
  take() { return this.free.length ? this.free.pop() : -1; }
  give(slot) { if (slot >= 0) this.free.push(slot); }
  put(slot, field) {
    const N = this.tileSize;
    field = resample(field, N);
    const gl = this.gl, b = this.bytes; for (let i = 0; i < b.length; i++) b[i] = clamp(field[i] * 127.5 + 127.5, 0, 255);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, (slot % COLS) * N, Math.floor(slot / COLS) * N, N, N, gl.RED, gl.UNSIGNED_BYTE, b);
  }
  /* letters: [{slot, x, y, size, rot, shear, sx, sy, grow, heat}] in CSS pixels; soft: how eagerly neighbours fuse, in CSS pixels */
  draw(letters, o) {
    this.size(); const gl = this.gl, { w, h, dpr, data } = this, soft = Math.max(0.6, (o.soft || 3)) * dpr; let n = 0;
    for (const l of letters) { if (l.slot < 0 || n >= SLOTS) continue; data.set([l.x * dpr, l.y * dpr, l.size * dpr, l.rot || 0, l.shear || 0, l.sx || 1, l.sy || 1, l.slot, l.grow || 0, l.heat || 0], n++ * 10); }
    const use = (p, t) => { gl.useProgram(p.p); gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null); gl.viewport(0, 0, t ? t.w : w, t ? t.h : h); return p.u; };
    const bind = (i, t) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); };
    let u = use(this.p.letter, this.ink); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (n) { gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * 10); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); bind(0, this.atlas); gl.uniform1i(u.atlas, 0); gl.uniform2f(u.res, w, h); gl.uniform1f(u.soft, soft); gl.bindVertexArray(this.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); gl.disable(gl.BLEND); }
    gl.bindVertexArray(this.flat); let a = this.s0, b = this.s1;
    if (this.lines > 0) {
      u = use(this.p.seed, a); bind(0, this.ink.t); gl.uniform1i(u.ink, 0); gl.uniform1f(u.soft, soft); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      for (let j = 2 ** Math.ceil(Math.log2(Math.max(a.w, a.h) / 2)); j >= 1; j /= 2) { u = use(this.p.jump, b); bind(0, a.t); gl.uniform1i(u.seeds, 0); gl.uniform1f(u.jump, j); gl.uniform1f(u.k, this.k); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); [a, b] = [b, a]; }
    }
    u = use(this.p.show, null); bind(0, this.ink.t); bind(1, a.t); gl.uniform1i(u.ink, 0); gl.uniform1i(u.seeds, 1);
    gl.uniform1f(u.soft, soft); gl.uniform1f(u.k, this.k); gl.uniform1f(u.dpr, dpr); gl.uniform1f(u.gap, (o.gap || 9) * dpr); gl.uniform1f(u.reach, (o.reach || 190) * dpr); gl.uniform1f(u.lines, this.lines); gl.uniform1f(u.phase, o.phase || 0); gl.uniform1f(u.em, (o.em || 80) * dpr); gl.uniform1fv(u['fx[0]'], o.fx || NOFX);
    const r = this.ring; gl.uniform4f(u.ring, r[0] * dpr, h - r[1] * dpr, r[2] * dpr, r[3]); for (const c of ['paper', 'body', 'live', 'line']) gl.uniform3fv(u[c], this.colours[c]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

/* ------------------------------------------------------------------ setting letters against each other */
/* For each row of the field, how far the ink reaches left and right, in em. */
function reachOf(field) {
  const L = new Float32Array(N).fill(9), R = new Float32Array(N).fill(-9), k = M.SPAN / N; let x0 = 9, x1 = -9, any = false;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (field[y * N + x] > 0) { const e = M.X0 + x * k; if (e < L[y]) L[y] = e; if (e + k > R[y]) R[y] = e + k; any = true; }
  for (let y = 0; y < N; y++) { if (L[y] < x0) x0 = L[y]; if (R[y] > x1) x1 = R[y]; }
  return { L, R, x0: any ? x0 : 0, x1: any ? x1 : 0.3, any };
}
/* Distance from a's origin to b's origin at which they sit `gap` em apart where they come closest (rows blur into each other). */
function fit(a, b, gap) {
  let need = -9; for (let y = 0; y < N; y++) { if (a.R[y] < -8) continue; for (let d = -5; d <= 5; d++) { const j = y + d; if (j < 0 || j >= N || b.L[j] > 8) continue; need = Math.max(need, a.R[y] - b.L[j] - Math.abs(d) * 0.012); } }
  return need < -8 ? a.x1 - b.x0 + gap : Math.max(need + gap, (a.x1 + a.x0) / 2 - b.x0 + 0.02);
}

/* ------------------------------------------------------------------ Writer */
const LOUD = /^[^a-z]*[A-Z]{2,}[^a-z]*$/;
class Writer {
  /* o: {fit: true} sizes the passage to fill the canvas; {size} fixes it; {max, pad, align, vary, lean, soft, onChange} */
  constructor(canvas, model, o) {
    this.o = Object.assign({ fit: true, size: 90, max: 420, pad: 40, align: 'center', vary: 1, soft: 0.02, leading: 1.12, context: true }, o || {});
    this.structure = this.o.structure === false ? null : window.WritnStructure;
    this.traceBases = new WeakMap();
    this.model = model; this.ink = new InkField(canvas, !!this.structure); this.cv = canvas; this.letters = []; this.hand = null; this.push = null; this.phase = 0; this.busy = false; this.dirty = false; this.seen = true; this.axes = {};
    new IntersectionObserver(e => { this.seen = e[e.length - 1].isIntersecting; if (this.seen) this.wake(); }).observe(canvas);
    new ResizeObserver(() => { this.place(); this.wake(); }).observe(canvas);
    this.still = matchMedia('(prefers-reduced-motion: reduce)').matches; this.last = 0; this.raf = 0;
  }
  get text() { return this.letters.filter(l => !l.gone).map(l => l.ch).join(''); }
  live() { return this.letters.filter(l => !l.gone); }
  /* Change the hand. Letters already on the page are rewritten in it, each keeping its own accident. */
  setHand(hand, o) {
    const from = this.hand; this.hand = hand instanceof window.WritnHand ? hand : new window.WritnHand(hand); this.o2 = o || {};
    if (!from || (o && o.snap) || this.still) { this.from = null; this.t = 1; } else { this.from = this.now || from.zs; this.t = 0; this.t0 = performance.now(); this.ms = (o && o.ms) || 520; }
    return this.rewrite();
  }
  setAxis(name, v) { this.axes[name] = v; return this.rewrite(); }
  base() {
    const h = this.hand.zs; if (this.from) { const t = clamp((performance.now() - this.t0) / this.ms, 0, 1), s = t * t * (3 - 2 * t); this.now = h.map((z, l) => z.map((v, i) => mix(this.from[l][i], v, s))); if (t >= 1) this.from = null; } else this.now = h;
    return this.now;
  }
  styleFor(l, base) {
    const ax = this.model.info.axes, add = new Float32Array(M.Z); for (const k in this.axes) if (ax[k] && this.axes[k]) for (let i = 0; i < M.Z; i++) add[i] += ax[k].v[i] * this.axes[k];
    if (this.o.context && l.mood) for (const k in l.mood) if (ax[k]) for (let i = 0; i < M.Z; i++) add[i] += ax[k].v[i] * l.mood[k];
    const sd = this.model.info.sd, sp = this.hand.spread, v = this.o.vary, basis = this.hand.basis;
    // Keep each draw stable across edits and slider changes. Combine independent
    // noise with the correlations measured from the writer's repeated strokes.
    if (basis && (l.basis !== basis || l.draw !== l.eps)) {
      const offset = l.eps.map(x => x * 0.8);
      for (const d of basis) {
        const r = 0.6 * gauss();
        for (let i = 0; i < M.Z; i++) offset[i] += r * d[i];
      }
      l.basis = basis; l.draw = l.eps; l.offset = offset;
    }
    const noise = basis ? l.offset : l.eps;
    return base.map((z, lv) => z.map((x, i) => x + add[i] + noise[i] * v * (sp ? clamp(sp[i] * 0.5, sd[i] * 0.025, 0.12) : sd[i] * 0.11) * (lv < 2 ? 1 : 1.25)));
  }
  /* What the words are doing to the letters. */
  moods() {
    const live = this.live(); let i = 0;
    while (i < live.length) {
      if (/\s/.test(live[i].ch)) { live[i].mood = null; i++; continue; }
      let j = i; while (j < live.length && !/\s/.test(live[j].ch)) j++;
      const word = live.slice(i, j).map(l => l.ch).join(''), bang = /!/.test(word), dots = /\.\.\.$/.test(word), info = window.WRITN ? window.WRITN.wordInfo(word) : { tags: [] }, m = {}, has = t => info.tags.includes(t);
      const loud = (word.length > 2 && LOUD.test(word) && live.some(l => /[a-z]/.test(l.ch)) ? 0.9 : 0) + (bang ? 0.5 : 0) + (has('loud') || has('heavy') ? 0.9 : 0);
      const hush = (dots ? 0.7 : 0) + (has('quiet') || has('cold') ? 0.9 : 0);
      if (loud - hush) m.weight = clamp((loud - hush) * 1.3, -1.5, 2); if (has('fast')) m.slant = 1.6; if (has('liquid') || has('warm')) m.weight = (m.weight || 0) + 0.4;
      const scale = clamp(1 + loud * 0.16 - hush * 0.14, 0.7, 1.4);
      for (let k = i; k < j; k++) { const key = JSON.stringify(m); if (live[k].moodKey !== key) { live[k].mood = m; live[k].moodKey = key; live[k].stale = true; } live[k].loud = scale; }
      i = j;
    }
  }
  make(ch) { const now = performance.now(); return { ch, slot: -1, eps: Float32Array.from({ length: M.Z }, gauss), dr: gauss(), dy: gauss(), ds: gauss(), born: now, stale: true, loud: 1, x: 0, y: 0, size: 0, tx: 0, ty: 0, ts: 0, rot: 0, adv: 0.3, vx: 0, vy: 0 }; }
  insert(ch, at) {
    if (ch !== '\n' && ch !== ' ' && !this.model.has(ch)) { const s = { '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '.' }[ch]; if (!s) return false; ch = s; }
    if (this.live().length > 480) return false;
    const l = this.make(ch), live = this.live(); if (at === undefined || at >= live.length) this.letters.push(l); else this.letters.splice(this.letters.indexOf(live[at]), 0, l);
    this.changed(); return l;
  }
  erase(at) { const live = this.live(), l = live[at === undefined ? live.length - 1 : at]; if (!l) return; l.gone = performance.now(); this.changed(); }
  setText(t) { for (const l of this.letters) this.ink.give(l.slot); this.letters = []; for (const ch of t) { const l = this.make(ch); if (ch === ' ' || ch === '\n' || this.model.has(ch)) this.letters.push(l); } return this.changed(); }
  clear() { const n = performance.now(); for (const l of this.letters) if (!l.gone) l.gone = n; this.changed(); }
  changed() { if (this.o.context) this.moods(); if (this.o.onChange) this.o.onChange(this.text); return this.work(); }
  rewrite() { for (const l of this.letters) l.stale = true; return this.work(); }
  reroll() { for (const l of this.letters) { l.eps = l.eps.map(gauss); l.dr = gauss(); l.dy = gauss(); l.stale = true; } return this.work(); }
  // A small proof of the live style selects the structure. For nearby edits
  // keep the same fit while continuing to decode every shape at its new style.
  async matchingHand(hand, base) {
    const api = this.structure;
    if (!api) return hand;
    if (!api.ready) {
      try { await api.load(); }
      catch { this.structure = null; return hand; }
    }
    if (hand.structure) return hand;
    const z = base.map(level => level.slice());
    for (const [name, value] of Object.entries(this.axes)) {
      const direction = this.model.info.axes[name]?.v;
      if (direction && value) for (const level of z) for (let i = 0; i < M.Z; i++) level[i] += value * direction[i];
    }
    const previous = this.match;
    const distance = previous ? Math.hypot(...z[0].map((v, i) => v - previous.z[i])) : Infinity;
    if (distance < 0.38 && hand.delta === previous.delta && hand.detail === previous.detail) {
      return { ...hand, structure: previous.fit };
    }
    const samples = await this.model.write(Array.from('anRHog', ch => ({ ch, z })), hand);
    const fit = api.fit(samples);
    this.match = { fit, z: z[0], delta: hand.delta, detail: hand.detail };
    return { ...hand, structure: fit };
  }
  // A personal trace is already the writer's neutral shape. Measure how this
  // particular occurrence departs from the model's own neutral prediction.
  async traceFields(hand, todo) {
    if (!hand.traces || !this.structure) return null;
    let fields = this.traceBases.get(hand);
    if (!fields) { fields = new Map(); this.traceBases.set(hand, fields); }
    const missing = new Set();
    for (const { ch } of todo) if (hand.traces[ch] && !fields.has(ch)) missing.add(ch);
    if (missing.size) {
      const out = await this.model.write(Array.from(missing, ch => ({ ch, z: hand.zs })), hand);
      for (const g of out) fields.set(g.ch, g.field);
    }
    return fields;
  }
  async work() {
    this.dirty = true; if (this.busy || !this.hand) return; this.busy = true;
    try {
      while (this.dirty || this.from) {
        this.dirty = false;
        const hand = this.hand, moving = !!this.from, base = this.base();
        const todo = this.letters.filter(l => (l.stale || moving) && !l.gone && l.ch.trim());
        for (const l of this.letters) l.stale = false;
        if (todo.length) {
          const render = await this.matchingHand(hand, base);
          if (this.hand !== hand) continue;
          const neutral = await this.traceFields(hand, todo);
          if (this.hand !== hand) continue;
          const out = await this.model.write(todo.map(l => ({ ch: l.ch, z: this.styleFor(l, base) })), hand);
          if (this.hand !== hand) continue;
          out.forEach((g, i) => {
            const l = todo[i];
            if (l.gone || !this.letters.includes(l)) return;
            if (l.slot < 0) l.slot = this.ink.take();
            if (l.slot < 0) return;
            if (neutral?.has(g.ch)) g.neutralField = neutral.get(g.ch);
            const crisp = render.structure && this.structure?.raster(g, render, this.ink.tileSize);
            l.field = crisp ? resample(crisp, N) : g.field;
            l.reach = reachOf(l.field);
            l.adv = crisp ? mix(l.reach.x1 + 0.055, g.adv, 0.12) : g.adv;
            this.ink.put(l.slot, crisp || g.field);
          });
        }
        this.place(); this.wake(); if (this.from) await new Promise(requestAnimationFrame);
      }
    } finally { this.busy = false; }
  }
  /* Set the passage. Each pair is fitted by the shapes facing each other, then pulled toward the spacing the hand itself uses. */
  place() {
    const w = this.cv.clientWidth, h = this.cv.clientHeight; if (!w || !h || !this.hand) return;
    const o = this.o, live = this.live(), r = this.hand.rhythm || {}, gap = r.gap === undefined ? 0.07 : r.gap, pull = r.gap === undefined ? 0.55 : 0.2, space = r.space || 0.34;
    let drift = 0, lean = 0; const words = []; let word = null, prev = null;
    for (const l of live) {
      if (l.ch === '\n') { words.push({ br: l }); word = prev = null; continue; } if (l.ch === ' ') { words.push({ sp: l }); word = prev = null; continue; }
      if (!l.reach) continue; drift = drift * 0.75 + l.dy * 0.5; lean = lean * 0.6 + l.dr * 0.6;
      if (!word) { word = { items: [], w: 0 }; words.push(word); l.ox = -l.reach.x0; } else { const near = fit(prev.reach, l.reach, gap), own = prev.adv; l.ox = prev.ox + mix(near, own, pull) * prev.loud; }
      l.dY = drift * (r.drift || 0.012) * o.vary; l.dR = lean * (r.lean || 0.012) * o.vary; l.dS = 1 + l.ds * (r.scale || 0.014) * o.vary; word.items.push(l); word.w = Math.max(word.w, l.ox + l.reach.x1 * l.loud); prev = l;
    }
    const wrap = size => { const W = (w - o.pad * 2) / size, lines = [{ words: [], w: 0 }]; let gapW = 0; for (const a of words) { let L = lines[lines.length - 1]; if (a.br) { lines.push({ words: [], w: 0 }); gapW = 0; continue; } if (a.sp) { gapW += space; a.line = L; a.at = L.w + gapW; continue; } if (L.w && L.w + gapW + a.w > W) { L = { words: [], w: 0 }; lines.push(L); gapW = 0; } a.at = L.w + gapW; L.words.push(a); L.w = a.at + a.w; gapW = 0; } return { lines, W }; };
    let size = o.size, set;
    if (o.fit) { let lo = 8, hi = o.max; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2, s = wrap(m); (s.lines.every(L => L.w <= s.W) && ((s.lines.length - 1) * o.leading + (o.leading < 0.8 ? 0.75 : 1.12)) * m <= h - o.pad) ? lo = m : hi = m; } size = lo; }
    set = wrap(size); const H = (set.lines.length - 1) * o.leading * size; this.size = size;
    let y = o.fit || o.middle ? h / 2 - H / 2 + size * 0.28 : o.pad + size * 0.8; if (!o.fit && H + size * 1.3 > h - o.pad) y = h - o.pad - H - size * 0.3;
    set.lines.forEach((L, i) => { const x = o.align === 'center' ? (w - L.w * size) / 2 : o.pad; L.x = x; L.y = y + i * o.leading * size; for (const a of L.words) for (const l of a.items) { l.tx = x + (a.at + l.ox) * size; l.ty = L.y + l.dY * size; l.ts = size * l.loud * l.dS; l.tr = l.dR; } });
    const end = set.lines[set.lines.length - 1]; let cx = end.x + end.w * size, tail = live.length - 1; while (tail >= 0 && live[tail].ch === ' ') { cx += space * size; tail--; }
    this.caret = { x: cx + size * 0.05, y: end.y, size };
    for (const l of live) if (!l.size && l.ts) { l.x = l.tx; l.y = l.ty + l.ts * 0.06; l.size = l.ts; }
  }
  /* Where the caret sits before character i. */
  caretAt(i) { const live = this.live(); if (i >= live.length || !live.length) return this.caret; const l = live[i]; if (l.ch.trim() && l.reach) return { x: l.hx + l.reach.x0 * l.size - 3, y: l.ty, size: this.size }; for (let k = i - 1; k >= 0; k--) if (live[k].reach) { const q = live[k]; return { x: q.hx + q.reach.x1 * q.size + 4 + (i - k - 1) * this.size * 0.3, y: q.ty, size: this.size }; } return this.caret; }
  /* Where ink that belongs at (x, y) is seen once slice and wave have bent the page: the inverse of bend() above. */
  seen2(x, y) {
    const f = this.fx; if (!f || (!f[4] && !f[5])) return [x, y]; const d = this.ink.dpr, em = this.size * d, H = this.ink.h, X = x * d, Y = H - y * d, ph = this.phase; let px = X, py = Y; const row = v => { const b = em * (0.16 + (0.07 - 0.16) * f[4]), r = Math.floor(v / b), h = r * 0.618034 + 0.13; return (h - Math.floor(h) - 0.5) * em * 0.42 * f[4]; };
    for (let i = 0; i < 12; i++) { const sx = px + (f[4] ? row(py) : 0), wx = f[5] ? em * 0.11 * f[5] * Math.sin(py / em * 8 + ph * 5) : 0, wy = f[5] ? em * 0.0825 * f[5] * Math.sin(sx / em * 6 + ph * 4) : 0; px += X - (sx + wx); py += (Y - (py + wy)) * 0.8; } return [px / d, (H - py) / d];
  }
  wake() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(t => this.frame(t)); } }
  frame(now) {
    this.raf = 0; if (!this.seen) return; const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016); this.last = now; let moving = !!this.from || !!this.push;
    const e = 1 - Math.exp(-dt * 13), keep = [];
    for (const l of this.letters) {
      const age = (now - l.born) / 1000; let grow = -0.16 * Math.exp(-age * 9); l.heat = this.still ? 0 : Math.max(0, 1 - age / 1.1);
      if (l.gone) { const k = (now - l.gone) / 190; grow = -0.22 * k; if (k >= 1) { this.ink.give(l.slot); continue; } moving = true; }
      keep.push(l); let px = 0, py = 0;
      if (this.push) { const dx = l.x + l.size * 0.25 - this.push.x, dy = l.y - l.size * 0.25 - this.push.y, q = Math.hypot(dx, dy) + 1, f = Math.exp(-q * q / (2 * (this.size * 0.55) ** 2)) * this.size * 0.16; px = dx / q * f; py = dy / q * f; }
      l.vx += ((px - (l.px || 0)) * 120 - l.vx * 14) * dt; l.vy += ((py - (l.py || 0)) * 120 - l.vy * 14) * dt; l.px = (l.px || 0) + l.vx * dt; l.py = (l.py || 0) + l.vy * dt;
      l.hx = (l.hx === undefined ? l.tx : l.hx + (l.tx - l.hx) * (this.still ? 1 : e)); l.hy = (l.hy === undefined ? l.ty : l.hy + (l.ty - l.hy) * (this.still ? 1 : e)); if (l.gone === undefined || !l.gone) l.size += (l.ts - l.size) * (this.still ? 1 : e);
      l.x = l.hx + l.px; l.y = l.hy + l.py; l.rot = (l.tr || 0) + l.px / (l.size || 1) * 0.5; l.grow = grow + (this.o.grow || 0);
      if (age < 1.2 || Math.abs(l.tx - l.hx) > 0.1 || Math.abs(l.ts - l.size) > 0.1 || Math.abs(l.vx) + Math.abs(l.vy) > 0.6) moving = true;
    }
    this.letters = keep; const rg = this.ink.ring; if (rg[3] > 0.01) { rg[2] += dt * 900; rg[3] *= Math.exp(-dt * 2.2); moving = true; } else rg[3] = 0;
    if (!this.still && this.o.breathe && (this.ink.lines || (this.fx && this.fx[5]))) { this.phase += dt * this.o.breathe; moving = true; }
    this.ink.draw(this.letters.filter(l => l.slot >= 0 && l.size), { soft: Math.max(0.5, (this.size || 80) * this.o.soft), phase: this.phase, gap: this.o.gap || clamp((this.size || 80) * 0.05, 5, 16), reach: this.o.reach, em: this.size, fx: this.fx });
    if (this.o.onFrame) this.o.onFrame(this); if (moving) this.raf = requestAnimationFrame(t => this.frame(t));
  }
  ripple(x, y) { if (!this.still) this.ink.ring = [x, y, 0, 1]; this.wake(); }
  /* Outlines of the passage as it stands, for SVG: marching squares over the merged field. */
  picture() { this.frame(performance.now()); return new Promise(r => { this.ink.draw(this.letters.filter(l => l.slot >= 0), { soft: Math.max(0.5, this.size * this.o.soft), phase: this.phase, gap: this.o.gap || clamp(this.size * 0.05, 5, 16), reach: this.o.reach, em: this.size, fx: this.fx }); this.cv.toBlob(r, 'image/png'); }); }
}
window.WritnInk = InkField; window.WritnWriter = Writer; window.WritnSet = { reachOf, fit };
})();
