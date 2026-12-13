/* WRITN's stroke compositor. Coordinates are pen positions, in hundredths of a cap height.
   The field renderer in page.js is independent and can supply learned pen paths as well. */
(() => {
'use strict';
const {sin, cos, min, max, hypot, PI} = Math;
function random(seed) {
  let x = seed | 0;
  return () => {
    x = (x + 0x6d2b79f5) | 0;
    let t = Math.imul(x ^ x >>> 15, 1 | x);
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const faces = [
  ['Helix', '#f6f5f0', '#181815', 33, 1, 1, 'A flexible spine runs through hundreds of tilted discs.'],
  ['Bloom', '#fde4ec', '#46132c', 32, .96, 1.3, 'A moving spray of flowers grows along each stroke.'],
  ['Carbon', '#e2e6ff', '#141838', 23, .84, .42, 'A bundle of fine lines stretches out from a drawing in blue ink.'],
  ['Mercury', '#222223', '#ffffff', 29, .98, 1.15, 'Polished metal pools at the ends of each stroke.'],
  ['Loom', '#f4d854', '#171513', 23, .8, .7, 'Two threads wind around each other as the pen moves.'],
  ['Spore', '#152d24', '#fff6dc', 28, 1, 1.15, 'A cloud of seed heads settles around each letter.'],
  ['Sumi', '#efebe0', '#191917', 22, .8, 1.75, 'An angled brush sheds fine trails of ink as it turns.'],
  ['Prism', '#ffb6a4', '#35161d', 25, .86, .4, 'A folded strip of paper changes colour at each crease.'],
  ['Ripple', '#153fce', '#fff', 28, 1.05, 1.35, 'Nested contours follow a wave that travels across the word.'],
  ['Bitrot', '#d1f48a', '#161715', 23, .78, .35, 'A broken grid spills pixels from the edges of the pen.']
].map(([name,paper,ink,weight,width,flow,description],id) => ({id,name,paper,ink,weight,width,flow,description}));

// Room for a thick tool to turn, including a rounded return at the bottom of the W.
const bends = {
  W:'M0 1 C5 35 11 65 20 95 Q25 110 30 94 L51 18 Q54 6 57 18 L77 94 Q82 110 87 94 C96 63 102 31 108 0',
  R:'M0 100 L0 8 Q0 0 9 0 L37 0 C84 0 84 52 38 53 L6 53 M37 53 Q53 62 73 100',
  I:'M0 0 C-2 37 3 64 0 100',
  T:'M38 100 Q37 67 38 1 M0 1 Q34 -2 76 0',
  N:'M0 100 L0 7 Q0 -6 8 6 L68 95 Q76 106 76 94 L76 0'
};
const curves = new Map();
function sample(d) {
  if (curves.has(d)) return curves.get(d);
  const path = document.createElementNS('http://www.w3.org/2000/svg','path');
  const lines = d.split('M').slice(1).map(part => {
    path.setAttribute('d','M'+part);
    const len = path.getTotalLength(), n = max(1,Math.ceil(len / 1.35));
    return Array.from({length:n+1},(_,i) => {
      const p = path.getPointAtLength(i*len/n);
      return [p.x,p.y];
    });
  });
  curves.set(d,lines);
  return lines;
}
function resample(line, step) {
  const out = [line[0]];
  let rest = step;
  for(let i=1;i<line.length;i++){
    const a = line[i-1], b = line[i], dx = b[0]-a[0], dy = b[1]-a[1], len = hypot(dx,dy);
    if (!len) continue;
    for(;rest<len;rest+=step) out.push([a[0]+dx*rest/len,a[1]+dy*rest/len]);
    rest -= len;
  }
  if (out.length>1 && rest>step*.7) out.pop();
  out.push(line.at(-1));
  return out;
}
// Form a neighbourhood from actual pen reaches. A diagonal can tuck under a crossbar.
// The previous rows stay in the profile, so an overhang can affect more than one pair.
function compose(text, face, o, ratio) {
  const {seed, variation:v, weight, spread, custom} = o;
  const rng = random(seed), wiggle = () => (rng()-.5)*2;
  const lines = [], margin = face.weight*weight, flow = face.flow*v;
  const target = max(text.length<=7 ? 1040 : 370,Math.sqrt(text.length*96*155*ratio));
  let index = 0;
  for (const para of text.split('\n')) {
    let row = [], right = 0, profile = new Map(), space = 0;
    function flush(){
      lines.push({row,right});
      row=[]; right=space=0; profile=new Map();
    }
    for(const token of para.split(/( +)/)){
      if(!token) continue;
      if(token[0]===' '){ space+=token.length*48; index+=token.length; continue; }
      const loud = token.includes('!'), hush = token.endsWith('...');
      const pulse = (loud? .085 : hush? -.09:0)*v;
      const estimate = Array.from(token,c=>((custom[c]||WritnSpines[c])?.w || 20)*face.width+margin+5).reduce((a,b)=>a+b,0);
      if(row.length && right+estimate+space>target*1.12) flush();
      for(const [position,ch] of Array.from(token).entries()) {
        const alt=custom[ch], g=alt||WritnSpines[ch]||WritnSpines['?'];
        const src = alt ? alt.lines : sample(face.id===0 && bends[ch] || g.d);
        // The incoming and outgoing stroke envelopes nudge the pen in opposite
        // directions. Duplicating a letter changes its neighbours as well.
        const before = token[position-1], after = token[position+1];
        const reach = key => key ? (custom[key] || WritnSpines[key])?.w ?? 0 : 0;
        const bias = (reach(after)-reach(before)) / 100;
        const rhythm = sin((index+1)*1.73+seed*.08);
        const slope = (face.id===6?.22:0) + flow*(.044*wiggle()+.047*rhythm+.047*bias);
        const width=face.width*(1+.058*wiggle()*flow + pulse);
        const height=(1+.052*flow*wiggle()+pulse)*(text.length<=7 ? min(1.55,max(1,2.32/ratio)) : 1);
        const phase=wiggle()*PI, base=wiggle()*3.6*flow;
        const counter = /[abdegopq0689BPR]/.test(ch) ? Math.min(1, (/[a-z]/.test(ch)?24:30)/face.weight) : 1;
        const pressure=(1+flow*.064*wiggle()+pulse)*(alt?.pressure||counter);
        const strokes=src.map(stroke=>stroke.map(([x,y])=>[
          x*width+(52-y)*slope+flow*2.4*sin(y*.052+x*.017+phase),
          50+(y-50)*height+base+flow*1.9*cos(x*.06+phase)
        ]));
        const left=new Map(), edge=new Map();
        let low=Infinity, high=-Infinity;
        for(const stroke of strokes) for(const [x,y] of stroke){
          const j=Math.round(y/5);
          low=min(low,x); high=max(high,x);
          left.set(j,min(left.get(j)??Infinity,x));
          edge.set(j,max(edge.get(j)??-Infinity,x));
        }
        const gap=margin*pressure+spread+4;
        let origin=right-low;
        if(row.length && !space){
          let dx=-Infinity;
          for(const [j,x] of left) for(let k=-8;k<=8;k++){
            const r=profile.get(j+k);
            if(r!=null) dx=max(dx,r-x-Math.abs(k)*2.6);
          }
          origin=max(right-low-min(30,(high-low)*.45),dx)+gap;
        } else if(row.length) origin+=gap+space;
        if(row.length && origin+high > target*1.27){ flush(); origin=-low; }
        space=0;
        row.push({origin,strokes,phase,pressure,index});
        right=max(right,origin+high);
        for(const [j,x] of edge) profile.set(j,max(profile.get(j)??-Infinity,origin+x));
        index++;
      }
    }
    flush(); index++;
  }
  return lines;
}

const ramp=(gradient,stops)=>{
  for(const [p,color] of stops) gradient.addColorStop(p,color);
  return gradient;
};
function penPath(c,line,width,color,dx=0,dy=0){
  c.beginPath();
  for(const [x,y] of line)c.lineTo(x+dx,y+dy);
  c.strokeStyle=color; c.lineWidth=width; c.stroke();
}
function dot(c,x,y,r,color){
  c.fillStyle=color; c.beginPath(); c.arc(x,y,r,0,PI*2); c.fill();
}
function polygon(c,pts,fill){
  c.beginPath(); for(const p of pts)c.lineTo(...p);
  c.closePath(); c.fillStyle=fill; c.fill();
}
function angle(line,i,r=1){
  const a=line[max(0,i-r)], b=line[min(line.length-1,i+r)];
  return Math.atan2(b[1]-a[1],b[0]-a[0]);
}

// Pre-render a lit fin at high resolution. The next fin occludes most of the
// front, leaving a narrow rim. Tipping the plane changes the exposed area.
let disc;
function fin(){
  if(disc)return disc;
  const cv=document.createElement('canvas'); cv.width=cv.height=256;
  const c=cv.getContext('2d'); c.translate(128,128);
  dot(c,0,0,126,ramp(c.createLinearGradient(0,-126,0,126),[
    [0,'#9c1100'],[.035,'#ff4d10'],[.15,'#ff8655'],[.23,'#ffb680'],[.29,'#ff753f'],[.48,'#ff3900'],[.72,'#d41d00'],[.91,'#670600'],[1,'#260200']]));
  dot(c,9,0,119,ramp(c.createRadialGradient(23,-21,0,18,0,125),[
    [0,'#360200'],[.65,'#730300'],[.88,'#ad1000'],[1,'#ee2500']]));
  dot(c,17,0,109,ramp(c.createRadialGradient(81,-76,4,23,0,120),[
    [0,'#ff6c2f'],[.62,'#fb3400'],[.9,'#ec2200'],[1,'#d11600']]));
  return disc=cv;
}
function helix(c,line,r,a,t,detail){
  const L=resample(line,(detail?2.32:3.65)*(1+.09*sin(a)));
  c.lineCap='butt'; penPath(c,line,r*1.2,'#701000'); c.lineCap='round';
  for(let i=0;i<L.length;i++){
    const [x,y]=L[i], ang=angle(L,i,3);
    const u=i/(L.length-1), spin=sin(u*5+a+t*.9);
    const s=r*(1+.09*spin+.045*cos(x*.055+y*.02+t));
    const tilt=.48+.21*cos(u*6+a+t*.65);
    c.save(); c.translate(x,y); c.rotate(ang+.11*spin);
    c.scale(tilt,cos(ang)-sin(ang)*.72<0?-1:1);
    c.drawImage(fin(),-s,-s,s*2,s*2); c.restore();
  }
}
function flower(c,line,r,a,t,rng) {
  penPath(c,line,r*.35,'#6b3228');
  for(const [x,y] of resample(line,r*.87)){
    const s=r*(.54+rng()*.64), n=5+Math.floor(rng()*6);
    const pink=['#ee275d','#fa5645','#eb2c78','#ae1240','#ff899c'][Math.floor(rng()*5)];
    c.save(); c.translate(x,y); c.rotate(a+rng()*4+t*.24);
    for(let j=0;j<n;j++){
      c.rotate(2*PI/n);
      c.beginPath(); c.ellipse(s*.47,0,s*.6,s*2/n,0,0,2*PI);
      c.fillStyle=pink; c.fill();
      c.strokeStyle='#7a152d'; c.lineWidth=.35; c.stroke();
      penPath(c,[[0,0],[s*.8,0]],.42,'#ffb0b0');
    }
    dot(c,0,0,s*.29,'#521727'); dot(c,0,0,s*.18,'#ffe132'); c.restore();
  }
}
function carbon(c,line,r,a,t) {
  c.lineCap='square'; c.lineJoin='bevel';
  const n=16;
  for(let i=n;i>=0;i--){
    const z=(i/n-.5)*r*1.9;
    penPath(c,line,i===0?r*.66:.72,'#1422ce',z,z*(1+.36*sin(t+a)));
  }
  c.lineCap=c.lineJoin='round';
}
function mercury(c,line,r,a,t) {
  const L=resample(line,1);
  // A small reflection map across the normal of the stroke.
  L.forEach(([x,y],i)=>{
    const ang=angle(L,i,6), s=r*(1+.13*sin(i*.065+t+a)+.21*Math.pow(Math.abs(2*i/(L.length-1)-1),8));
    const vx=sin(ang+.45)*s, vy=-cos(ang+.45)*s;
    const g=c.createLinearGradient(x-vx,y-vy,x+vx,y+vy);
    dot(c,x,y,s,ramp(g,[[0,'#fff'],[.085,'#5d626a'],[.18,'#101116'],[.31,'#8a9396'],[.43,'#ede7df'],[.49,'#fff'],[.51,'#24252c'],[.65,'#7f8794'],[.83,'#fff'],[.96,'#92949a'],[1,'#34333a']]));
  });
}
function thread(c,line,r,a,t){
  const L=resample(line,1.2);
  for(let side of [0,PI]){
    const strand=L.map(([x,y],i)=>{
      const th=angle(L,i,4), d=.66*r*sin(side+a+i*.41+t);
      return [x+d*sin(th),y-d*cos(th)];
    });
    penPath(c,strand,r*.56,'#191510');
    penPath(c,strand,r*.25,side?'#f05514':'#f8eeb5');
  }
}
function spore(c,line,r,a,t,rng){
  for(const [x,y] of resample(line,1.6)){
    const q=rng()*2*PI, d=r*rng()**2*(1.5+.45*sin(t+x*.03+a));
    const u=x+cos(q)*d, v=y+sin(q)*d;
    penPath(c,[[x,y],[u,v]],.4,'#ceec96');
    dot(c,u,v,r*(.05+.19*rng()),rng()>.26?'#d1fc88':'#fff4de');
  }
}
function brush(c,line,r,a,t,rng){
  for(let i=0;i<32;i++){
    const z=(i/31-.5)*2;
    const strand=line.map(([x,y],j)=>{
      const f=r*(z*(.82+.25*sin(t+a+j*.043))+(rng()-.5)*.058);
      return [x+f,y-f*.51+z*1.4*sin(j*.1+t)];
    });
    penPath(c,strand,i<3||i>28?.36:r*.17,'#171714');
  }
}
function prism(c,line,r,a,t,rng){
  const L=resample(line,max(9,r*1.65));
  let last;
  L.forEach(([x,y],i)=>{
    const th=angle(L,i)+.21*sin(a+t+i), w=r*(1+.2*rng()), dx=w*sin(th), dy=w*cos(th);
    const A=[x+dx,y-dy], B=[x-dx,y+dy];
    if(last){
      const [C,D]=last;
      polygon(c,[A,B,D,C],'#ff5f30');
      polygon(c,[A,D,C],['#e83b19','#fa5a15','#ef2334'][i%3]);
      polygon(c,[A,B,D],['#692348','#9c2457','#51172f'][i%3]);
    }
    last=[A,B];
    if(L.length===2 && hypot(L[1][0]-L[0][0],L[1][1]-L[0][1])<5) dot(c,x,y,r*.77,'#741537');
  });
}
function bitrot(c,line,r,a,t,rng){
  const grid=r*.46;
  const visited=new Set();
  for(const [x,y] of resample(line,grid*.81)){
    const X=Math.round(x/grid),Y=Math.round(y/grid);
    for(let i=-4;i<=4;i++)for(let j=-4;j<=4;j++){
      const k=(X+i)*65536+Y+j;
      if(visited.has(k)||rng()>Math.exp(-.52*(i*i+j*j))) continue;
      visited.add(k);
      c.fillStyle=rng()>.92?'#7f9c3a':'#161815';
      c.fillRect((X+i)*grid,(Y+j)*grid,grid*1.02,grid*1.02);
    }
  }
}
const pens=[helix,flower,carbon,mercury,thread,spore,brush,prism,null,bitrot];
// Five more tools with different relationships to the surrounding line.
function lace(c,line,r,a,t){
  const L=resample(line,1.1);
  const loops=L.map(([x,y],i)=>{
    const th=angle(L,i,4), u=i*.49+t+a;
    return [x+r*(cos(u)*sin(th)+.6*sin(u)*cos(th)),y+r*(-cos(u)*cos(th)+.6*sin(u)*sin(th))];
  });
  penPath(c,loops,1.24,'#781333'); penPath(c,L,2.4,'#781333');
}
function kite(c,line,r,a,t){
  const L=resample(line,5.6);
  for(let i=0;i<L.length;i++){
    const [x,y]=L[i], angle=i*.64+a+t, dx=1.14*r*sin(angle), dy=1.14*r*cos(angle);
    const v=[[x+dx,y+dy],[x-dy,y+dx],[x-dx,y-dy],[x+dy,y-dx]];
    penPath(c,[...v,v[0]],.67,'#204792');
    penPath(c,[v[0],v[2]],.6,'#d85735');
  }
}
function laurel(c,line,r,a,t,rng){
  const L=resample(line,5.3);
  penPath(c,line,r*.32,'#303e17');
  L.forEach(([x,y],i)=>{
    const th=angle(L,i,2)+(i%2?1:-1)*(.98+.18*sin(t+a+i*.56));
    const s=r*(.62+rng()*.89);
    c.save(); c.translate(x,y); c.rotate(th);
    c.beginPath();c.moveTo(-1,0);c.quadraticCurveTo(s*.43,-s*.62,s,0);c.quadraticCurveTo(s*.4,s*.62,-1,0);
    c.fillStyle=['#14442c','#688233','#28714c','#304817'][i%4];c.fill();
    penPath(c,[[0,0],[s*.8,0]],.56,'#c8d386');
    if(i%7===3) dot(c,1,1,3.2,'#cf370e');
    c.restore();
  });
}
function press(c,line,r,a,t){
  c.lineCap='square'; c.lineJoin='bevel';
  penPath(c,line,r*1.85,'#100e0c');
  c.lineCap=c.lineJoin='round';
}
function flux(c,line,r,a,t){
  const xPhase=line[0][0]*.025;
  for(let j=14;j>=0;j--){
    const u=j/14, th=t+a+u*2.1;
    penPath(c,line,r*(.18+u*1.96),'hsl('+((j*16+317+38*sin(th+xPhase))%360)+' 99% 63%)',u*r*.32*sin(th),u*r*.32*cos(th));
  }
}
for(const face of window.WritnAtelier) {
  faces.push({...face,id:faces.length}); pens.push(face.draw);
}
for(const [name,paper,ink,weight,width,flow,draw,description] of [
  ['Lace','#ffd9d3','#781333',20,1,1.14,lace,'A looping pen spins a fine thread between its neighbours.'],
  ['Kite','#eef0de','#133f6a',26,.91,.65,kite,'Wire frames twist around a red axis.'],
  ['Laurel','#f1ebd1','#31432c',24,.93,.91,laurel,'Leaves sprout in alternating pairs along a branch.'],
  ['Press','#ff5228','#100e0c',34,.68,.39,press,'Heavy impressions crowd together on a narrow line.'],
  ['Flux','#161322','#f2eaff',32,1,1.14,flux,'A rolling spectrum of pigments bleeds through the word.']
]){
  faces.push({id:faces.length,name,paper,ink,weight,width,flow,description}); pens.push(draw);
}
function plan(text,id,options,ratio){
  const face=faces[id], o={seed:42,weight:1,variation:1,spread:0,custom:{},...options};
  const rows=compose(text,face,o,ratio), span=max(...rows.map(l=>l.right));
  const depth=face.weight*o.weight;
  const leading=155+depth;
  const paths=[];
  let top=Infinity,bottom=-Infinity;
  rows.forEach(({row,right},j)=>row.forEach(g=>g.strokes.forEach(stroke=>{
    const line=stroke.map(([x,y])=>{
      y+=j*leading;
      top=min(top,y); bottom=max(bottom,y);
      return [x+g.origin-right/2,y];
    });
    paths.push({line,phase:g.phase,pressure:g.pressure,index:g.index});
  })));
  const pad=depth*([5,10,13,17].includes(id)?2.28:1.58)+face.flow*o.variation*14;
  return {paths,face,o,width:span+pad,height:paths.length?bottom-top+pad:1,middle:paths.length?(top+bottom)/2:0};
}
function paint(canvas,plan,t=0,pointer=null,transparent=false){
  const {paths,face,o,width,height,middle}=plan, {id}=face;
  const c=canvas.getContext('2d'), w=canvas.width, h=canvas.height;
  c.clearRect(0,0,w,h);
  if(!transparent){c.fillStyle=face.paper;c.fillRect(0,0,w,h);}
  const rng=random(o.seed), scale=min(w/width,h/height);
  const depth=face.weight*o.weight/2;
  c.save(); c.translate(w/2,h/2); c.scale(scale,scale); c.lineCap=c.lineJoin='round';
  const lines=paths.map(({line,phase,pressure,index})=>{
    const ink=line.map(([x,y])=>{
      y-=middle;
      const v=o.variation*face.flow;
      const wave=sin(x*.027+t)*5.4 + sin(x*.013+y*.032+t*.73)*2.8;
      const pull=pointer?Math.exp(-((x-pointer.x)**2+(y-pointer.y)**2)/3800)*pointer.power:0;
      let X=x+v*2.1*sin(t+y*.044+phase), Y=y+v*wave;
      if(pointer){X+=pull*(x-pointer.x)*.36;Y+=pull*(y-pointer.y)*.39;}
      // Six independent compact radial warps live in normalised proof space.
      // Swapping the tool or changing the text keeps the pulls attached to the page.
      if(o.pins){
        const ux=X/width, uy=Y/height;
        for(const [px,py,dx,dy] of o.pins){
          if(dx===0 && dy===0) continue;
          const d2=((ux-px)*3.8)**2+((uy-py)*2.35)**2;
          const influence=max(0,1-d2)**2;
          X+=width*dx*influence; Y+=height*dy*influence;
        }
      }
      return [X,Y];
    });
    return {ink,r:depth*pressure,phase,index};
  });
  if(id===15){
    for(let i=1;i<lines.length;i++){
      const left=lines[i-1], right=lines[i];
      if(right.index!==left.index+1)continue;
      const [x,y]=left.ink.at(-1), [X,Y]=right.ink[0];
      if(hypot(x-X,y-Y)>145 || X<x)continue;
      c.beginPath();c.moveTo(x,y);c.bezierCurveTo(x+38,y+27,X-38,Y-27,X,Y);
      c.lineWidth=1.1;c.strokeStyle=face.ink;c.stroke();
    }
  }
  if(id===8){
    for(let i=0;i<13;i++){
      if(transparent)c.globalCompositeOperation=i%2?'destination-out':'source-over';
      for(const {ink,r} of lines)penPath(c,ink,r*2*(1-i/13),i%2?face.paper:face.ink);
    }
  } else {
    for(const {ink,r,phase} of lines){
      if(id===0) helix(c,ink,r,phase,t,paths.length<=45);
      else pens[id](c,ink,r,phase,t,rng);
    }
  }
  c.restore();
}
window.WritnLoom={faces,plan,paint};
})();
