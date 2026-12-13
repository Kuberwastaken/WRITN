/* Five writing instruments. Each consumes a centreline in cap-height units.
   No glyph names, text layout or assumptions about the source of the stroke. */
(() => {
'use strict';
const { PI, abs, min, max, hypot, sin, cos, round } = Math;
const norm = (a,b) => {
  const dx=b[0]-a[0], dy=b[1]-a[1], s=hypot(dx,dy)||1;
  return [dx/s,dy/s];
};
const distance = (a,b) => hypot(a[0]-b[0],a[1]-b[1]);
function fill(c,points,ink) {
  c.beginPath();
  for (const [x,y] of points) c.lineTo(x,y);
  c.closePath();
  c.fillStyle=ink;
  c.fill();
}
function stroke(c,line,width,ink) {
  c.beginPath();
  for (const [x,y] of line) c.lineTo(x,y);
  c.strokeStyle=ink;
  c.lineWidth=width;
  c.stroke();
}
function dot(c,x,y,r,ink) {
  c.beginPath(); c.arc(x,y,r,0,2*PI);
  c.fillStyle=ink; c.fill();
}
// Wind every slice the same way. A pen that doubles back over an earlier
// stroke should leave solid ink where the two overlap.
function sweep(c,left,right,ink) {
  c.beginPath();
  for (let i=1;i<left.length;i++) {
    const p=left[i-1],q=right[i-1],s=left[i],t=right[i];
    c.moveTo(...p);
    if ((q[0]-p[0])*(s[1]-p[1])>(q[1]-p[1])*(s[0]-p[0])) {
      c.lineTo(...q); c.lineTo(...t); c.lineTo(...s);
    } else {
      c.lineTo(...s); c.lineTo(...t); c.lineTo(...q);
    }
    c.closePath();
  }
  c.fillStyle=ink; c.fill();
}
function steps(line,interval) {
  const length=line.slice(1).reduce((s,p,i)=>s+distance(p,line[i]),0);
  if (length<interval*.8) return [line[line.length>>1]];
  const n=max(1,round(length/interval)), step=length/n;
  const result=[line[0]];
  let run=0;
  for (let i=1;i<line.length && result.length<n;i++) {
    const a=line[i-1], b=line[i], d=distance(a,b);
    if (!d) continue;
    while (run+d>=step*result.length && result.length<n) {
      const u=(step*result.length-run)/d;
      result.push([a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u]);
    }
    run+=d;
  }
  result.push(line.at(-1));
  return result;
}

// A flexible, nearly horizontal nib. Its tines open on descending diagonals.
// The final few millimetres at a stop spread into a bracketed serif.
function edition(c,line,r,a,t) {
  const ink='#201d15', hair=max(.8,r*.17), end=line.length-1;
  if (line.length<=4) return dot(c,...line[0],r*.66,ink);
  // At an acute reversal the stroke ends in a point. Keep the thin half
  // of the turn from inheriting the pressure of its heavier neighbour.
  const cusps=[];
  for (let i=3;i<=end-3;i++) {
    const prev=norm(line[i-3],line[i]),next=norm(line[i],line[i+3]);
    if (prev[1]*next[1]<-.68 && (i-(cusps.at(-1)??-10))>5) {
      let tip=i;
      for (let j=i+1;j<=i+2;j++) if ((line[j][1]-line[tip][1])*prev[1]>0) tip=j;
      cusps.push(tip);
    }
  }
  const width=i=>{
    let start=0,stop=end;
    for (const cusp of cusps) {
      if (cusp===i) return 0;
      if (cusp<i) start=cusp;
      else {stop=cusp; break;}
    }
    const [u,v]=norm(line[max(start,i-3)],line[min(stop,i+3)]);
    const span=min(6,(stop-start)>>1);
    const mid=min(stop-span,max(start+span,i));
    const incoming=norm(line[mid-span],line[mid]);
    const outgoing=norm(line[mid],line[mid+span]);
    // Relieve long diagonal upstrokes, retain the full width in a bowl.
    const flat=max(0,1-abs(incoming[0]*outgoing[1]-incoming[1]*outgoing[0])*8);
    const relief=min(1,max(0,-u*v*4-.16))*flat;
    const taper=min(1,start?(i-start)*1.5/r:1,stop<end?(stop-i)*1.5/r:1);
    return r*(.85+.05*sin(i*.045+a+t))*(1-.92*relief)*abs(v)*taper;
  };
  const left=[],right=[];
  line.forEach(([x,y],i)=>{
    const b=width(i);
    left.push([x-b,y]); right.push([x+b,y]);
  });
  sweep(c,left,right,ink);
  stroke(c,line,hair,ink);
  if (distance(line[0],line[end])<2) return;
  for (const i of [0,end]) {
    const [x,y]=line[i], [u,v]=norm(line[i],line[i?max(0,end-6):min(end,6)]);
    const [s,d]=norm(line[i],line[i?max(0,end-14):min(end,14)]);
    if (abs(u*d-v*s)>.15) {
      dot(c,x,y,r*.59,ink);
    } else if (abs(v)>.57) {
      const w=width(i), h=Math.sign(v)*r*.85, j=h*u/v, b=w+r*.58;
      c.beginPath();
      c.moveTo(x-b,y);
      c.quadraticCurveTo(x-w,y,x-w+j,y+h);
      c.lineTo(x+w+j,y+h);
      c.quadraticCurveTo(x+w,y,x+b,y);
      c.fillStyle=ink; c.fill();
      c.fillRect(x-b,y-hair/2,b*2,hair);
    } else {
      const sign=Math.sign(u);
      fill(c,[[x,y-r*.68],[x+sign*r*.58,y],[x,y+r*.68]],ink);
    }
  }
}

// Chisel along a faceted approximation of the curve. Side cuts carry a
// parallel hairline, with a separate lozenge wherever the pen lifts.
function vesper(c,line,r,a,t) {
  const gold='#ffd589', white='#ffedbe';
  const points=steps(line,13);
  const lozenge=([x,y],s)=>{
    fill(c,[[x-s,y+s*.12],[x+s*.18,y-s],[x+s,y-s*.12],[x-s*.18,y+s]],gold);
  };
  if (points.length===1) return lozenge(points[0],r*.83);
  const rail=(offset,ink,width)=>{
    const left=[],right=[];
    points.forEach(([x,y],i)=>{
      const f=r*(.92+.06*sin(a+t+i*.4));
      const at=z=>[x+f*z,y-f*z*.62];
      left.push(at(offset-width)); right.push(at(offset+width));
    });
    sweep(c,left,right,ink);
  };
  rail(-.16,gold,.78);
  rail(.91,white,.065);
  if (distance(points[0],points.at(-1))>3) {
    lozenge(points[0],r*.96);
    lozenge(points.at(-1),r*.96);
  }
}

// Two printing plates sampled on different screens. Accumulate each lattice
// site only once so crossing segments don't darken a bend by accident.
function gazette(c,line,r,a,t,rng) {
  for (const plate of [0,1]) {
    const theta=plate?PI/5:-PI/12, u=cos(theta), v=sin(theta);
    const step=plate?3.45:3.9;
    const sites=new Map(), shift=(plate?-.19:.37)*r;
    const n=Math.ceil(1.31*r/step);
    for (let i=0;i<line.length;i+=2) {
      const [x,y]=line[i], h=(x+shift)*u+(y+shift)*v, k=(y+shift)*u-(x+shift)*v;
      const swell=r*(.97+.14*sin(i*.052+a+t));
      for (let j=round(h/step)-n;j<=round(h/step)+n;j++) {
        for (let l=round(k/step)-n;l<=round(k/step)+n;l++) {
          const d=((h-j*step)**2+(k-l*step)**2)/(swell*swell);
          if (d>=1.4) continue;
          const key=j*65536+l;
          const site=sites.get(key);
          if (!site || site.d>d) sites.set(key,{j,l,d});
        }
      }
    }
    c.beginPath();
    for (const {j,l,d} of sites.values()) {
      const x=(j*u-l*v)*step,y=(j*v+l*u)*step;
      const s=step*(.68-d*.43)*(.89+.22*rng());
      c.moveTo(x+s,y); c.arc(x,y,s,0,PI*2);
    }
    c.fillStyle=plate?'#15174b':'#fc4a2f';
    c.fill();
  }
}

// Fine tapered vanes fan out along the local normal. At each major glint the
// secondary points have one fixed bearing, as in a diffraction pattern.
function nova(c,line,r,a,t,rng) {
  const ivory='#f1f0ff';
  stroke(c,line,.63*r,ivory);
  c.beginPath();
  line.forEach(([x,y],i)=>{
    const [u,v]=norm(line[max(0,i-4)],line[min(line.length-1,i+4)]);
    for (const side of [-1,1]) {
      const s=side*r*(.74+.94*rng()**2+.27*cos(a+t*1.5+i*.08));
      c.moveTo(x-u*1.6,y-v*1.6);
      c.lineTo(x+v*s,y-u*s);
      c.lineTo(x+u*1.6,y+v*1.6);
    }
  });
  c.fillStyle=ivory; c.fill();
  for (const [x,y] of steps(line,r*2.5)) {
    c.save(); c.translate(x,y); c.rotate(.1*sin(a+t));
    const size=r*(1.4+.52*cos(t*2+a+x*.07));
    for (let i=0;i<4;i++) {
      c.rotate(PI/4);
      const s=size*(i%2?1:.65);
      fill(c,[[-s,0],[0,-s*.1],[s,0],[0,s*.1]],ivory);
    }
    c.restore();
  }
}

// Brass trim around a recessed enamel track. Each bulb is placed by travel
// distance so a drawn gesture and a sampled curve light up the same way.
function marquee(c,line,r,a,t) {
  const brass='#d18d39';
  c.save();
  c.translate(r*.22,r*.33);
  stroke(c,line,r*2.1,'#422619');
  c.restore();
  for (const [width,ink] of [[2.1,'#211813'],[1.94,brass],[1.85,'#fff3bd'],
      [1.74,'#673720'],[1.53,'#391110'],[1.36,'#b92015']]) stroke(c,line,r*width,ink);
  const lamps=[];
  for (const p of steps(line,r*1.17)) {
    if (lamps.some(q=>distance(p,q)<r*.95)) continue;
    lamps.push(p);
    const [x,y]=p;
    const lit=sin(t*4+a+x*.042+y*.065);
    dot(c,x+r*.065,y+r*.08,r*.47,'#6e1a0e');
    dot(c,x,y,r*.42,brass);
    dot(c,x,y,r*.36,lit<-.82?'#fca42a':'#fff090');
    dot(c,x-r*.045,y-r*.07,r*.26,lit<-.82?'#ffdf6d':'#fffef0');
  }
}

window.WritnAtelier=[
  {name:'Edition',paper:'#f6eddf',ink:'#201d15',weight:19,width:.8,flow:.25,
    description:'A fine nib opens on downstrokes and fans into delicate serifs.',draw:edition},
  {name:'Vesper',paper:'#481320',ink:'#ffd589',weight:24,width:.63,flow:.38,
    description:'A split chisel cuts gold facets and diamond terminals.',draw:vesper},
  {name:'Gazette',paper:'#f6e8c8',ink:'#15174b',weight:29,width:.9,flow:.55,
    description:'Two halftone screens print slightly out of register.',draw:gazette},
  {name:'Nova',paper:'#170f2a',ink:'#f1f0ff',weight:23,width:1.06,flow:.8,
    description:'A seam of white light scatters into fine spikes and starbursts.',draw:nova},
  {name:'Marquee',paper:'#85cac0',ink:'#331a0e',weight:26,width:.96,flow:.42,
    description:'Tiny bulbs chase each other along a brass and enamel sign.',draw:marquee}
];
})();
