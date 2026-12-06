/* DUCTUS · pen.js
   The act of writing one letter.

   A plan is the lettering's pen skeleton for one letter, moved onto the sheet for this one occasion.
   A target point runs along it; the pen is a point mass on a damped spring chasing that target. The
   pen's own path, not the plan, is what leaves ink, so corners are cut when the hand hurries,
   overshot when the spring is loose, and dwelt on when it is slow.

   Time here is measured in pixels of target travel (the target moves at speed 1), which makes a
   letter's form depend only on the hand's manner (lag, damping, how much it slows for corners) and
   not on how fast the clock is running. The page decides how much of this time passes per frame. */
(function () {
'use strict';
const W = window.WRITN, D = window.DUCTUS, clamp = W.clamp, lerp = W.lerp;
const AIR = 0, LAND = 1, INK = 2, LIFT = 3;
D.PHASE = { AIR, LAND, INK, LIFT };

function seg(pts, closed, minor, S) {
  const n = pts.length, s = { n, x: new Float32Array(n), y: new Float32Array(n), r: new Float32Array(n), cum: new Float32Array(n), corner: new Float32Array(n), closed, minor, len: 0, dot: false };
  for (let i = 0; i < n; i++) { s.x[i] = pts[i][0]; s.y[i] = pts[i][1]; s.r[i] = pts[i][2]; if (i) s.cum[i] = s.cum[i - 1] + Math.hypot(s.x[i] - s.x[i - 1], s.y[i] - s.y[i - 1]); }
  s.len = s.cum[n - 1]; s.dot = s.len < 0.07 * S;
  for (let i = 3; i < n - 3; i++) {             // how much of a corner this point is: the target slows for it
    const ax = s.x[i] - s.x[i - 3], ay = s.y[i] - s.y[i - 3], bx = s.x[i + 3] - s.x[i], by = s.y[i + 3] - s.y[i];
    s.corner[i] = clamp((Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) - 0.3) / 1.0, 0, 1);
  }
  return s;
}
D.seg = seg;

/* The core's skeleton drops arms that hide inside a heavy stroke's own thickness: the crossbar of a
   bold t, a stubby serif. Written from the skeleton alone, an Impact t would come out as an l. So:
   stamp the skeleton at its measured width, look for parts of the letter that the stamp misses, and
   give each a short stroke of its own from the skeleton out to its tip. Two stubs leaving the same
   place in opposite directions are one crossbar. */
const mended = new WeakMap();
D.strokesOf = function (g) {
  let out = mended.get(g); if (out) return out;
  out = g.strokes.slice(); mended.set(g, out);
  const N = W.CELL, EM = W.EM, sdf = g.sdf, cov = new Uint8Array(N * N), sk = [];
  for (const s of g.strokes) for (const p of s.pts) {
    const cx = p[0] * EM + W.OX - 0.5, cy = p[1] * EM + W.OY - 0.5, r = p[2] * EM + 1.3, r2 = r * r; sk.push(cx, cy);
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(N - 1, Math.ceil(cy + r)); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(N - 1, Math.ceil(cx + r)); x++) if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r2) cov[y * N + x] = 1;
  }
  if (!sk.length) return out;
  const seen = new Uint8Array(N * N), stubs = [];
  for (let i0 = 0; i0 < N * N; i0++) {
    if (seen[i0] || cov[i0] || sdf[i0] >= -0.004) continue;
    const comp = [], stack = [i0]; seen[i0] = 1;
    while (stack.length) { const i = stack.pop(); comp.push(i); for (const j of [i - 1, i + 1, i - N, i + N]) if (j >= 0 && j < N * N && !seen[j] && !cov[j] && sdf[j] < -0.004) { seen[j] = 1; stack.push(j); } }
    if (comp.length < 10) continue;
    // the tip: the missed pixels furthest from the skeleton; the root: the skeleton point nearest them
    let far = -1, fx = 0, fy = 0, ax = 0, ay = 0;
    for (const i of comp) { const x = i % N, y = (i / N) | 0; let best = 1e9, bx = 0, by = 0; for (let k = 0; k < sk.length; k += 2) { const d = (sk[k] - x) * (sk[k] - x) + (sk[k + 1] - y) * (sk[k + 1] - y); if (d < best) { best = d; bx = sk[k]; by = sk[k + 1]; } } if (best > far) { far = best; fx = x; fy = y; ax = bx; ay = by; } }
    far = Math.sqrt(far); let tx = 0, ty = 0, tn = 0;
    for (const i of comp) { const x = i % N, y = (i / N) | 0; if (Math.hypot(x - fx, y - fy) < 3.2) { tx += x; ty += y; tn++; } }
    tx /= tn; ty /= tn;
    const ra = -g.sample((ax + 0.5 - W.OX) / EM, (ay + 0.5 - W.OY) / EM) * EM;
    // a square corner beyond a round cap is not an arm; a flat stub at mid-height (the bar of a t or f) is, even a short one
    const bar = Math.abs(tx - ax) > 1.5 * Math.abs(ty - ay) && ty > (g.bbox.y0 + 0.12) * EM + W.OY && ty < (g.bbox.y1 - 0.12) * EM + W.OY;
    if (far - ra < (bar ? 0.25 * ra + 1 : 0.6 * ra + 1.6)) continue;
    stubs.push({ ax, ay, tx, ty, len: Math.hypot(tx - ax, ty - ay) });
  }
  const line = (x0, y0, x1, y1) => { const l = Math.hypot(x1 - x0, y1 - y0), n = Math.max(2, Math.ceil(l / 1.6)), pts = []; for (let i = 0; i <= n; i++) { const x = (lerp(x0, x1, i / n) + 0.5 - W.OX) / EM, y = (lerp(y0, y1, i / n) + 0.5 - W.OY) / EM; pts.push([x, y, Math.max(0.01, -g.sample(x, y))]); } return pts; };
  const used = new Set();
  stubs.forEach((a, i) => {
    if (used.has(i)) return; used.add(i);
    let pts = null;
    stubs.forEach((b, j) => {
      if (pts || used.has(j) || Math.hypot(a.ax - b.ax, a.ay - b.ay) > 0.5 * (a.len + b.len)) return;
      if (((a.tx - a.ax) * (b.tx - b.ax) + (a.ty - a.ay) * (b.ty - b.ay)) / (a.len * b.len || 1) > -0.7) return;
      used.add(j); const [l, r] = a.tx < b.tx ? [a, b] : [b, a]; pts = line(l.tx, l.ty, l.ax, l.ay).concat(line(r.ax, r.ay, r.tx, r.ty).slice(1));
    });
    if (!pts) pts = a.tx + a.ty * 0.5 < a.ax + a.ay * 0.5 ? line(a.tx, a.ty, a.ax, a.ay) : line(a.ax, a.ay, a.tx, a.ty);
    let len = 0; for (let k = 1; k < pts.length; k++) len += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    out.push({ pts, closed: false, len, minor: false, mend: true });
  });
  return out;
};

