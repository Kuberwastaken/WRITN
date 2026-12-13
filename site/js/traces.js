/* Fine outlines for characters actually shown to Teach. The recognizer
   still trains on 64² fields. These paths come from the source pixels. */
(() => {
'use strict';
const { min, max, round, hypot } = Math;

// The recognizer has already assigned connected components and cut joined
// strokes. Retain just those pixels, including disconnected accents and dots.
function crop(p, pieces, box, em, base) {
  const left = box.x0, right = box.x1;
  let top = p.h, bottom = -1;
  const columns = [];
  for (const part of pieces) {
    for (let x = part.x0; x <= part.x1; x++) {
      const prev = columns[x - left];
      columns[x - left] = prev ? new Set([...prev, ...part.ids]) : part.ids;
    }
  }
  const start = max(0, Math.floor(base - em * 1.25));
  const end = min(p.h, Math.ceil(base + em * .6));
  for (let y = start; y < end; y++) for (let x = left; x <= right; x++) {
    if (columns[x - left]?.has(p.lab[y * p.w + x])) {
      top = min(top, y);
      bottom = max(bottom, y);
    }
  }
  if (bottom < top) return null;
  // The empty rim lets contours close naturally across cut boundaries.
  const w = right - left + 3, h = bottom - top + 3;
  const alpha = new Uint8Array(w * h);
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const i = y * p.w + x;
    if (columns[x - left]?.has(p.lab[i])) {
      alpha[(y - top + 1) * w + x - left + 1] = p.alpha ? max(130, p.alpha[i]) : 255;
    }
  }
  return { w, h, alpha, em, baseline: base - top + 1 };
}

// Rasterize the actual glyph ink bounds separately from the decoder's cell.
// This includes swashes, negative bearings and wide capitals.
function font(face, cap, ch) {
  const em = 320, size = em * .7 * 200 / cap;
  const cv = document.createElement('canvas'), x = cv.getContext('2d');
  x.font = size + 'px ' + face;
  const m = x.measureText(ch);
  const left = Math.ceil(m.actualBoundingBoxLeft) + 3;
  const baseline = Math.ceil(m.actualBoundingBoxAscent) + 3;
  const w = left + Math.ceil(m.actualBoundingBoxRight) + 3;
  const h = baseline + Math.ceil(m.actualBoundingBoxDescent) + 3;
  if (!(w > 6 && h > 6 && w <= 1200 && h <= 1200)) return null;
  cv.width = w;
  cv.height = h;
  x.font = size + 'px ' + face;
  x.fillText(ch, left, baseline);
  const d = x.getImageData(0, 0, w, h).data, alpha = new Uint8Array(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = d[i * 4 + 3];
  return { w, h, alpha, em, baseline };
}

// Directed marching squares, clockwise in screen space for ink and
// counterclockwise for holes. The interpolated 50% crossings keep fine
// terminals and nearly horizontal strokes from turning into stair steps.
function contours({ w, h, alpha }) {
  const next = new Map(), points = new Map();
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = y * w + x;
    const a = alpha[i] - 127.5, b = alpha[i + 1] - 127.5;
    const c = alpha[i + w + 1] - 127.5, d = alpha[i + w] - 127.5;
    const bits = (a > 0) + 2 * (b > 0) + 4 * (c > 0) + 8 * (d > 0);
    if (!bits || bits === 15) continue;
    const T = 2 * i, R = T + 3, B = T + 2 * w, L = T + 1;
    const X = x + .5, Y = y + .5;
    if ((a > 0) !== (b > 0)) points.set(T, [X + a / (a - b), Y]);
    if ((a > 0) !== (d > 0)) points.set(L, [X, Y + a / (a - d)]);
    switch (bits) {
      case 1: next.set(T, L); break;
      case 2: next.set(R, T); break;
      case 3: next.set(R, L); break;
      case 4: next.set(B, R); break;
      case 5:
        if (a * c >= b * d) { next.set(T, R); next.set(B, L); }
        else { next.set(T, L); next.set(B, R); }
        break;
      case 6: next.set(B, T); break;
      case 7: next.set(B, L); break;
      case 8: next.set(L, B); break;
      case 9: next.set(T, B); break;
      case 10:
        if (b * d >= a * c) { next.set(R, B); next.set(L, T); }
        else { next.set(R, T); next.set(L, B); }
        break;
      case 11: next.set(R, B); break;
      case 12: next.set(L, R); break;
      case 13: next.set(T, R); break;
      case 14: next.set(L, T); break;
    }
  }
  const loops = [];
  for (const key of next.keys()) {
    let at = key;
    const loop = [];
    do {
      loop.push(points.get(at));
      const to = next.get(at);
      next.delete(at);
      at = to;
    } while (next.has(at));
    if (at === key && loop.length >= 5) loops.push(loop);
  }
  return loops;
}

// Simplify a ring by splitting it into two open arcs and retaining points
// whose perpendicular error exceeds tolerance. Iterative for large scans.
function simplify(loop, tolerance) {
  const n = loop.length, ring = loop.concat([loop[0]]), keep = new Uint8Array(n);
  let pivot = 0, maxDistance = 0;
  for (let i = 1; i < n; i++) {
    const d = hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]);
    if (d > maxDistance) { maxDistance = d; pivot = i; }
  }
  keep[0] = keep[pivot] = 1;
  const stack = [0, pivot, pivot, n];
  while (stack.length) {
    const end = stack.pop(), start = stack.pop();
    const [x, y] = ring[start], dx = ring[end][0] - x, dy = ring[end][1] - y;
    const den = dx * dx + dy * dy || 1;
    let far = tolerance, split = -1;
    for (let i = start + 1; i < end; i++) {
      const u = ring[i][0] - x, v = ring[i][1] - y;
      const t = max(0, min(1, (u * dx + v * dy) / den));
      const error = hypot(u - t * dx, v - t * dy);
      if (error > far) { far = error; split = i; }
    }
    if (split < 0) continue;
    keep[split] = 1;
    stack.push(start, split, split, end);
  }
  return loop.filter((_, i) => keep[i]);
}

