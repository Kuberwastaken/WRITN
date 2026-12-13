(async function () {
'use strict';
const A = window.WritnApp, $ = s => document.querySelector(s), Z = window.WritnModel.Z, load = $('#hero .load');
const cells = $('#cells'), which = $('#which'); const fill = c => { cells.innerHTML = ''; for (let i = 0; i < 18; i++) { const s = document.createElement('span'); s.textContent = c; cells.appendChild(s); } }; fill('e');
let model,hero;
const inactive=document.querySelectorAll('.tools,.caption,#more,#takeMap,#drawing .rig,#poster .write');
inactive.forEach(el=>el.inert=true);
try {
  model=await A.model();
  hero=A.writer($('#hero'),model,{breathe:.09,calm:true,pad:28,max:560,soft:.022});
} catch (error) {
  load.textContent='The lab could not start. '+error.message+' Check your connection and WebGL2 support, then reload.';
  return;
}
const css = (el, n) => getComputedStyle(el).getPropertyValue(n).trim(), fit2d = cv => { const d = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; cv.width = w * d; cv.height = h * d; const c = cv.getContext('2d'); c.scale(d, d); return [c, w, h]; };

const setText = (q, text) => { $(q).textContent = text; };
const { sd, mean, axes } = model.info;
const stops = ['Shrikhand', 'Playfair Display', 'Chango', 'Rye', 'UnifrakturCook', 'Bebas Neue', 'Space Mono', 'Pacifico', 'Permanent Marker'].map(n => model.place(n)).filter(Boolean);
const ruler = $('#ruler'), nums = $('#nums'), keys = new Map(), trail = [];
const firstPosition=.84;
const initial = stops[0].z.map((v,i)=>v*(1-firstPosition) + stops[1].z[i]*firstPosition);
let z=initial.slice(), source='First study', no=null, pos=firstPosition, sel=0, play=0, job=0, update;
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const note=message=>setText('#status',message);
const stopPlay=()=>{
  play=0;
  $('#play').setAttribute('aria-pressed','false');
  setText('#play','Scan');
};
function checkpoint() {
  trail.push({z:z.slice(),fx:{...knobs.values},pos,source,no});
  if (trail.length>40) trail.shift();
  $('#undo').disabled=false;
}
function release() {
  stopPlay();
  job++;
  if (no!=null) history.replaceState(null,'',location.pathname+location.search);
  no=null;
  setText('#no','');
  note('');
}
function edit() { checkpoint(); release(); }
function neutral() {
  for (const el of keys.values()) {
    el.value=0; el.sync();
    el.nextElementSibling.value='0.00';
  }
}
function show(label,snap=true) {
  source=label;
  setText('#source',label);
  hero.setHand(new window.WritnHand(z),{snap});
  drawControls();
  clearTimeout(update);
  update=setTimeout(variations,220);
}
function adopt(vector,label) {
  edit();
  neutral();
  pos=null;
  knobs.set();
  z=vector.slice();
  show(label,false);
  $('#studio').scrollIntoView();
}
function status() {
  const covered=points.covered, long=hero.text.replace(/\s/g,'').length>18;
  $('#points').disabled=covered||long;
  $('#points').setAttribute('aria-pressed',String(points.on&&!covered&&!long));
  setText('#hint',covered?'Clear ink effects to edit points on the letters.':long?'Use 18 letters or fewer to edit points.':points.on?'Drag a point on any letter to reshape the whole alphabet.':'Turn on points to pull the letters into shape.');
}
const knobs=new window.WritnKnobs($('#knobs'),hero,{
  touch:()=>{release();status();},
  turned:()=>{if (window.__points) status();}
});
const points=new window.WritnPoints($('#hero'),hero,model,{
  get:()=>z, start:()=>{edit();neutral();pos=null;},
  set:v=>{z=v;show('Point study');}
});
points.show(true);
$('#points').onclick=()=>{points.show(!points.on);status();};
$('#hero textarea').addEventListener('input',status);
$('#type').onclick=()=>{const field=$('#hero textarea');field.focus();field.select();};
$('#lines').onclick=e=>{
  hero.ink.lines=hero.ink.lines?0:1;
  e.currentTarget.setAttribute('aria-pressed',String(!!hero.ink.lines));
  hero.wake();
};
$('#clear').onclick=()=>{edit();knobs.set();};
$('#knobs').addEventListener('pointerdown',checkpoint);
$('#knobs').addEventListener('keydown',e=>{if (e.key!=='Tab') checkpoint();});
$('#plain').onclick=()=>{edit();neutral();knobs.set();pos=firstPosition;z=initial.slice();show('First study',false);};
$('#undo').onclick=()=>{
  release();neutral();
  const old=trail.pop();
  ({z,pos,no}=old);
  if(no!=null) number(no);
  knobs.set(old.fx);
  show(old.source,false);
  $('#undo').disabled=!trail.length;
};
$('#use').onclick=()=>{
  stopPlay();
  try {
    sessionStorage.setItem('writn.lab',JSON.stringify(Array.from(z)));
    sessionStorage.setItem('writn.lab.text',hero.text);
    location.assign('writer.html?lab=1');
  } catch { note('Your browser blocked storage. Save a .writn file instead.'); }
};
$('#save').onclick=async()=>{
  stopPlay();
  const hand=new window.WritnHand(z,{name:no!=null?'Study '+no:source});
  const json=await window.WritnFile.pack(model,hand);
  A.save(new Blob([json],{type:'application/json'}),'Study-'+(no??'lab')+'.writn');
};
$('#png').onclick=async()=>{
  stopPlay();
  while(hero.busy) await new Promise(requestAnimationFrame);
  A.save(await hero.picture(),'Study-'+(no??'lab')+'.png');
};

// The named axes displace the current 64-dimensional point directly.
// Moving one freezes the previous edit as a base for the next.
for(const [key,label] of Object.entries({weight:'Weight',width:'Width',slant:'Slant',contrast:'Contrast',ornament:'Ornament',hand:'Gesture'})) {
  const row=document.createElement('label');
  row.innerHTML='<span>'+label+'</span><input type="range" min="-2.5" max="2.5" value="0" step="0.05"><output>0.00</output>';
  $('#axes').append(row);
  const input=row.querySelector('input');
  keys.set(key,input);
  let from=0;
  input.addEventListener('pointerdown',edit);
  input.addEventListener('keydown',e=>{if(e.key!=='Tab') edit();});
  input.oninput=()=>{
    release();
    pos=null;
    const next=+input.value;
    z=z.map((v,i)=>v+(next-from)*axes[key].v[i]);
    from=next;
    input.nextElementSibling.value=next.toFixed(2);
    show('Shape study');
  };
  input.sync=()=>{from=+input.value;};
  input.ondblclick=()=>{input.value=0;input.oninput();};
}
const tabs=document.querySelectorAll('.tabs button');
tabs.forEach(tab=>tab.onclick=()=>{
  stopPlay();
  tabs.forEach(b=>{
    b.setAttribute('aria-pressed',String(tab===b));
    document.getElementById(b.getAttribute('aria-controls')).hidden=tab!==b;
  });
  drawControls();
});
function drawControls() {
  if ($('#mix').hidden) return;
  const [ctx,w,h]=fit2d(ruler.firstElementChild), X=x=>10+x*(w-20)/(stops.length-1);
  ctx.fillStyle=css(ruler,'--text');
  for(let j=0;j<=10*(stops.length-1);j++) ctx.fillRect(X(j/10),h-10,1,j%10?j%5?-9:-16:-26);
  if(pos!=null){ctx.fillStyle=css(ruler,'--ink');ctx.fillRect(X(pos)-1,5,3,h-10);}
  setText('#stop',pos==null?'Custom blend':source);
  ruler.setAttribute('aria-valuenow',String(pos??0));
  ruler.setAttribute('aria-valuetext',$('#stop').textContent);
  const [c,W,H]=fit2d(nums.firstElementChild), b=W/Z;
  c.fillStyle=css(nums,'--rule');
  c.fillRect(0,H/2,W,1);
  const value=i=>(z[i]-mean[i])/sd[i];
  const ink=css(nums,'--ink'),text=css(nums,'--text');
  for(let i=0;i<Z;i++){
    c.fillStyle=i===sel?ink:text;
    c.fillRect(Math.round(i*b),H/2,Math.max(1,b-1),-clamp(value(i),-3,3)*H/6);
  }
  nums.setAttribute('aria-valuenow',clamp(value(sel),-3,3).toFixed(2));
  nums.setAttribute('aria-valuetext','Coordinate '+(sel+1)+', '+value(sel).toFixed(2));
  setText('#num',(sel+1)+' / 64   '+value(sel).toFixed(2));
}
new ResizeObserver(drawControls).observe(ruler);
function slide(p) {
  neutral();
  pos=clamp(p,0,stops.length-1);
  const j=Math.min(stops.length-2,Math.floor(pos)),a=stops[j],b=stops[j+1],u=pos-j;
  z=a.z.map((v,i)=>v+(b.z[i]-v)*u);
  show(u<.01?a.n:u>.99?b.n:a.n+' × '+b.n+' ('+Math.round(u*100)+'%)');
}
function change(n) {
  neutral();
  pos=null;
  z[sel]=mean[sel]+clamp(n,-3,3)*sd[sel];
  show('Coordinate study');
}
function drag(el,fn) {
  el.onpointerdown=e=>{edit();el.setPointerCapture(e.pointerId);fn(e,true);};
  el.onpointermove=e=>{if(el.hasPointerCapture(e.pointerId))fn(e,false);};
}
drag(ruler,e=>{
  const r=ruler.getBoundingClientRect();
  slide((e.clientX-r.left-10)/(r.width-20)*(stops.length-1));
});
drag(nums,(e,first)=>{
  const r=nums.getBoundingClientRect();
  if(first) sel=clamp(Math.floor((e.clientX-r.left)*Z/r.width),0,Z-1);
  change(3-6*(e.clientY-r.top)/r.height);
});
ruler.onkeydown=e=>{
  const d={ArrowLeft:-.1,ArrowRight:.1,PageDown:-1,PageUp:1}[e.key];
  if(d){e.preventDefault();edit();slide((pos??0)+d);}
};
nums.onkeydown=e=>{
  if(!e.key.startsWith('Arrow')) return;
  e.preventDefault();
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    sel=clamp(sel+(e.key==='ArrowLeft'?-1:1),0,Z-1);
    drawControls();
  }else{
    edit();
    change((z[sel]-mean[sel])/sd[sel]+(e.key==='ArrowUp'?.1:-.1));
  }
};
$('#play').onclick=async()=>{
  if(play)return stopPlay();
  edit();
  const me=play=++job;
  $('#play').setAttribute('aria-pressed','true');
  setText('#play','Stop');
  let direction=1,last=performance.now();
  while(play===me){
    const now=performance.now(),p=(pos??0)+direction*Math.min(.1,(now-last)/1000)*.42;
    last=now;
    if(p>stops.length-1||p<0)direction*=-1;
    if(hero.seen)slide(p);
    do {await new Promise(requestAnimationFrame);} while(hero.busy&&play===me);
  }
};
const bold = model.places.filter(p => p.c === 'D'), PROOF = Array.from('writnaegsRSB'), cross = r => {
  const a = r.pick(bold), b = r.pick(r.chance(0.6) ? bold : model.places), t = r.range(0.15, 0.6), q = a.z.map((v, i) => v + (b.z[i] - v) * t); for (const k of ['weight', 'width', 'slant', 'contrast', 'xheight']) { const v = r.gauss() * (r.chance(0.2) ? 1.2 : 0.4), x = model.info.axes[k].v; for (let i = 0; i < Z; i++) q[i] += x[i] * v; } return { a, b, z: q, knobs: window.WritnKnobs.roll(r) };
};

function number(n) {
  no=n;
  setText('#no','№ '+String(n).padStart(5,'0'));
  history.replaceState(null,'','#'+n);
}
async function wildly(n) {
  edit();
  const token=job;
  note('Checking letter shapes…');
  let best;
  try{
    for(let k=0;k<10;k++){
      const c=cross(window.WRITN.rng(n*7919+13+k*104729));
      const glyphs=await model.write(PROOF.map(ch=>({ch,z:c.z})));
      const p=await model.recognise(glyphs.map(g=>c.knobs.swell?
        g.field.map(v=>clamp(v+c.knobs.swell*.43,-1,1)):g.field));
      if(token!==job)return;
      c.read=PROOF.reduce((s,ch,i)=>s+Math.exp(p[i][model.index.get(ch)]),0)/PROOF.length;
      if(!best||c.read>best.read)best=c;
      if(c.read>.8)break;
    }
    neutral();
    z=best.z;
    pos=null;
    knobs.set(best.knobs);
    number(n);
    show(best.a.n+' × '+best.b.n,false);
    note('');
  }catch(error){ if(token===job)note('Generation stopped. Try again.'); }
}
$('#wild').onclick=()=>wildly(1+Math.floor(Math.random()*99999));

// Use one batched decoder call to proof four new directions from the same
// parent. The child retains the exact vector that was proofed on screen.
const family=$('#family');
const directions=[
  ['Weight','weight'],['Width','width'],['Gesture','hand'],['Slant','slant'],
  ['Contrast','contrast'],['Ornament','ornament'],['Joins','joined'],['x-height','xheight']
];
let batch=0;
const families=['M','D','S','H'].map(category=>model.places.filter(p=>p.c===category));
async function variations() {
  clearTimeout(update);
  const id=++batch, parent=z, pool=directions.slice(), options=[];
  for(let j=0;j<4;j++){
    const [label,key]=pool.splice(Math.floor(Math.random()*pool.length),1)[0];
    const sign=Math.random()<.5?-1:1,amount=(.9+Math.random()*.85)*sign;
    const choices=families[j].length?families[j]:model.places;
    const neighbour=choices[Math.floor(Math.random()*choices.length)].z;
    const child=parent.map((v,i)=>clamp(v*.53+neighbour[i]*.47+axes[key].v[i]*amount,
      mean[i]-3.3*sd[i],mean[i]+3.3*sd[i]));
    options.push({child,label:label+(sign<0?' −':' +')});
  }
  const sample=Array.from('AanRHog');
  const glyphs=await model.write(options.flatMap(({child})=>sample.map(ch=>({ch,z:child}))));
  if(id!==batch||parent!==z)return;
  const buttons=options.map(({child,label},i)=>{
    const button=document.createElement('button'),cv=document.createElement('canvas');
    cv.width=460; cv.height=200;
    const c=cv.getContext('2d'),proof=glyphs.slice(i*sample.length,(i+1)*sample.length);
    const row=[proof[0],proof[6],proof[1]];
    button.append(cv,label);
    button.onclick=()=>adopt(child,'Variation · '+label);
    const api=window.WritnStructure;
    if(api?.ready) {
      const hand=new window.WritnHand(child);
      hand.structure=api.fit(proof.slice(1));
      const pieces=hand.structure && row.map(g=>api.measure(g,hand));
      if(pieces?.every(p=>p?.d)) {
        const top=Math.min(...pieces.map(p=>p.y0)),bottom=Math.max(...pieces.map(p=>p.y1));
        const width=pieces.reduce((sum,p)=>sum+p.x1-p.x0,0)+100;
        const scale=Math.min(420/width,180/(bottom-top));
        c.fillStyle='#191816';
        c.translate((cv.width-scale*width)/2,(cv.height-scale*(top+bottom))/2);
        c.scale(scale,scale);
        for(const p of pieces) {
          c.translate(-p.x0,0);
          c.fill(new Path2D(p.d));
          c.translate(p.x1+50,0);
        }
        return button;
      }
    }
    const fields=row.map(g=>window.WritnSet.reachOf(g.field));
    const size=Math.min(182,420/fields.reduce((s,f)=>s+f.x1-f.x0+.06,0));
    let x=(cv.width-size*fields.reduce((s,f)=>s+f.x1-f.x0+.06,0))/2;
    row.forEach(({field},k)=>{
      const f=fields[k];
      c.drawImage(proofTile(field),x-(f.x0+.30)*size,140-size,size*1.5,size*1.5);
      x+=(f.x1-f.x0+.06)*size;
    });
    return button;
  });
  family.replaceChildren(...buttons);
}
// Interpolate distance before thresholding. Enlarging an alpha mask instead
// would leave even the thickest strokes soft at specimen size.
function proofTile(field) {
  const cv=document.createElement('canvas');
  cv.width=cv.height=256;
  const c=cv.getContext('2d'), image=c.createImageData(256,256), pixels=image.data;
  for(let y=2;y<254;y++) for(let x=2;x<254;x++){
    const u=(x-1.5)/4,v=(y-1.5)/4,i=u|0,j=v|0,p=u-i,q=v-j,k=j*64+i;
    const d=(1-q)*(field[k]*(1-p)+field[k+1]*p)+q*(field[k+64]*(1-p)+field[k+65]*p);
    const offset=4*(y*256+x);
    pixels[offset]=25;
    pixels[offset+1]=24;
    pixels[offset+2]=22;
    pixels[offset+3]=(d*24+.5)*255;
  }
  c.putImageData(image,0,0);
  return cv;
}
$('#more').onclick=variations;
const asked=/^#(\d{1,5})$/.exec(location.hash);
await hero.setHand(new window.WritnHand(z),{snap:true});
if(asked) await wildly(+asked[1]);
await hero.start($('#hero textarea').value);
load.textContent='';
setText('#source',source);
Object.assign(window,{__hero:hero,__points:points,__wild:wildly});
$('#editor').disabled=false;
inactive.forEach(el=>el.inert=false);
status();
/* ---- one letter, many times ---- */
const many = A.writer($('#many'), model, { context: false, pad: 16, max: 190, leading: 0.66, vary: 1.5, reach: 60 }); many.ink.lines = 0.9; let count = 0;
const eighteen = c => { fill(c); if (!model.has(c)) { $('#made').textContent = 'It hasn’t learned that character.'; return; } many.setText(Array.from({ length: 3 }, () => Array(6).fill(c).join(' ')).join('\n')); count += 18; $('#made').textContent = `${count} made so far, none of them stored`; };
many.setHand(new window.WritnHand(model.place('Abril Fatface').z, { rhythm: { gap: 0.07, space: 0.2, drift: 0.02, lean: 0.03, scale: 0.03 } }), { snap: true }); which.addEventListener('input', () => { const c = which.value.trim(); if (c) eighteen(c); which.select(); }); which.addEventListener('focus', () => which.select()); eighteen('e');
let tick = setInterval(() => { if (many.seen && !many.still && !document.hidden) { const L = many.live().filter(l => l.slot >= 0), l = L[Math.random() * L.length | 0]; if (l) { l.eps = l.eps.map(() => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.283 * Math.random())); l.stale = true; l.born = performance.now(); many.work(); count++; $('#made').textContent = `${count} made so far, none of them stored`; } } }, 700);