/* L: { g, x, y, S, sx, sy, shear, rot, warp, seed, lift }.  o: { outline, skipMinor, relax, bend(x,y)->[x,y] }
   outline: trace the letter's contour instead of its skeleton (a hairline point sketching a heavy letter).
   skipMinor / relax: the hurried hand drops serifs and stubs and rounds what is left. */
D.buildPlan = function (L, o) {
  o = o || {};
  const g = L.g, S = L.S, wn = W.noise((L.seed & 0xffff) + 1), amp = L.warp || 0, cs = Math.cos(L.rot || 0), sn = Math.sin(L.rot || 0), cx = g.adv * 0.5, cy = -0.28;
  const map = p => {
    let x = p[0] + amp * wn(p[0] * 2.1, p[1] * 2.1, 1), y = p[1] + amp * wn(p[0] * 2.1, p[1] * 2.1, 9);
    x = x * L.sx - y * L.sy * L.shear; y = y * L.sy;
    if (o.bend) [x, y] = o.bend(x, y);
    const dx = x - cx, dy = y - cy;
    return [L.x + (cx + dx * cs - dy * sn) * S, L.y + (cy + dx * sn + dy * cs) * S, p[2] * S * Math.sqrt(L.sx * L.sy)];
  };
  let list;
  if (o.outline) list = g.contours.filter(c => c.length > 10).sort((a, b) => b.length - a.length).map(c => ({ pts: W.resample(c, 0.022, true).map(p => [p[0], p[1], 0.008]), closed: true, minor: false }));
  else {
    // the hurried hand drops serif feet and heads: short flat arms at the very top or bottom of the letter.
    // (Not every arm the core calls minor: on a heavy face that includes ascenders and the bar of a t.)
    const all = D.strokesOf(g), bb = g.bbox, foot = s => { const a = s.pts[0], z = s.pts[s.pts.length - 1], y = (a[1] + z[1]) / 2; return s.minor && Math.abs(z[0] - a[0]) > Math.abs(z[1] - a[1]) && (y > bb.y1 - 0.1 || y < bb.y0 + 0.1); };
    list = o.skipMinor ? all.filter(s => !foot(s)) : all; if (!list.length) list = all;
  }
  const segs = [];
  for (const s of list) {
    let pts = s.pts;
    for (let it = 0; it < (o.relax || 0) && pts.length > 4; it++) pts = pts.map((p, i) => { if (!s.closed && (i === 0 || i === pts.length - 1)) return p; const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4, p[2]]; });
    if (s.closed && pts.length > 4) pts = pts.concat(pts.slice(0, 4));     // a loop is closed by running a little past its start
    if ((s.minor || s.mend) && pts.length > 2 && s.len > 0.03) {             // a hand makes more of a crossbar than a heavy face does
      const tip = pts[0][2] < pts[pts.length - 1][2] ? 0 : pts.length - 1, q = pts[tip], p = pts[tip ? tip - 2 : 2], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, k = Math.min(0.075, s.len * 0.8) / l;
      const ext = [q[0] + (q[0] - p[0]) * k, q[1] + (q[1] - p[1]) * k, q[2]]; pts = tip ? pts.concat([ext]) : [ext].concat(pts);
    }
    if (!s.closed && !o.outline && pts.length > 3) for (const tip of [0, pts.length - 1]) {
      // a round cap cannot reach the corners of a heavy square terminal, so a fat free end runs a little long
      const q = pts[tip], p = pts[tip ? tip - 2 : 2], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[0] - p[0]) / l, uy = (q[1] - p[1]) / l;
      if (q[2] > 0.045 && g.sample(q[0] + ux * (q[2] + 0.02), q[1] + uy * (q[2] + 0.02)) > 0) { const e = [q[0] + ux * q[2] * 0.3, q[1] + uy * q[2] * 0.3, q[2]]; pts = tip ? pts.concat([e]) : [e].concat(pts); }
    }
    segs.push(seg(pts.map(map), s.closed, s.minor, S));
  }
  return { segs };
};

