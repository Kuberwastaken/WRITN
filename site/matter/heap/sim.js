/* HEAP · sim.js
   Position-based soft bodies. Per substep: move, pull every body toward the best-fit pose of its
   rest shape (shape matching: rotation plus a share of pure squash and shear), inflate if the page
   is under pressure, then push particle circles of different bodies apart through a spatial hash.
   Settled bodies sleep and act as fixed until something moving touches them. */
(function () {
'use strict';
const H = HEAP;
const SUB = H.SUB = 4;                               // substeps per 1/60 s
const G = 3000 / (60 * SUB) / (60 * SUB);            // gravity, px per substep squared
const CS = 22;
const STICK = 0.12;                                  // px per substep                                       // hash cell, px
const world = H.world = {
  bodies: [], links: [], W: 800, H: 600, pad: 28, time: 0,
  press: 0,            // 0 heap .. 1 page under full pressure
  tilt: 0,             // gravity direction, rad from straight down
  floor: true, grab: null, events: [], pressMoving: false, sleepV: 0,           // bumped whenever the set of sleeping bodies changes (the renderer caches them)
  puff: 1, puffNow: 1, pa: 0.14, pp: 0.025, pressed: 0.57, firm: 0.95, crush: 1, fill: 0, gx: 0, gy: 1
};

let CAP = 16384, GX = new Float32Array(CAP), GY = new Float32Array(CAP), GVX = new Float32Array(CAP), GVY = new Float32Array(CAP), GB = new Int16Array(CAP), GL = new Int16Array(CAP), GT = new Uint8Array(CAP);
let occ = new Uint8Array(1), cellStart = new Int32Array(1), cellFill = new Int32Array(1), items = new Int32Array(CAP * 4);

H.wake = function (b) { if (b.asleep) { b.asleep = false; b.path = null; world.sleepV++; } b.still = 0; b.zx = b.cx; b.zy = b.cy; b.za = b.ang; };
H.wakeAll = function () { for (const b of world.bodies) H.wake(b); };
/* Wake what stands on or beside a region (something there has moved or gone). */
H.wakeOver = function (x0, x1, y1, m) { for (const b of world.bodies) if (b.asleep && b.maxx > x0 - m && b.minx < x1 + m && b.miny < y1 + m) H.wake(b); };
H.shift = function (b, dx, dy) { const x = b.x, y = b.y; for (let i = 0; i < b.n; i++) { x[i] += dx; y[i] += dy; } };
/* A kick: change velocity, not position. v in px per substep. */
H.kick = function (b, vx, vy, spin) {
  H.wake(b); const sp = spin || 0;
  for (let i = 0; i < b.n; i++) { b.px[i] -= vx - sp * (b.y[i] - b.cy); b.py[i] -= vy + sp * (b.x[i] - b.cx); }
};

/* ---------- move ---------- */
function integrate(b, gx, gy) {
  const n = b.n, x = b.x, y = b.y, px = b.px, py = b.py, held = b.sup > 0, heap = held && world.press < 0.05;      // under pressure bodies must be free to rise
  let cx = 0, cy = 0, vx = 0, vy = 0;
  for (let i = 0; i < n; i++) { cx += x[i]; cy += y[i]; vx += x[i] - px[i]; vy += y[i] - py[i]; }
  cx /= n; cy /= n; vx /= n; vy /= n;
  let L = 0, I = 0;
  for (let i = 0; i < n; i++) { const rx = x[i] - cx, ry = y[i] - cy; L += rx * (y[i] - py[i] - vy) - ry * (x[i] - px[i] - vx); I += rx * rx + ry * ry; }
  // The body's motion is split into its rigid part (v0, om0) and the rest, which is wobble. The
  // rigid part is what the rules below act on; wobble is damped separately from flight.
  const vx0 = vx, vy0 = vy, om0 = I > 0 ? L / I : 0;
  let om = om0 * (b.right > 0.4 ? (held ? 0.8 : 0.9) : 0.99);
  if (heap) {
    // Landings are dead: a body resting on something does not spring back off it.
    const up = -(vx * world.gx + vy * world.gy);
    if (up > 0) { vx += world.gx * up * 0.45; vy += world.gy * up * 0.45; }
    // Stiction: held up and barely moving, it stays put (being lifted by something springing back
    // below is not sticking). Without this a pile of soft bodies never stops creeping.
    if (vx * vx + vy * vy < STICK * STICK && om * om * I / n < STICK * STICK) {
      const lift = -(vx * world.gx + vy * world.gy);
      if (lift > 0) { vx = -world.gx * lift; vy = -world.gy * lift; } else { vx = 0; vy = 0; }
      om = 0;
    }
  }
  const keep = 1 - (held ? Math.max(b.kd, 0.34) : b.kd), air = 1 - b.drag, vmax = b.r * 0.85, vmax2 = vmax * vmax;
  const fl = b.flut ? b.flut * Math.sin(world.time * 5 + b.phase) : 0, up = b.float;
  const ax = gx * (1 - up) + fl, ay = gy * (1 - up * 2.1);
  for (let i = 0; i < n; i++) {
    const rx = x[i] - cx, ry = y[i] - cy;
    let ux = (vx - om * ry + (x[i] - px[i] - vx0 + om0 * ry) * keep) * air + ax, uy = (vy + om * rx + (y[i] - py[i] - vy0 - om0 * rx) * keep) * air + ay;
    const s2 = ux * ux + uy * uy;
    if (s2 > vmax2) { const k = vmax / Math.sqrt(s2); ux *= k; uy *= k; }
    px[i] = x[i]; py[i] = y[i]; x[i] += ux; y[i] += uy;
  }
}

/* ---------- shape matching ---------- */
function match(b, press) {
  const n = b.n, x = b.x, y = b.y, qx = b.qx, qy = b.qy, kx = b.s * b.gx, ky = b.s * b.gy;
  let cx = 0, cy = 0; for (let i = 0; i < n; i++) { cx += x[i]; cy += y[i]; } cx /= n; cy /= n;
  // The rest shape is not always centred on its own particles (mid-morph it is not), so everything
  // below is taken about its mean; otherwise matching would drag the whole body sideways.
  const mx = b.mqx * kx, my = b.mqy * ky;
  let a = 0, bb = 0, c = 0, d = 0, e = 0, f = 0, h = 0;
  for (let i = 0; i < n; i++) { const rx = qx[i] * kx - mx, ry = qy[i] * ky - my, dx = x[i] - cx, dy = y[i] - cy; a += dx * rx; bb += dx * ry; c += dy * rx; d += dy * ry; e += rx * rx; f += rx * ry; h += ry * ry; }
  const ang = Math.atan2(c - bb, a + d), co = Math.cos(ang), si = Math.sin(ang);
  let A11 = co, A12 = -si, A21 = si, A22 = co, beta = b.beta, sxm = 1, sym = 1, hard = 1;
  b.fa = co; b.fb = -si; b.fc = si; b.fd = co;          // the pose the body is actually in (best affine fit), for the field frame
  const det0 = e * h - f * f;
  if (det0 > 1e-6) {
    const i0 = 1 / det0; A11 = (a * h - bb * f) * i0; A12 = (bb * e - a * f) * i0; A21 = (c * h - d * f) * i0; A22 = (d * e - c * f) * i0;
    const det = A11 * A22 - A12 * A21;
    if (det < 0.08) beta = 0;
    else {
      b.fa = A11; b.fb = A12; b.fc = A21; b.fd = A22;
      sxm = co * A11 + si * A21; sym = -si * A12 + co * A22;       // stretch along the body's own axes
      const nrm = Math.pow(det, -0.5 * (1 - press));               // a heap keeps its area; pressure frees it
      A11 *= nrm; A12 *= nrm; A21 *= nrm; A22 *= nrm;
      const dd = A11 * A22 - A12 * A21, m = (A11 * A11 + A12 * A12 + A21 * A21 + A22 * A22) / (2 * dd), ratio = m + Math.sqrt(Math.max(0, m * m - 1)), lim = b.stretch * b.stretch;
      if (ratio > lim) { beta *= (lim - 1) / (ratio - 1); hard = Math.min(8, 1 + 16 * (ratio / lim - 1)); }      // squash only so far, then stiffen
    }
  }
  const T11 = beta * A11 + (1 - beta) * co, T12 = beta * A12 - (1 - beta) * si, T21 = beta * A21 + (1 - beta) * si, T22 = beta * A22 + (1 - beta) * co;
  // Bodies are weighted to stand: past a free lean a spring turns them back (their spin is damped
  // to match, in integrate), so a letter that lands badly gets up again and a pile stays readable.
  let da = 0;
  // A body that has stopped moving stops trying.
  if (b.right > 0 && !b.hang) { const off = ang - (b.lean || 0), lean = Math.abs(off) - 0.12, tired = b.still > 20 ? 0 : 1 - b.still / 20; if (lean > 0) da = -Math.sign(off) * Math.min(lean, 1.2) * 0.011 * b.right * tired; }
  const al = b.alpha + (Math.min(b.alpha, world.pa) - b.alpha) * press;
  // The pull back to shape is capped per substep (b.snap, in particle radii): bodies recover like
  // rubber, not like a mousetrap, and a wedged pile does not shake itself apart.
  const cap = Math.max(0.35, b.r * Math.min(0.75, b.snap * hard)), cap2 = cap * cap;
  for (let i = 0; i < n; i++) {
    const rx = qx[i] * kx - mx, ry = qy[i] * ky - my, dx = x[i] - cx, dy = y[i] - cy;
    let ux = al * (cx + T11 * rx + T12 * ry - x[i]), uy = al * (cy + T21 * rx + T22 * ry - y[i]);
    const m2 = ux * ux + uy * uy; if (m2 > cap2) { const k = cap / Math.sqrt(m2); ux *= k; uy *= k; }
    x[i] += ux - da * dy; y[i] += uy + da * dx;
  }
  b.cx = cx; b.cy = cy; b.ang = ang; b.ta = T11; b.tb = T12; b.tc = T21; b.td = T22; H.frame(b);
  // Bodies yield. Squeezed for long enough, the rest shape takes up the squash by changing its
  // proportions (never its area), so a wedged letter stays wedged without pushing back for ever and
  // a pile can come to rest. Under pressure the same rule is given far more rope, which is what lets
  // a letter be pulled long or wide to fit the room it finds. Size is not the body's to choose:
  // world.puff is one scale for the whole page (see H.step), so no letter can eat its neighbours.
  const am = 1.22 + 1.5 * press, kc = 0.004 + 0.03 * press;
  let asp = b.asp * (1 + kc * Math.max(-0.4, Math.min(0.4, sxm - sym)));
  if (press < 0.999) asp += (1 - asp) * 0.0009 * (1 - press) * (1 - press);
  b.asp = asp = asp > am ? am : asp < 1 / am ? 1 / am : asp;
  const q = Math.sqrt(asp), k = world.puffNow * (press > 0.02 ? 1 + (b.pf - 1) * press : 1); b.gx = k * q; b.gy = k / q;
}

/* Pressure: every outline particle is pushed away from its own ink, so letters swell, their
   notches close to slits (self-collision keeps a hairline) and counters shrink. */
function inflate(b, press) {
  const x = b.x, y = b.y, prev = b.prev, next = b.next, P = press * b.r * world.pp;
  for (let i = 0; i < b.n; i++) {
    const tx = x[next[i]] - x[prev[i]], ty = y[next[i]] - y[prev[i]], l = Math.hypot(tx, ty); if (l < 1e-4) continue;
    const k = (b.hole[b.ring[i]] ? 0.3 : 1) * P / l;
    x[i] += ty * k * b.sgn; y[i] -= tx * k * b.sgn;
  }
}

/* ---------- collisions ---------- */
/* Hot loop: everything it reads is in flat typed arrays (G* per particle, B* per body). */
let BR = new Float32Array(512), BW = new Float32Array(512), BF = new Float32Array(512), BS = new Uint8Array(512), BU = new Uint8Array(512);
function collide() {
  const bodies = world.bodies, nb = bodies.length, selfOn = world.press > 0.02 && nb < 90;
  if (nb > BR.length) { const m = nb * 2; BR = new Float32Array(m); BW = new Float32Array(m); BF = new Float32Array(m); BS = new Uint8Array(m); BU = new Uint8Array(m); }
  let n = 0;
  for (let bi = 0; bi < nb; bi++) {
    const b = bodies[bi]; if (b.fly) { b.o = -1; continue; }
    if (n + b.n > CAP) { CAP *= 2; const g = (A, T) => { const B = new T(CAP); B.set(A); return B; }; GX = g(GX, Float32Array); GY = g(GY, Float32Array); GVX = g(GVX, Float32Array); GVY = g(GVY, Float32Array); GB = g(GB, Int16Array); GL = g(GL, Int16Array); GT = new Uint8Array(CAP); }
    b.o = n; BR[bi] = b.r; BW[bi] = b.w; BF[bi] = b.fric; BS[bi] = b.asleep ? 1 : 0; BU[bi] = 0;
    const x = b.x, y = b.y, px = b.px, py = b.py, cl = b.dense ? b.ca : b.cl;
    for (let c = 0; c < cl.length; c++, n++) { const i = cl[c]; GX[n] = x[i]; GY[n] = y[i]; GVX[n] = x[i] - px[i]; GVY[n] = y[i] - py[i]; GB[n] = bi; GL[n] = i; GT[n] = 0; }
  }
  const ox = -140, oy = -760, cols = ((world.W + 280) / CS | 0) + 1, rows = ((world.H + 900) / CS | 0) + 1, nc = cols * rows, inv = 1 / CS, cmx = cols - 1, cmy = rows - 1;
  if (cellStart.length < nc + 1) { cellStart = new Int32Array(nc + 1); cellFill = new Int32Array(nc + 1); }
  cellStart.fill(0, 0, nc + 1);
  // Each particle is filed once, in the cell of its centre; a query looks as far as the two radii reach.
  let rmax = 0;
  for (let bi = 0; bi < nb; bi++) if (bodies[bi].o >= 0 && BR[bi] > rmax) rmax = BR[bi];
  for (let p = 0; p < n; p++) {
    let cx = (GX[p] - ox) * inv | 0, cy = (GY[p] - oy) * inv | 0; cx = cx < 0 ? 0 : cx > cmx ? cmx : cx; cy = cy < 0 ? 0 : cy > cmy ? cmy : cy;
    cellStart[cy * cols + cx + 1]++;
  }
  for (let c = 0; c < nc; c++) cellStart[c + 1] += cellStart[c];
  if (n > items.length) items = new Int32Array(n * 2);
  cellFill.set(cellStart.subarray(0, nc + 1));
  for (let p = 0; p < n; p++) {
    let cx = (GX[p] - ox) * inv | 0, cy = (GY[p] - oy) * inv | 0; cx = cx < 0 ? 0 : cx > cmx ? cmx : cx; cy = cy < 0 ? 0 : cy > cmy ? cmy : cy;
    items[cellFill[cy * cols + cx]++] = p;
  }
  for (let bi = 0; bi < nb; bi++) {
    const b = bodies[bi]; if (b.asleep || b.o < 0) continue;
    const ri = BR[bi], wi = BW[bi], fi = BF[bi], o = b.o, moving = b.mv > 2, reach = ri + rmax;
    let hit = b.hit, touch = b.touch;
    const cl = b.dense ? b.ca : b.cl;
    for (let c = 0, cn = cl.length; c < cn; c++) {
      const p = o + c, i = cl[c], xp = GX[p], yp = GY[p];
      let x0 = (xp - reach - ox) * inv | 0, x1 = (xp + reach - ox) * inv | 0, y0 = (yp - reach - oy) * inv | 0, y1 = (yp + reach - oy) * inv | 0;
      if (x0 < 0) x0 = 0; if (x1 > cmx) x1 = cmx; if (y0 < 0) y0 = 0; if (y1 > cmy) y1 = cmy;
      for (let cy = y0; cy <= y1; cy++) for (let k = cellStart[cy * cols + x0], ke = cellStart[cy * cols + x1 + 1]; k < ke; k++) {
        const j = items[k], bj = GB[j];
        if (bj === bi) {                // a body against itself: only under pressure, only where the rest shape is apart
          if (!selfOn || j <= p) continue;
          const lj = GL[j]; if (b.ring[i] === b.ring[lj] && (b.next[i] === lj || b.prev[i] === lj || b.next[b.next[i]] === lj || b.prev[b.prev[i]] === lj)) continue;
          const dx = GX[p] - GX[j], dy = GY[p] - GY[j], d2 = dx * dx + dy * dy; if (d2 >= 4 * ri * ri || d2 < 1e-8) continue;
          const qx = (b.qx[i] - b.qx[lj]) * b.s * b.gx, qy = (b.qy[i] - b.qy[lj]) * b.s * b.gy, lim = Math.min(2 * ri, Math.sqrt(qx * qx + qy * qy) * 0.8), d = Math.sqrt(d2);
          if (d >= lim) continue;
          const m = (lim - d) * 0.25 / d; GX[p] += dx * m; GY[p] += dy * m; GX[j] -= dx * m; GY[j] -= dy * m;
          continue;
        }
        const awake = BS[bj] === 0; if (awake && j < p) continue;
        const rr = ri + BR[bj], dx = GX[p] - GX[j], dy = GY[p] - GY[j], d2 = dx * dx + dy * dy; if (d2 >= rr * rr || d2 < 1e-8) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, pen = rr - d; GT[p] = 1; GT[j] = 1;
        const closing = (GVX[j] - GVX[p]) * nx + (GVY[j] - GVY[p]) * ny;
        let share = 1;
        if (awake) { share = wi / (wi + BW[bj]); share = share < 0.2 ? 0.2 : share > 0.8 ? 0.8 : share; }      // heavy wins, but a pile of light bodies can still hold it up
        else if (moving) bodies[bj].wake = true;        // only something really travelling wakes a sleeper
        // Overlap is undone by moving the particles, with no velocity gained from it (no popping);
        // only the speed at which the pair was closing is taken away, shared by mass.
        const mi = pen * share, mj = pen * (1 - share), lift = nx * world.gx + ny * world.gy;       // which of the two is being held up
        if (lift < -0.45) BU[bi] = 1; else if (lift > 0.45) BU[bj] = 1;
        GX[p] += nx * mi; GY[p] += ny * mi;
        if (awake) { GX[j] -= nx * mj; GY[j] -= ny * mj; }
        let grip = (fi + BF[bj]) * (0.8 * pen + 0.02);
        if (closing > 0) {
          grip += (fi + BF[bj]) * 1.5 * closing;
          GVX[p] += nx * closing * share; GVY[p] += ny * closing * share;
          if (awake) { GVX[j] -= nx * closing * (1 - share); GVY[j] -= ny * closing * (1 - share); }
        }
        // friction: sliding is resisted in proportion to how hard the pair is pressed together
        {
          const vt = -(GVX[p] - GVX[j]) * ny + (GVY[p] - GVY[j]) * nx, ft = vt > grip ? grip : vt < -grip ? -grip : vt;
          GVX[p] += ny * ft * share; GVY[p] -= nx * ft * share;
          if (awake) { GVX[j] -= ny * ft * (1 - share); GVY[j] += nx * ft * (1 - share); }
        }
        if (closing > 0) {
          const hi = closing * (awake ? 1 - share : 1); if (hi > hit) hit = hi; if (closing > touch) touch = closing;
          if (awake) { const B = bodies[bj]; if (closing * share > B.hit) B.hit = closing * share; if (closing > B.touch) B.touch = closing; }
        } else if (touch === 0) touch = 1e-6;
      }
    }
    b.hit = hit > b.hit ? hit : b.hit; b.touch = touch > b.touch ? touch : b.touch;
  }
  for (let bi = 0; bi < nb; bi++) {
    const b = bodies[bi]; if (b.asleep || b.o < 0) continue;
    if (BU[bi]) b.sup = 2;
    const x = b.x, y = b.y, px = b.px, py = b.py, o = b.o, cl = b.dense ? b.ca : b.cl, ddx = b.ddx, ddy = b.ddy, dvx = b.dvx, dvy = b.dvy; let moved = false;
    for (let c = 0; c < cl.length; c++) {
      const i = cl[c], q = o + c, dx = GX[q] - x[i], dy = GY[q] - y[i], ex = GX[q] - GVX[q] - px[i], ey = GY[q] - GVY[q] - py[i];
      ddx[i] = dx; ddy[i] = dy; dvx[i] = ex; dvy[i] = ey; b.tn += GT[q];
      if (dx !== 0 || dy !== 0 || ex !== 0 || ey !== 0) { x[i] += dx; y[i] += dy; px[i] += ex; py[i] += ey; moved = true; }
    }
    if (moved && cl.length < b.n) {      // particles without a circle follow the two beside them
      const iz = b.isCol, pv = b.prev, nx = b.next;
      for (let i = 0; i < b.n; i++) if (!iz[i]) { const u = pv[i], v = nx[i]; x[i] += (ddx[u] + ddx[v]) * 0.5; y[i] += (ddy[u] + ddy[v]) * 0.5; px[i] += (dvx[u] + dvx[v]) * 0.5; py[i] += (dvy[u] + dvy[v]) * 0.5; }
    }
  }
}

/* The rings are hollow, and only every other particle has a circle: a body forced through another's
   outline would stay inside it. The lettering's signed distance field, carried in each body's fitted
   frame, knows inside from outside exactly, so every particle is kept a little more than half its
   radius clear of any other body's ink, however it got there. What overlap is left prints as a
   hairline of overprint. */
function field(B, qx, qy) {
  const it = B.inst, v = qy / it.sy, u = (qx + it.shear * v) / it.sx;
  let f = B.sdf.sample(u + B.gcx, v + B.gcy);
  if (B.cuts) for (let k = 0; k < B.cuts.length; k++) { const c = B.cuts[k], d = -c.sg * (c.nx * qx + c.ny * qy - c.d); if (d > f) f = d; }
  return f;
}
function guard(A) {
  const bodies = world.bodies, x = A.x, y = A.y, px = A.px, py = A.py, h = 0.02, N = WRITN.CELL, lim = N - 2, rA = A.r, keep = 0.55 * rA;
  for (let k = 0; k < bodies.length; k++) {
    const B = bodies[k];
    if (B === A || B.fly || !B.sdf || A.maxx < B.minx || A.minx > B.maxx || A.maxy < B.miny || A.miny > B.maxy) continue;
    const x0 = B.minx, x1 = B.maxx, y0 = B.miny, y1 = B.maxy, cx = B.cx, cy = B.cy, F = B.sdf.sdf, slow = !!B.cuts;
    const m11 = B.m11, m12 = B.m12, m21 = B.m21, m22 = B.m22, t1 = B.t1, t2 = B.t2;
    let share = 1; if (!B.asleep) { share = A.w / (A.w + B.w); share = share < 0.2 ? 0.2 : share > 0.8 ? 0.8 : share; }
    let sx = 0, sy = 0, cnt = 0;
    for (let i = 0; i < A.n; i++) {
      if (x[i] < x0 || x[i] > x1 || y[i] < y0 || y[i] > y1) continue;
      const dx = x[i] - cx, dy = y[i] - cy;
      let nx, ny, depth;
      if (slow) {             // a shard: the field is the letter's, cut by the lines it broke along
        const qx = B.i11 * dx + B.i12 * dy + B.qox + B.mqx, qy = B.i21 * dx + B.i22 * dy + B.qoy + B.mqy, f = field(B, qx, qy); if (f >= 0.06) continue;
        const gx = field(B, qx + h, qy) - field(B, qx - h, qy), gy = field(B, qx, qy + h) - field(B, qx, qy - h);
        nx = B.i11 * gx + B.i21 * gy; ny = B.i12 * gx + B.i22 * gy; const len = Math.hypot(nx, ny); if (len < 1e-9) continue;
        depth = -f * 2 * h / len; nx /= len; ny /= len;
      } else {                // bilinear read of the glyph's field and its slope
        const X = m11 * dx + m12 * dy + t1, Y = m21 * dx + m22 * dy + t2; if (X < 0 || Y < 0 || X >= lim || Y >= lim) continue;
        const u = X | 0, v = Y | 0, fx = X - u, fy = Y - v, q = v * N + u, a = F[q], b = F[q + 1], c = F[q + N], d = F[q + N + 1];
        const f = (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy; if (f >= 0.06) continue;
        const gx = (b - a) * (1 - fy) + (d - c) * fy, gy = (c - a) * (1 - fx) + (d - b) * fx;
        nx = m11 * gx + m21 * gy; ny = m12 * gx + m22 * gy; const len = Math.sqrt(nx * nx + ny * ny); if (len < 1e-9) continue;
        depth = -f / len; nx /= len; ny /= len;
      }
      const need = depth + keep; if (need <= 0) continue;                 // depth is negative outside the ink
      const dist = Math.min(need, 0.6 * rA) * share, vn = (x[i] - px[i]) * nx + (y[i] - py[i]) * ny;
      if (vn < 0) { px[i] += nx * vn; py[i] += ny * vn; }                 // and it stops heading in
      nx *= dist; ny *= dist;
      x[i] += nx; y[i] += ny; px[i] += nx; py[i] += ny; sx += nx; sy += ny; cnt++;
    }
    if (cnt) {
      if (B.asleep) { if (cnt > 2 && A.mv > 2) B.wake = true; }
      else { const q = (1 - share) / share / cnt, ux = -sx * q, uy = -sy * q, X = B.x, Yb = B.y, PX = B.px, PY = B.py; for (let i = 0; i < B.n; i++) { X[i] += ux; Yb[i] += uy; PX[i] += ux; PY[i] += uy; } }
    }
  }
}

function walls(b) {
  const r = b.r, L = world.pad + r, R = world.W - world.pad - r, F = world.H - world.pad - r, T = world.pad + r, x = b.x, y = b.y, px = b.px, py = b.py;
  const floor = world.floor && !b.falling, lid = world.press > 0.05 ? world.press : b.float > 0 ? 1 : 0;
  for (let i = 0; i < b.n; i++) {
    if (floor && y[i] > F) b.tn += b.dense ? 1 : 0.5;
    if (x[i] < L) { x[i] = L; py[i] += (y[i] - py[i]) * 0.3; } else if (x[i] > R) { x[i] = R; py[i] += (y[i] - py[i]) * 0.3; }
    if (x[i] <= L || x[i] >= R || y[i] <= T && lid) b.tn += b.dense ? 1 : 0.5;
    if (floor && y[i] > F) {      // the floor grips: a particle pressed onto it does not slide unless shoved harder than it is pressed
      const v = y[i] - py[i], grip = b.fric * (4 * (y[i] - F) + 0.06), vt = x[i] - px[i]; if (v > b.touch) b.touch = v; if (v * 0.6 > b.hit) b.hit = v * 0.6;
      y[i] = F; px[i] += vt > grip ? grip : vt < -grip ? -grip : vt; b.sup = 2;
    }
    else if (lid && y[i] < T) { y[i] += Math.min((T - y[i]) * 0.4 * lid, r * 0.6); px[i] += (x[i] - px[i]) * 0.2; }
  }
}

/* A word is a chain: neighbours are roped together, kept in reading order, and their baselines are
   sprung level, so a word lands as a raft that bridges the gaps below it. These are gentle, a couple
   of g at most, and overdamped (they move a body without giving it speed), so a word still sags,
   tips and leans, and a settled word stops pulling. Only a real yank (a dragged letter, a kick)
   pulls with momentum. */
function nudge(b, dx, dy) { const x = b.x, y = b.y, px = b.px, py = b.py; for (let i = 0; i < b.n; i++) { x[i] += dx; y[i] += dy; px[i] += dx; py[i] += dy; } }
function links() {
  const ls = world.links;
  for (let k = ls.length - 1; k >= 0; k--) {
    const l = ls[k], a = l.a, b = l.b;
    if (a.dead || b.dead) { ls.splice(k, 1); continue; }
    if (a.fly || b.fly || b.fresh && !l.on) continue;
    l.on = true;
    if (a.asleep && b.asleep) continue;
    const L = a.hw * a.s * a.gx + b.hw * b.s * b.gx + (a.r + b.r) * 0.8, dx = b.cx - a.cx, dy = b.cy - a.cy, d = Math.hypot(dx, dy) || 1;
    let sa = b.mass / (a.mass + b.mass); sa = sa < 0.1 ? 0.1 : sa > 0.9 ? 0.9 : sa;
    const st = Math.max(a.asleep ? 0 : a.still, b.asleep ? 0 : b.still), tired = st > 20 ? 0 : 1 - st / 20, over = d - L * 1.1;
    let ax = 0, ay = 0;                // movement wanted of a toward b; b gets the opposite
    if (over > L * 0.35 && (a.mv > 0.6 && !a.asleep || b.mv > 0.6 && !b.asleep)) {      // yanked: both come along
      const m = Math.min(over * 0.012, 0.16) / d;
      if (a.asleep) H.wake(a); if (b.asleep) H.wake(b);
      H.shift(a, dx * m * sa, dy * m * sa); H.shift(b, -dx * m * (1 - sa), -dy * m * (1 - sa));
    } else if (over > 0) { const m = Math.min(over * 0.012, 0.12) * tired / d; ax += dx * m; ay += dy * m; }
    {
      if (world.press < 0.4 && !a.shard && !b.shard && !a.hang && !b.hang) {
        const ey = b.cy - (b.gcy * b.inst.sy + b.qoy) * b.s * b.gy - a.cy + (a.gcy * a.inst.sy + a.qoy) * a.s * a.gy;
        ay += (ey > 0 ? Math.min(ey * 0.02, 0.12) : Math.max(ey * 0.02, -0.12)) * tired;
      }
      if (dx < L * 0.5) ax -= Math.min((L * 0.5 - dx) * 0.012, dx < 0 ? 0.3 : 0.1) * (dx < 0 ? 1 : tired);      // out of order: firmly back
    }
    if (ax !== 0 || ay !== 0) { if (!a.asleep) nudge(a, ax * sa, ay * sa); if (!b.asleep) nudge(b, -ax * (1 - sa), -ay * (1 - sa)); }
  }
}

function hang(b) {
  const h = b.hang, i = b.top, dx = h.ax - b.x[i], dy = h.ay - b.y[i], d = Math.hypot(dx, dy);
  if (d <= h.len) return;
  const k = (1 - h.len / d);
  H.shift(b, dx * k * 0.6, dy * k * 0.6); b.x[i] += dx * k * 0.4; b.y[i] += dy * k * 0.4;
}

function drag() {
  const g = world.grab, b = g.b, w = g.w; if (b.dead || w.length !== b.n) { world.grab = null; return; }
  H.wake(b);
  let sx = 0, sy = 0, sw = 0; for (let i = 0; i < b.n; i++) { sx += b.x[i] * w[i]; sy += b.y[i] * w[i]; sw += w[i]; }
  const dx = (g.tx - sx / sw) * 0.22, dy = (g.ty - sy / sw) * 0.22;
  for (let i = 0; i < b.n; i++) { b.x[i] += dx * w[i]; b.y[i] += dy * w[i]; }
}

/* ---------- one frame ---------- */
H.step = function () {
  const bodies = world.bodies, press = world.press;
  world.time += 1 / 60;
  for (let k = bodies.length - 1; k >= 0; k--) {
    const b = bodies[k];
    if (b.dying) { b.sT = 0; b.s *= 0.8; H.wake(b); if (b.s < 4) b.dead = true; }
    else if (Math.abs(b.sT - b.s) > 0.05) { b.s += (b.sT - b.s) * 0.16; H.wake(b); }
    if (b.cy > world.H + 500 || b.cy !== b.cy) b.dead = true;
    if (b.dead) { bodies.splice(k, 1); if (b.asleep) world.sleepV++; if (world.grab && world.grab.b === b) world.grab = null; continue; }
    if (b.mt >= 0) { H.morphStep(b, 1 / 54); H.wake(b); }
    b.r = Math.max(1.3, H.PEN * b.s * Math.sqrt(b.gx * b.gy));
    b.mass = b.density * b.area0 * b.s * b.s; b.w = b.n / b.mass;
    b.hit = 0; b.touch = 0;
    // A body pulled long under pressure needs a circle on every particle; tf is the share of its outline in contact.
    if (press > 0.02) { b.dense = Math.max(b.asp, 1 / b.asp) > 1.7; b.tf = b.tn / ((b.dense ? b.n : b.cl.length) * b.outer * SUB); } else { b.dense = false; b.pf = 1; }
    b.tn = 0;
    if (b.fly) {              // a word hopping to the next row: carried, not simulated
      const f = b.fly, dx = (f.x - b.cx) * 0.2, dy = (f.y - b.cy) * 0.2;
      H.shift(b, dx, dy); for (let i = 0; i < b.n; i++) { b.px[i] = b.x[i]; b.py[i] = b.y[i] - 2; } b.cx += dx; b.cy += dy;
      if (Math.abs(f.x - b.cx) + Math.abs(f.y - b.cy) < 14) b.fly = null;
    }
  }
  // Pressure: one scale for the whole page (so no letter can eat its neighbours), raised while parts
  // of the sheet are still bare and eased off as soon as the bodies are being crushed rather than
  // moved. Bare sheet is measured on a coarse grid of the cells that hold any outline particle;
  // crush is how much area the bodies have lost against their rest shapes. Each body may then take a
  // little more or less than its share: it grows while much of its outline touches nothing, and
  // gives way when it is hemmed in on all sides.
  if (press > 0.02) {
    const GC = 30, cols = Math.ceil((world.W - 2 * world.pad) / GC), rows = Math.ceil((world.H - 2 * world.pad) / GC);
    if (occ.length < cols * rows) occ = new Uint8Array(cols * rows);
    occ.fill(0, 0, cols * rows);
    let now = 0, rest = 0;
    for (const b of bodies) {
      if (b.fly || b.dying || b.falling) continue;
      let a = 0; const x = b.x, y = b.y, nx = b.next;
      for (let i = 0; i < b.n; i++) {
        const j = nx[i]; a += x[i] * y[j] - x[j] * y[i];
        const cx = (x[i] - world.pad) / GC | 0, cy = (y[i] - world.pad) / GC | 0; if (cx >= 0 && cy >= 0 && cx < cols && cy < rows) occ[cy * cols + cx] = 1;
      }
      now += Math.abs(a) * 0.5; rest += b.area0 * b.s * b.s * b.gx * b.gy;
      b.pf = Math.max(0.8, Math.min(1.3, b.pf * (1 + 0.004 * press * (b.tf < 0.3 ? 1 : b.tf > 0.55 ? -1.5 : 0))));
    }
    let seen = 0; for (let i = 0; i < cols * rows; i++) seen += occ[i];
    const cover = seen / (cols * rows), crush = rest > 0 ? now / rest : 1;
    world.fill = cover;
    world.crush = crush;
    const d = crush < world.firm ? (crush - world.firm) * 2 : Math.min(0.3, Math.max(-0.1, world.pressed - cover)) * Math.min(1, (crush - world.firm) / 0.05);
    if (Math.abs(d) > 0.015) world.puff = Math.max(1, Math.min(9, world.puff * (1 + 0.03 * press * d)));      // a dead band, so a filled page can come to rest
  } else world.puff = 1;
  const pe = press * press * (3 - 2 * press); world.puffNow = 1 + (world.puff - 1) * pe;
  const gm = (1 - press) * (1 - press) * 0.985 + 0.015, gx = Math.sin(world.tilt) * G * gm, gy = Math.cos(world.tilt) * G * gm;
  world.gx = Math.sin(world.tilt); world.gy = Math.cos(world.tilt);
  for (let s = 0; s < SUB; s++) {
    for (let k = 0; k < bodies.length; k++) {
      const b = bodies[k]; if (b.asleep || b.fly) continue;
      if (b.sup > 0) b.sup--;
      if (b.falling) integrate(b, 0, G); else integrate(b, gx, gy);
    }
    for (let k = 0; k < bodies.length; k++) {
      const b = bodies[k]; if (b.asleep || b.fly) continue;
      match(b, press); if (press > 0.02) inflate(b, press);
    }
    collide();
    for (let k = 0; k < bodies.length; k++) { const b = bodies[k]; if (b.asleep || b.fly) continue; H.bounds(b); if (s === SUB - 1 || s === 1 && b.mv > 4) guard(b); walls(b); if (b.hang) hang(b); }
    links();
    if (world.grab) drag();
  }
  for (let k = 0; k < bodies.length; k++) {
    const b = bodies[k];
    if (b.wake) { b.wake = false; H.wake(b); }
    if (b.asleep) continue;
    H.bounds(b);
    if (b.fresh && b.touch > 0 && !b.fly) { b.fresh = false; world.events.push({ type: 'land', b, speed: b.touch }); }
    // Sleep is judged by whether the body has actually gone anywhere, not by how hard it is pressed:
    // a wedged pile is full of stress that never dies down, and it is perfectly still.
    b.mv = Math.abs(b.cx - b.lx) + Math.abs(b.cy - b.ly); b.lx = b.cx; b.ly = b.cy;
    const gone = Math.abs(b.cx - b.zx) + Math.abs(b.cy - b.zy) + Math.abs(b.ang - b.za) * b.hh * b.s;
    const calm = gone < 3.5 && !b.fly && !b.dying && b.mt < 0 && !b.float && !world.pressMoving && !(world.grab && world.grab.b === b);
    if (calm) b.still++; else { b.still = 0; b.zx = b.cx; b.zy = b.cy; b.za = b.ang; }
    // ...and a body that has only shuffled on the spot for over a second is put to sleep anyway.
    if (++b.age % 75 === 0) { if (calm && Math.abs(b.cx - b.ax0) + Math.abs(b.cy - b.ay0) < 9) b.still = 99; b.ax0 = b.cx; b.ay0 = b.cy; }
    if (b.still > 30) { b.asleep = true; world.sleepV++; for (let i = 0; i < b.n; i++) { b.px[i] = b.x[i]; b.py[i] = b.y[i]; } }
  }
};
})();