function path(loops, em, baseline) {
  const scale = 1000 / em;
  if (!loops.length || !Number.isFinite(scale) || scale <= 0) return '';
  for (const multiplier of [1, 2, 4]) {
    const rings = loops.map(loop => simplify(loop, multiplier * max(.58, em * .0017))).filter(p => p.length >= 3);
    let left = Infinity;
    for (const ring of rings) for (const p of ring) left = min(left, p[0]);
    const point = ([x,y]) => round((x - left) * scale) + ' ' + round((y - baseline) * scale);
    const mid = (a,b) => [(a[0]+b[0])/2, (a[1]+b[1])/2];
    let d = '';
    for (const ring of rings) {
      d += 'M' + point(mid(ring.at(-1), ring[0]));
      for (let i = 0; i < ring.length; i++) {
        const a = ring[(i + ring.length - 1) % ring.length], p = ring[i], b = ring[(i + 1) % ring.length];
        const ux = p[0] - a[0], uy = p[1] - a[1], vx = b[0] - p[0], vy = b[1] - p[1];
        // Keep sharp joins, and don't round the end of a long straight stem.
        const u = hypot(ux,uy), v = hypot(vx,vy);
        const corner = ux * vx + uy * vy < .52 * u * v || max(u,v) > 3.5 * min(u,v);
        d += (corner ? 'L' : 'Q') + point(p) + (corner ? 'L' : ' ') + point(mid(p,b));
      }
      d += 'Z';
      if (d.length > 20000) break;
    }
    if (d.length <= 20000) return d;
  }
  return '';
}

function learn(samples) {
  const chosen = new Map(), paths = Object.create(null);
  for (const s of samples) {
    if (!s.capture) continue;
    const previous = chosen.get(s.ch);
    if (!previous || s.sure > previous.sure) chosen.set(s.ch, s);
  }
  for (const [ch, {capture}] of chosen) {
    const d = path(capture.loops || contours(capture), capture.em, capture.baseline);
    if (d) paths[ch] = d;
  }
  return paths;
}
window.WritnTraces = { crop, font, learn };
})();