D.Pen = () => ({ x: 0, y: 0, vx: 0, vy: 0, p: 0, th: 0, tx: 0, ty: 0, t: 0, load: 1 });

/* index + fraction of arc length s along a polyline, remembering where it was last time */
function locate(sg, s, run) { let i = run.hint; const c = sg.cum; while (i < sg.n - 2 && c[i + 1] < s) i++; run.hint = i; const d = c[i + 1] - c[i]; return d > 0 ? clamp((s - c[i]) / d, 0, 1) : 0; }

/* Move on to the next stroke: invent the way there. The path leaves in the direction the pen is
   already travelling and arrives along the stroke's own first direction, so the pen is moving the
   right way when it lands. Whether this passage is in the air or on the paper is only a matter of
   pressure (run.level): a join is a lift that did not happen. */
function next(pen, run) {
  const L = run.L, segs = L.plan.segs, P = L.dyn;
  if (++run.si >= segs.length) { run.done = true; return; }
  const sg = segs[run.si]; run.s = 0; run.hint = 0; run.wait = 0; run.rel = false;
  run.level = run.si === 0 ? run.join : P.drag;
  const dx = sg.x[0] - pen.x, dy = sg.y[0] - pen.y, dist = Math.hypot(dx, dy);
  if (dist < P.tol) { run.phase = LAND; run.air = null; return; }
  let ux = dx / dist, uy = dy / dist; const sp = Math.hypot(pen.vx, pen.vy);
  if (sp > 0.2) { ux = lerp(ux, pen.vx / sp, 0.6); uy = lerp(uy, pen.vy / sp, 0.6); const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l; }
  const j = Math.min(sg.n - 1, 5); let ex = sg.x[j] - sg.x[0], ey = sg.y[j] - sg.y[0]; const el = Math.hypot(ex, ey);
  if (el > 1e-3 && !sg.dot) { ex /= el; ey /= el; } else { ex = dx / dist; ey = dy / dist; }
  const m = Math.min(dist * 0.36, L.S * 0.8), c0x = pen.x + ux * m, c0y = pen.y + uy * m, c1x = sg.x[0] - ex * m, c1y = sg.y[0] - ey * m, pts = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; pts.push([a * pen.x + b * c0x + c * c1x + d * sg.x[0], a * pen.y + b * c0y + c * c1y + d * sg.y[0], 0]); }
  run.air = seg(pts, false, false, 1);
  run.airK = (run.level > 0 ? 1.3 : 2.6) * Math.max(1, run.air.len / (1.5 * L.S));
  run.phase = AIR;
}

