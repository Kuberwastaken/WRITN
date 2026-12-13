/* Optional bridge from a locally trained .writn to the stroke compositor.
   Keep the model off the network until a saved typeface is actually selected. */
(() => {
  'use strict';
  const root = new URL('../', document.currentScript.src);
  function script(file) {
    return new Promise((resolve, reject) => {
      const tag = document.createElement('script');
      tag.src = new URL(file, root);
      tag.onload = resolve;
      tag.onerror = () => reject(new Error('Couldn’t load the lettering engine.'));
      document.head.append(tag);
    });
  }
  let pending;
  async function load() {
    if (!window.tf) await script('vendor/tf.min.js');
    await Promise.all([
      window.WRITN || script('matter/shared/writn-core.js'),
      window.WritnModel || script('js/model.js'),
      window.WritnFile || script('js/hand.js')
    ]);
    return window.WritnApp ? window.WritnApp.model() : window.WritnModel.load(new URL('model/', root).href);
  }

  // The neural field is positive inside. The Matter skeletonizer works in
  // negative-inside em distances on a denser grid. Sample at pixel centers.
  function skeleton({ ch, field, adv }) {
    const { EM, CELL, OX, OY, Glyph } = window.WRITN;
    const { N, SPAN, X0, Y0, CLIP } = window.WritnModel;
    const sdf = new Float32Array(CELL * CELL).fill(CLIP);
    for (let j = 0; j < CELL; j++) {
      const y = ((j + .5 - OY) / EM - Y0) / SPAN * N - .5;
      if (y < 0 || y >= N - 1) continue;
      const iy = Math.floor(y), b = y - iy;
      for (let i = 0; i < CELL; i++) {
        const x = ((i + .5 - OX) / EM - X0) / SPAN * N - .5;
        if (x < 0 || x >= N - 1) continue;
        const ix = Math.floor(x), a = x - ix, k = iy * N + ix;
        const u = field[k] * (1 - a) + field[k + 1] * a;
        const v = field[k + N] * (1 - a) + field[k + N + 1] * a;
        sdf[j * CELL + i] = -CLIP * ((1 - b) * u + b * v);
      }
    }
    // The zero crossing sometimes erases a fine upstroke from an inferred
    // character. Find the smallest outward offset which restores continuity
    // before thinning. Leave dots, punctuation and intentionally split marks alone.
    if (/[a-hk-zA-Z0-9]/.test(ch)) {
      const mask = new Uint8Array(sdf.length), stack = new Int32Array(sdf.length);
      for (const offset of [0, .006, .012, .018, .024]) {
        let total=0, largest=0;
        for(let i=0;i<mask.length;i++) total+=(mask[i]=Number(sdf[i]<offset));
        for(let i=0;i<mask.length;i++) if(mask[i]){
          let n=1, count=0;
          stack[0]=i; mask[i]=0;
          while(n){
            const at=stack[--n]; count++;
            for(let d=-1;d<=1;d++)for(let k=-1;k<=1;k++){
              const j=at+d*CELL+k;
              if(mask[j]){mask[j]=0;stack[n++]=j;}
            }
          }
          largest=Math.max(largest,count);
        }
        if((total && largest>=total*.98) || offset===.024){
          if(offset)for(let i=0;i<sdf.length;i++)sdf[i]-=offset;
          break;
        }
      }
    }
    const { strokes } = new Glyph(ch, sdf, adv);
    // Prune tiny terminal branches. Preserve isolated dots in punctuation and i/j.
    const keep = strokes.filter(s => s.len > .04 || (!s.minor && /[^a-hk-zA-Z0-9]/.test(ch)));
    return keep.length ? keep : strokes;
  }

  const median = (values, fallback) => values.length ? values.sort((a,b) => a-b)[values.length >> 1] : fallback;

  function centerlines(records) {
    // One shared origin and scale for the whole alphabet preserves x-height,
    // descenders and natural variation in how strokes meet the baseline.
    const tops = [], bottoms = [];
    for (const {ch, strokes} of records) {
      if (!/[BEFHIKLMNRTZ]/.test(ch)) continue;
      const ys = strokes.flatMap(s => s.pts.map(p => p[1]));
      if (!ys.length) continue;
      tops.push(Math.min(...ys));
      bottoms.push(Math.max(...ys));
    }
    const top = median(tops, -.7), base = median(bottoms, 0);
    const scale = 100 / Math.max(.42, base - top);
    const custom = Object.create(null);
    for (const {ch, strokes} of records) {
      if (!strokes.length) continue;
      const radii = [];
      let left = Infinity, right = -Infinity;
      for (const s of strokes) for (const [x, , r] of s.pts) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        radii.push(r);
      }
      const lines = strokes.map(s => {
        const points = s.pts.map(([x, y]) => [(x - left) * scale, (y - top) * scale]);
        if (s.closed) points.push(points[0]);
        const line = window.WRITN.resample(points, 1.35, false);
        if (line.length < 2) line.push([line[0][0], line[0][1] + 1.35]);
        return line;
      });
      const pressure = Math.max(.65, Math.min(1, .52 + 4.5 * median(radii, .04)));
      custom[ch] = { w: Math.max(1, (right - left) * scale), pressure, lines };
    }
    return custom;
  }

  window.WritnLearned = async function (id) {
    const text = await window.WritnLibrary.read(id);
    if (!text) throw new Error('This typeface isn’t saved in this browser.');
    pending ||= load().catch(error => { pending = null; throw error; });
    const model = await pending, hand = window.WritnFile.open(model, text);
    try {
      // Apply learned shape axes only. The selected material replaces the
      // knobs and contours that are painted after decoding in Teach.
      const dials = JSON.parse(text).preview?.dials;
      const zs = hand.zs.map(z => z.slice());
      for (const [key, axis] of Object.entries(model.info.axes)) {
        const v = dials?.[key];
        if (Number.isFinite(v)) for (const z of zs) for (let i = 0; i < z.length; i++) {
          z[i] += Math.max(-2.5, Math.min(2.5, v)) * axis.v[i];
        }
      }
      const fields = await model.write(Array.from(model.chars, ch => ({ ch, z: zs })), hand);
      const records = [];
      let last = performance.now();
      for (const g of fields) {
        if(hand.traces?.[g.ch]){
          const shape=window.WRITN.glyphFromDrawing(g.ch,g.adv,ctx=>{
            const k=window.WRITN.EM/1000;
            ctx.translate(window.WRITN.OX+4,window.WRITN.OY);ctx.scale(k,k);
            ctx.fill(new Path2D(hand.traces[g.ch]),'evenodd');
          });
          if(shape.strokes.length){records.push({ch:g.ch,strokes:shape.strokes});continue;}
        }
        records.push({ ch: g.ch, strokes: skeleton(g) });
        if (performance.now() - last > 15) {
          await new Promise(resolve => setTimeout(resolve, 0));
          last = performance.now();
        }
      }
      return centerlines(records);
    } finally { hand.dispose(); }
  };
})();