/* ---- show it a letter ---- */
const pad = $('#pad canvas'), pc = pad.getContext('2d'), ASK = 'anegsrtohRSAbdy', EM = 720 / 1.24, BX = 720 * 0.24, BY = 720 * 0.74; let shown = [], k = 0, ink = document.createElement('canvas'); ink.width = ink.height = 720; const ic = ink.getContext('2d', { willReadFrequently: true }); ic.lineCap = ic.lineJoin = 'round'; ic.strokeStyle = ic.fillStyle = '#17181a';
const guess = A.writer($('#guess'), model, { pad: 34, max: 150, context: false, breathe: 0.05, reach: 34 }), ok = $('#ok');
const padDraw = () => { pc.clearRect(0, 0, 720, 720); pc.strokeStyle = '#d5d7d8'; pc.lineWidth = 2; for (const y of [BY, BY - EM * 0.5, BY - EM * 0.7]) { pc.beginPath(); pc.moveTo(0, y); pc.lineTo(720, y); pc.stroke(); } pc.fillStyle = '#17181a'; pc.font = '28px Arial'; pc.fillText(`Write ${/[A-Z]/.test(ASK[k]) ? 'a capital' : 'the letter'} ${ASK[k]}`, 28, 52); pc.drawImage(ink, 0, 0); };
let drawRead=0;
let down=false, last, dirty = false; const at = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * 720 / r.width, (e.clientY - r.top) * 720 / r.height, e.pointerType === 'pen' ? 10 + e.pressure * 34 : 27]; };
pad.addEventListener('pointerdown', e => { down = true; pad.setPointerCapture(e.pointerId); last = at(e); ic.beginPath(); ic.arc(last[0], last[1], last[2] / 2, 0, 7); ic.fill(); dirty = true; ok.disabled = false; padDraw(); });
pad.addEventListener('pointermove', e => { if (!down) return; for (const q of e.getCoalescedEvents ? e.getCoalescedEvents() : [e]) { const p = at(q); ic.lineWidth = p[2]; ic.beginPath(); ic.moveTo(last[0], last[1]); ic.lineTo(p[0], p[1]); ic.stroke(); last = p; } padDraw(); }); for (const t of ['pointerup', 'pointercancel']) pad.addEventListener(t, () => down = false);
const wipe = () => { ic.clearRect(0, 0, 720, 720); dirty = false; ok.disabled = true; ok.textContent = `That’s my ${ASK[k]}`; padDraw(); }; $('#wipe').onclick = wipe;
const ALPHA = 'abcdefghijklm\nnopqrstuvwxyz\nABCDEFGHIJKLM\nNOPQRSTUVWXYZ';
ok.onclick = async () => {
  const G = 128, PX = G / 1.5, d = ic.getImageData(0, 0, 720, 720).data, m = new Float32Array(G * G); let x0 = 720; for (let y = 0; y < 720; y++) for (let x = 0; x < x0; x++) if (d[(y * 720 + x) * 4 + 3] > 100) { x0 = x; break; }
  const left = model.info.shape.l[model.index.get(ASK[k])]; for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const ix = Math.round(x0 + ((x + 0.5) / PX - 0.3 - left) * EM), iy = Math.round(BY + ((y + 0.5) / PX - 1) * EM); if (ix >= 0 && iy >= 0 && ix < 720 && iy < 720) m[y * G + x] = d[(iy * 720 + ix) * 4 + 3] / 255; }
  shown.push({ ch: ASK[k], field: window.WritnRead.fieldOf(m) }); k = (k + 1) % ASK.length; wipe(); if (!guess.touched && shown.length === 1) guess.type(ALPHA); const token=++drawRead;
  $('#takeGuess').disabled=true;
  const read=await model.read(shown);
  if(token!==drawRead)return;
  const h=new window.WritnHand(read);
  if(window.WritnStructure?.ready) h.structure=window.WritnStructure.fit(shown);
  guess.setHand(h, { ms: 700 });
  $('#takeGuess').disabled=false;
  setText('#samples',shown.length+' sample'+(shown.length===1?'':'s')+' read');
};
$('#takeGuess').onclick=()=>adopt(guess.hand.z,'Drawing study');
$('#over').onclick = () => { drawRead++; $('#takeGuess').disabled=true; setText('#samples',''); shown = []; k = 0; wipe(); guess.setHand(model.place('Gochi Hand') ? model.place('Gochi Hand').z : Float32Array.from(mean)); };
guess.setHand(new window.WritnHand(Float32Array.from(mean)), { snap: true }); guess.start(ALPHA); wipe();