D.startLetter = function (pen, L, joinInk) {
  const run = { L, si: -1, phase: AIR, s: 0, hint: 0, wait: 0, rel: false, air: null, airK: 1, level: 0, join: joinInk || 0, contact: false, lx: 0, ly: 0, done: false, tn: W.noise((L.seed & 0xfffff) + 3) };
  next(pen, run); return run;
};
/* 0..1: how much of the letter the target has covered */
D.progress = function (run) {
  const segs = run.L.plan.segs; if (run.done || !segs.length) return 1;
  const sg = segs[run.si], f = run.phase === INK ? run.s / (sg.len || 1) : run.phase === LIFT ? 1 : 0;
  return (run.si + f) / segs.length;
};

D.step = function (pen, run, dt) {
  const L = run.L, P = L.dyn, sg = L.plan.segs[run.si], tool = L.ink.tool, F = L.force;
  let tx, ty, r, pT = 0, join = false;
  const far = Math.hypot(pen.tx - pen.x, pen.ty - pen.y);
  if (run.phase === AIR) {
    const a = run.air, u = clamp(run.s / a.len, 0, 1);
    run.s += dt * run.airK * lerp(0.22 + 1.5 * Math.sin(Math.PI * u), 1, P.hot);
    const f = locate(a, run.s, run), i = run.hint;
    tx = lerp(a.x[i], a.x[i + 1], f); ty = lerp(a.y[i], a.y[i + 1], f); r = L.joinR; pT = F * run.level; join = true;
    if (run.s >= a.len) { run.phase = LAND; run.wait = 0; run.s = 0; run.hint = 0; }
  } else if (run.phase === LAND) {              // the target waits on the stroke's start for the pen to arrive and press
    tx = sg.x[0]; ty = sg.y[0]; r = sg.r[0]; run.wait += dt;
    const d = Math.hypot(tx - pen.x, ty - pen.y);
    if (d < P.tol * 2.5) pT = F; else { pT = F * run.level; join = true; r = L.joinR; }
    if ((d < P.tol && pen.p > F * Math.max(0.5 * P.hold, 0.3)) || run.wait > P.lag * 9) run.phase = INK;   // even in a hurry, some ink before moving off
  } else if (run.phase === INK) {
    const f = locate(sg, run.s, run), i = run.hint;
    tx = lerp(sg.x[i], sg.x[i + 1], f); ty = lerp(sg.y[i], sg.y[i + 1], f); r = lerp(sg.r[i], sg.r[i + 1], f);
    // slow for corners; never run away from a pen that has fallen behind
    run.s += dt * (1 - P.cslow * lerp(sg.corner[i], sg.corner[i + 1], f)) * clamp(1.8 - far / (3 * P.lag), 0.25, 1);
    const sp = Math.hypot(pen.vx, pen.vy);
    pT = F * (1 + 0.25 * (sp > 0.05 ? pen.vy / sp : 0));                   // downstrokes bear down, upstrokes ease off
    if (tool.skip > 0.02 && run.tn(pen.t * 0.17, 33) > 1 - tool.skip * (0.4 + 0.2 * clamp(sp, 0, 1))) pT = 0;   // the point hops
    if (run.s >= sg.len) { run.phase = LIFT; run.wait = 0; run.rel = false; }
  } else {                                      // LIFT: finish the stroke, then let go
    const e = sg.n - 1; tx = sg.x[e]; ty = sg.y[e]; r = sg.r[e]; run.wait += dt;
    const d = Math.hypot(tx - pen.x, ty - pen.y), last = run.si === L.plan.segs.length - 1;
    if (e > 1 && !sg.dot && P.hold < 1) {       // the hurried hand aims a little past the end, so its lag does not eat the stroke
      const ex = sg.x[e] - sg.x[e - 2], ey = sg.y[e] - sg.y[e - 2], el = Math.hypot(ex, ey) || 1, k = P.lag * 1.2 * (1 - P.hold);
      tx += ex / el * k; ty += ey / el * k;
    }
    if (!run.rel) {
      pT = F * (sg.dot ? 1.15 : 1);
      // the careful hand arrives; the hurried one comes close enough (or short strokes would be eaten whole by its lag)
      if ((d < P.tol * (3 - 2 * P.hold) || run.wait > P.lag * (3 + 5 * P.hold)) && (!sg.dot || pen.p > 0.8 * F || run.wait > P.lag * 14)) { run.rel = true; run.wait = 0; }
    }
    if (run.rel) {
      if (last && P.hot > 0.2 && !sg.dot && e > 1 && sg.len > 0.3 * L.S) {  // the hurried hand flicks out of its last stroke (not out of a crossbar)
        const ex = sg.x[e] - sg.x[e - 2], ey = sg.y[e] - sg.y[e - 2], el = Math.hypot(ex, ey) || 1, k = P.hot * Math.min(run.wait * 0.8, P.taper * 1.6);
        tx += ex / el * k; ty += ey / el * k;
      }
      if (pen.p < 0.2 * F || run.wait > P.taper * 2.4 * Math.max(P.hold, last ? 0.6 : 0.5)) next(pen, run);   // long enough to finish the stroke as it lifts
    }
  }
  pen.tx = tx; pen.ty = ty;
  // the spring
  const om = 1 / P.lag;
  pen.vx += (om * om * (tx + P.trem * run.tn(pen.t * 0.04, 1.7) - pen.x) - 2 * P.zeta * om * pen.vx) * dt;
  pen.vy += (om * om * (ty + P.trem * run.tn(pen.t * 0.04, 9.2) - pen.y) - 2 * P.zeta * om * pen.vy) * dt;
  pen.x += pen.vx * dt; pen.y += pen.vy * dt; pen.t += dt;
  const sp = Math.hypot(pen.vx, pen.vy), spn = clamp(sp / 1.5, 0, 1);
  if (sp > 0.05) pen.th = Math.atan2(pen.vy, pen.vx);
  pen.p += (pT - pen.p) * Math.min(1, dt / P.taper);
  // ink (a dot has no direction: there the nib is pressed flat, at its widest)
  const w = D.penWidth(tool, L.style, r / L.S, sg.dot && run.phase !== AIR ? L.style.nib : pen.th, pen.p, pen.p / F, spn, join) * L.S, tr = L.ink.tr;
  if (w > P.minW) {
    const moved = Math.hypot(pen.x - run.lx, pen.y - run.ly);
    if (!run.contact) { tr.add(pen.x, pen.y, w, 0, true); run.contact = true; run.lx = pen.x; run.ly = pen.y; }
    else if (moved >= P.emit) {
      tr.add(pen.x, pen.y, w, tool.dry * clamp((1 - pen.load) * 0.85 + spn * 0.4 - 0.25, 0, 0.82), false);
      pen.load = Math.max(0, pen.load - moved / (L.S * 7.5)); run.lx = pen.x; run.ly = pen.y;
    } else tr.swell(w, tool.wet * w * 0.045 * dt, sg.dot ? w : w * (1 + 0.65 * tool.wet) + 0.25 * tool.wet);   // a dot stays the size it is
  } else run.contact = false;
};
})();
