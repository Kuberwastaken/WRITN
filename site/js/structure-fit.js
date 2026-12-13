/* Fit a common deformation to independently positioned letter examples.
   Coordinates in em. A positive distance is inside the ink. */
(() => {
  'use strict';
  const N = 64, step = 1.5 / N, clip = 0.2;
  const cache = new WeakMap();
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function median(values, fallback) {
    if (!values.length) return fallback;
    values.sort((a, b) => a - b);
    return (values[(values.length - 1) >> 1] + values[values.length >> 1]) / 2;
  }

  // Both exterior and interior boundaries matter, including disconnected marks.
  function describe(f) {
    if (!f || f.length !== N * N) return null;
    const edge = [];
    let mass = 0, sx = 0, sy = 0, xx = 0, xy = 0, yy = 0, top = 0;
    for (let i = 0; i < f.length; i++) {
      const v = f[i];
      if (!Number.isFinite(v)) return null;
      const col = i % N, row = i >> 6;
      const x = (col + 0.5) * step, y = (row + 0.5) * step - 1;
      if (v > 0) {
        mass++; sx += x; sy += y;
        xx += x * x; xy += x * y; yy += y * y;
        top = Math.max(top, -y);
      }
      if (col < N - 1 && (v > 0) !== (f[i + 1] > 0)) edge.push(x + step * v / (v - f[i + 1]), y);
      if (row < N - 1 && (v > 0) !== (f[i + N] > 0)) edge.push(x, y + step * v / (v - f[i + N]));
    }
    if (mass < 3 || edge.length < 8) return null;
    const x = sx / mass, y = sy / mass;
    const tilt = (x * y - xy / mass) / Math.max(0.002, yy / mass - y * y);
    const span = Math.sqrt(Math.max(0.0005, xx / mass - x * x));
    const radius = mass * step * 2 / edge.length;
    const size = Math.min(80, edge.length / 2), points = new Float32Array(size * 2);
    for (let i = 0; i < size; i++) {
      const j = 2 * Math.floor((i + 0.5) * edge.length / (2 * size));
      points[2 * i] = edge[j]; points[2 * i + 1] = edge[j + 1];
    }
    return { f, x, y, tilt, span, top, radius, points };
  }
  function prior(f) {
    if (!f) return null;
    if (!cache.has(f)) cache.set(f, describe(f));
    return cache.get(f);
  }

  // Four shared parameters plus a nuisance horizontal position per occurrence.
  function start(pairs) {
    const body = pairs.filter(p => p.s.top > 0.28 && p.t.top > 0.28);
    const h = clamp(median(body.map(p => p.t.top / p.s.top), 1), 0.83, 1.18);
    const w = clamp(median(body.map(p => p.t.span / p.s.span), 1), 0.74, 1.32);
    const slant = clamp(median(body.map(p => p.t.tilt - p.s.tilt * w / h), 0), -0.3, 0.3);
    const r = median(pairs.map(p => p.s.radius), 0.02);
    const low = Math.max(-0.01, -0.32 * r);
    const weight = median(body.map(p => p.t.radius - p.s.radius * Math.sqrt(w * h)), 0);
    return { v: [w, h, slant, clamp(weight, low, 0.02)], low };
  }

  // Project source crossings into the sample and read its signed distance and
  // spatial derivative with the same bilinear interpolation. Reverse projection
  // penalises missing bowls and strokes that a one-way comparison could miss.
  function compare(p, v, reverse, normal) {
    const [w, h, slant, weight] = v;
    const { s, t, offset } = p;
    const points = reverse ? t.points : s.points, f = reverse ? s.f : t.f;
    const scale = reverse ? Math.sqrt(w * h) : 1;
    const jac = new Float64Array(6);
    let loss = 0;
    for (let k = 0; k < points.length; k += 2) {
      const px = points[k], py = points[k + 1];
      const y = py < 0 ? (reverse ? py / h : py * h) : py;
      const x = reverse ? s.x + (px - t.x - offset + slant * (py - t.y)) / w :
        t.x + offset + (px - s.x) * w - slant * (y - t.y);
      const u = clamp(x / step - 0.5, 0, 62.999), r = clamp((y + 1) / step - 0.5, 0, 62.999);
      const i = (r | 0) * N + (u | 0), a = u % 1, b = r % 1;
      const up = f[i] + a * (f[i + 1] - f[i]), down = f[i + N] + a * (f[i + N + 1] - f[i + N]);
      const d = (up + b * (down - up)) * clip * scale + (reverse ? weight : -weight);
      const robust = 1 / (1 + (d / 0.043) ** 2);
      loss += 1 - robust;
      if (!normal) continue;
      const dx = ((1 - b) * (f[i + 1] - f[i]) + b * (f[i + N + 1] - f[i + N])) * clip / step;
      const dy = (down - up) * clip / step;
      jac[0] = dx * (px - s.x);
      jac[1] = (dy - slant * dx) * Math.min(0, py);
      jac[2] = -dx * (y - t.y);
      jac[3] = -1;
      jac[4] = dx;
      jac[5] = -d;
      const q = robust * 2 / points.length;
      for (let j = 0; j < 5; j++) {
        const z = q * jac[j];
        for (let l = j; l < 6; l++) normal[6 * j + l] += z * jac[l];
      }
    }
    return 2 * loss / points.length;
  }

  function cost(fit) {
    const [w, h, slant, weight] = fit.v;
    let sum = 0;
    for (const p of fit.pairs) {
      const residual = (compare(p, fit.v, false) + compare(p, fit.v, true)) / 2;
      sum += p.trust * Math.min(0.62, residual);
    }
    const change = 0.33 * (w - 1) ** 2 + 0.6 * (h - 1) ** 2 + 0.21 * slant ** 2 + 66 * weight ** 2;
    return (sum + 0.6 * (fit.total - fit.covered)) / fit.total + change;
  }

  function refine(fit) {
    const m = new Float64Array(20);
    const prior = [0.00032, 0.0008, 0.00024, 0.082];
    const n = fit.covered, regularity = n * (0.45 + 1.2 / n);
    for (let j = 0; j < 4; j++) {
      m[5 * j + j] = prior[j] * regularity;
      m[5 * j + 4] = -prior[j] * regularity * (fit.v[j] - (j < 2 ? 1 : 0));
    }
    for (const p of fit.pairs) {
      const g = p.g || (p.g = new Float64Array(30));
      g.fill(0);
      const trust = p.trust / (1 + 3 * compare(p, fit.v, false, g));
      // Eliminate the individual horizontal translation by Schur complement.
      g[28] += 0.014;
      g[29] -= p.offset * 0.014;
      for (let j = 0; j < 4; j++) {
        const c = g[6 * j + 4] / g[28];
        for (let k = j; k < 4; k++) m[5 * j + k] += trust * (g[6 * j + k] - c * g[6 * k + 4]);
        m[5 * j + 4] += trust * (g[6 * j + 5] - c * g[29]);
      }
    }
    // The regularised normal equations are symmetric positive definite.
    for (let j = 0; j < 4; j++) for (let k = 0; k < j; k++) m[5 * j + k] = m[5 * k + j];
    for (let j = 0; j < 4; j++) {
      const pivot = m[5 * j + j];
      for (let k = j; k <= 4; k++) m[5 * j + k] /= pivot;
      for (let i = 0; i < 4; i++) if (i !== j) {
        const c = m[5 * i + j];
        for (let k = j; k <= 4; k++) m[5 * i + k] -= c * m[5 * j + k];
      }
    }
    const bounds = [[0.72, 1.38], [0.82, 1.18], [-0.34, 0.34], [fit.low, 0.02]];
    const change = fit.v.map((v, j) => clamp(v + 0.88 * m[5 * j + 4], ...bounds[j]) - v);
    for (const p of fit.pairs) {
      let dx = 0.88 * p.g[29];
      for (let j = 0; j < 4; j++) dx -= change[j] * p.g[6 * j + 4];
      p.offset = clamp(p.offset + dx / p.g[28], -0.14, 0.14);
    }
    fit.v = fit.v.map((v, j) => v + change[j]);
  }

  function train(samples, bank) {
    const seen = samples.map(({ ch, field, sure }) => ({
      ch, t: describe(field), trust: Number.isFinite(sure) ? clamp(Math.sqrt(Math.max(0, sure)), 0.15, 1) : 1
    })).filter(a => a.t);
    if (!seen.length) return null;
    const counts = new Map();
    for (const { ch } of seen) counts.set(ch, (counts.get(ch) || 0) + 1);
    let total = 0;
    for (const a of seen) { a.trust /= counts.get(a.ch); total += a.trust; }
    const fits = [];
    for (const { id, fields } of bank) {
      const pairs = seen.map(a => ({ ...a, s: prior(fields[a.ch]), offset: 0 })).filter(p => p.s);
      if (!pairs.length) continue;
      const fit = { id, pairs, total, covered: pairs.reduce((n, p) => n + p.trust, 0), ...start(pairs) };
      fit.cost = cost(fit); fits.push(fit);
    }
    fits.sort((a, b) => a.cost - b.cost);
    let best = null;
    for (const fit of fits.slice(0, 6)) {
      for (let iteration = 0; iteration <= 5; iteration++) {
        if (iteration) { refine(fit); fit.cost = cost(fit); }
        if (!best || fit.cost < best.cost) best = { id: fit.id, cost: fit.cost, v: fit.v };
      }
    }
    if (!best) return null;
    const [width, height, slant, weight] = best.v;
    return { id: best.id, width, height, slant, weight, score: clamp(1 - best.cost, 0, 1) };
  }

  window.WritnFit = { train };
})();