/* ---- the map ---- */
const there = A.writer($('#there'), model, { pad: 40, max: 170, context: false, align: 'center', reach: 34 }), atlas = $('#atlas'), ac = atlas.querySelector('canvas'), dot = atlas.querySelector('i'), P = model.places, tiles = new Array(P.length); let aw, ah, cx;
const XY = p => [26 + p.x * (aw - 52), 26 + p.y * (ah - 60)], cell = () => Math.max(15, Math.min(30, Math.sqrt(aw * ah / P.length) * 1.25));
const stamp = i => { if (!tiles[i]) return; const s = cell() * 1.9, [x, y] = XY(P[i]); cx.drawImage(tiles[i], x - s * 0.42, y - s * 0.55, s, s); }, paintMap = () => { [cx, aw, ah] = fit2d(ac); for (let i = 0; i < P.length; i++) stamp(i); };
const tint = { D: [138, 148, 255] };
function tile(f,c) { const t = document.createElement('canvas'); t.width = t.height = 64; const x = t.getContext('2d'), im = x.createImageData(64, 64); for (let i = 0; i < 4096; i++) { const a = Math.max(0, Math.min(1, f[i] * 8.5 + 0.5)); im.data.set([...c, a * 255], i * 4); } x.putImageData(im, 0, 0); return t; };
const go = (mx, my) => { const u = (mx - 26) / (aw - 52), v = (my - 26) / (ah - 60), asp = aw / ah, near = P.map((p, i) => [Math.hypot((p.x - u) * asp, p.y - v), i]).sort((a, b) => a[0] - b[0]).slice(0, 4), h = near[0][0] * 0.6 + 0.004, w = near.map(n => Math.exp(-((n[0] / h) ** 2) / 6)), s = w.reduce((a, b) => a + b, 0), q = new Float32Array(Z); near.forEach((n, j) => { const pz = P[n[1]].z; for (let i = 0; i < Z; i++) q[i] += pz[i] * w[j] / s; }); there.setHand(new window.WritnHand(q), { ms: 160 }); dot.hidden = false; dot.style.left = mx + 'px'; dot.style.top = my + 'px'; $('#where').textContent = w[0] / s > 0.8 ? `At ${P[near[0][1]].n}` : 'Between ' + near.slice(0, 3).map(n => P[n[1]].n).join(', ').replace(/, ([^,]*)$/, ' and $1'); };
const pick=e=>{
  const r=atlas.getBoundingClientRect();
  go(e.clientX-r.left,e.clientY-r.top);
};
atlas.addEventListener('pointermove',e=>{if(e.buttons)pick(e);});
atlas.addEventListener('pointerdown',pick);
new ResizeObserver(paintMap).observe(atlas); paintMap(); there.setHand(model.place('Shrikhand').z, { snap: true }); there.start('In between');
$('#takeMap').onclick=()=>adopt(there.hand.z,$('#where').textContent||'Map study');
atlas.onkeydown=e=>{
  const step=e.shiftKey?20:5;
  const move={ArrowRight:[step,0],ArrowLeft:[-step,0],ArrowDown:[0,step],ArrowUp:[0,-step]}[e.key];
  if(!move)return;
  e.preventDefault();
  go(clamp(dot.offsetLeft+17+move[0],26,aw-26),clamp(dot.offsetTop+17+move[1],26,ah-34));
};
variations();
new IntersectionObserver(async (e, o) => { if (!e.some(x => x.isIntersecting)) return; o.disconnect(); go(aw * 0.46, ah * 0.4); for (let i = 0; i < P.length; i += 48) { const part = P.slice(i, i + 48), out = await model.write(part.map(p => ({ ch: 'a', z: p.z }))); out.forEach((g, j) => { tiles[i + j] = tile(g.field, tint[part[j].c] || [226, 227, 224]); stamp(i + j); }); await new Promise(requestAnimationFrame); } }, { rootMargin: '300px' }).observe(atlas);

/* ---- the poster ---- */
const poster = new window.WritnPoster($('#poster .write'), model); const tone = () => A.paint({ cv: poster.cv, ink: poster.ink, wake: () => poster.wake() }); tone(); const skins = $('.skins');
['Current study','Bebas Neue', 'Abril Fatface', 'Permanent Marker', 'UnifrakturCook', 'Shrikhand', 'Space Mono'].filter(n => n==='Current study'||model.place(n)).forEach((n, i) => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = i ? 'Near ' + n : n; b.setAttribute('aria-pressed', String(!i)); b.onclick = () => { skins.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); poster.setStyle(i?model.place(n).z:z); }; skins.appendChild(b); if (!i) poster.setStyle(z); });

new IntersectionObserver(entries=>{
  if(entries.some(e=>e.isIntersecting)&&skins.firstElementChild.getAttribute('aria-pressed')==='true'&&poster.z!==z) poster.setStyle(z);
}).observe(poster.cv);

/* ---- how it works, drawn with its own parts ---- */
async function steps() {
  const z = model.place('Shrikhand').z, out = await model.write(Array.from('agn').map(ch => ({ ch, z }))), R = window.WritnSet, reach = out.map(o => R.reachOf(o.field)), get = k => fit2d(document.querySelector(`[data-step=${k}]`)), body = document.body, ink = A.rgb(css(body, '--ink')).map(v => v * 255), paper = A.rgb(css(body, '--paper')).map(v => v * 255), con = A.rgb(css(body, '--contour')).map(v => v * 255), dim = css(body, '--dim'), sig = css(body, '--sig');
  const pic = (f, how) => { const S = 256, t = document.createElement('canvas'); t.width = t.height = S; const x = t.getContext('2d'), im = x.createImageData(S, S), at = (a, b) => f[Math.max(0, Math.min(63, b)) * 64 + Math.max(0, Math.min(63, a))]; for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const u = (i + 0.5) / 4 - 0.5, v = (j + 0.5) / 4 - 0.5, a = Math.floor(u), b = Math.floor(v), p = u - a, q = v - b, d = (at(a, b) * (1 - p) + at(a + 1, b) * p) * (1 - q) + (at(a, b + 1) * (1 - p) + at(a + 1, b + 1) * p) * q; let c = ink, o = Math.max(0, Math.min(1, d * 17 + 0.5)); if (how && d < 0 && d > -0.96) { const g = Math.abs(((-d * 6) % 1) - 0.5); if (g > 0.36) { c = con; o = Math.max(o, 0.95); } } im.data.set([c[0], c[1], c[2], o * 255], (j * S + i) * 4); } x.putImageData(im, 0, 0); return t; };
  const put = (c, o, i, x, y, em, how) => c.drawImage(pic(o.field, how), x - 0.3 * em, y - em, 1.5 * em, 1.5 * em);
  { const [c, w, h] = get('read'), em = h * 0.42; out.forEach((o, i) => put(c, o, i, w * 0.1 + i * w * 0.29, h * 0.46, em)); const b = (w * 0.8) / Z; c.fillStyle = css(body, '--text'); for (let i = 0; i < Z; i++) { const v = Math.max(-1, Math.min(1, (z[i] - mean[i]) / sd[i] / 2.5)) * h * 0.11; c.fillRect(w * 0.1 + i * b, h * 0.8 - Math.max(0, v), Math.max(1, b * 0.6), Math.max(1, Math.abs(v))); } }
  { const [c, w, h] = get('write'), em = h * 1.0; put(c, out[0], 0, w / 2 - (reach[0].x0 + reach[0].x1) / 2 * em, h * 0.74, em, true); }
  const em0 = h => h * 0.62, gaps = [0, 1].map(i => R.fit(reach[i], reach[i + 1], 0.05)), xs = (w, em) => { const tot = gaps[0] + gaps[1] + reach[2].x1, x = (w - tot * em) / 2; return [x, x + gaps[0] * em, x + (gaps[0] + gaps[1]) * em]; };
  { const [c, w, h] = get('set'), em = em0(h), X = xs(w, em), y = h * 0.6; out.forEach((o, i) => put(c, o, i, X[i], y, em)); c.strokeStyle = sig; c.lineWidth = 1.5; for (let i = 0; i < 2; i++) { let best = 9, row = 40; for (let k = 22; k < 43; k++) { const d = gaps[i] + reach[i + 1].L[k] - reach[i].R[k]; if (reach[i].R[k] > -8 && reach[i + 1].L[k] < 8 && d < best) { best = d; row = k; } } const yy = y + (-1 + (row + 0.5) * 1.5 / 64) * em, a = X[i] + reach[i].R[row] * em, b = X[i + 1] + reach[i + 1].L[row] * em, m = (a + b) / 2; c.beginPath(); c.moveTo(m, yy - h * 0.2); c.lineTo(m, yy + h * 0.2); c.stroke(); } }
  { const cv = document.querySelector('[data-step=fuse]'), [c, w, h] = get('fuse'), em = em0(h), X = xs(w, em), y = h * 0.6, S = cv.width, SH = cv.height, d = S / w, im = c.createImageData(S, SH), samp = (f, u, v) => { const x = (u + 0.3) / 1.5 * 64 - 0.5, yy = (v + 1) / 1.5 * 64 - 0.5, a = Math.floor(x), b = Math.floor(yy); if (a < 0 || b < 0 || a > 62 || b > 62) return -1; const p = x - a, q = yy - b; return (f[b * 64 + a] * (1 - p) + f[b * 64 + a + 1] * p) * (1 - q) + (f[b * 64 + 64 + a] * (1 - p) + f[b * 64 + 65 + a] * p) * q; };
    for (let j = 0; j < SH; j++) for (let i = 0; i < S; i++) { let e = 0; for (let k = 0; k < 3; k++) e += Math.exp(samp(out[k].field, (i / d - X[k] + (k - 1) * 0.04 * em) / em, (j / d - y) / em) * 9); const v = Math.log(e + 1e-9) / 9, o = Math.max(0, Math.min(1, v * 0.2 * em * d + 0.5)); let a = 0; if (v < 0 && v > -0.86) a = Math.abs(((-v * 6) % 1) - 0.5) > 0.36 ? 0.95 : 0; const q = o > 0 ? ink : con, t = Math.max(o, a), z4 = (j * S + i) * 4; for (let k = 0; k < 3; k++) im.data[z4 + k] = paper[k] + (q[k] - paper[k]) * t; im.data[z4 + 3] = 255; } c.putImageData(im, 0, 0); }
}
steps(); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', steps);

/* ---- the rest ---- */
const I = model.info; $('#facts').innerHTML = [`${(I.params / 1e6).toFixed(1)} million weights, ${(I.bytes / 1048576).toFixed(1)} MB. It runs on your graphics card and nothing you type or draw leaves the page.`, `Trained from scratch on ${I.designs.toLocaleString('en')} designs from ${I.families.toLocaleString('en')} openly licensed families.`].concat(I.facts || []).map(t => `<li>${t}</li>`).join('');

})();
