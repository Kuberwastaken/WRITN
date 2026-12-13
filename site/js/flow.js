/* WRITN 1 · vector composer. Fit the ink first, bend the line through all the
   contours at once, and expose the same geometry for Canvas, SVG and embeds. */
(() => {
'use strict';
const S=WritnStructure;
const {min,max,abs,sin,cos,round,hypot}=Math;
const clamp=(v,a,b)=>min(b,max(a,v));
const script=new Set(['pacifico','sacramento','lobster','dancingscript','caveat']);
const effects=['swell','fade','rise','fall','wave','rush'];
function rules(list){
  return Array.isArray(list)?list.slice(0,24).filter(r=>r&&typeof r.word==='string'&&/^[a-z0-9]{1,32}$/i.test(r.word)&&effects.includes(r.effect))
    .map(r=>({word:r.word.toLowerCase(),effect:r.effect})):[];
}
// A response is evaluated in the local frame of a word before measuring its
// reach. Changing one word can move an entire line onto another baseline.
function respond(text,letters,list,context){
  const triggers=new Map(rules(list).map(r=>[r.word,r.effect]));
  if(!triggers.size||!context)return;
  for(const match of text.matchAll(/[a-z0-9]+/gi)){
    const effect=triggers.get(match[0].toLowerCase());
    if(!effect)continue;
    for(let j=0;j<match[0].length;j++){
      const g=letters[match.index+j]; if(!g)continue;
      const u=match[0].length===1?1:j/(match[0].length-1);
      const a=Math.min(1.4,context);
      if(effect==='swell'||effect==='fade')g.scale*=1+(effect==='swell'?1:-1)*.61*a*(u-.46);
      if(effect==='rise'||effect==='fall')g.dy+=(effect==='rise'?-1:1)*a*.52*(u-.5);
      if(effect==='wave')g.dy+=a*.13*Math.sin((j+.15)*1.6);
      if(effect==='rush')g.slant+=a*(.11+.24*u);
    }
  }
}
const neutral={version:1,context:1,spacing:0,bend:0,pace:0};
function profile(g,hand){
  const m=S.measure(g,hand),left=new Map(),right=new Map();
  let X,Y;
  S.vertices(m.parts,(x,y,move)=>{
    if(!move){
      const n=1+Math.floor(abs(y-Y)/10);
      for(let i=0;i<=n;i++){
        const r=round((Y+(y-Y)*i/n)/12), p=X+(x-X)*i/n;
        left.set(r,min(left.get(r)??Infinity,p));right.set(r,max(right.get(r)??-Infinity,p));
      }
    }
    X=x;Y=y;
  });
  return {...m,left,right,trace:!!hand.traces?.[g.ch],ch:g.ch};
}
function word(items,gap){
  const right=new Map();
  let width=0;
  for(const m of items){
    let x=-m.x0;
    if(right.size){
      let closest=-Infinity;
      for(const [j,L] of m.left)for(let k=-9;k<=9;k++){
        if(right.has(j+k))closest=max(closest,right.get(j+k)-L-abs(k)*8);
      }
      // Interlock an overhang only to the degree permitted by the other mark.
      const limit=min(200,(m.x1-m.x0)*.34);
      x=max(closest,width-m.x0-limit)+gap;
    }
    m.origin=x;
    width=max(width,m.x1+x);
    for(const [j,R] of m.right)right.set(j,max(R+x,right.get(j)??-Infinity));
  }
  return {items,width};
}
function breakLines(words,ratio){
  // Try every possible break width for short texts. Optimise the actual
  // display scale, then penalise lone short last lines and ragged edges.
  let best=-Infinity,lines=[];
  const total=words.reduce((v,q)=>v+(q?.width||0)+(q?.space||0),0);
  const longest=Math.max(1,...words.map(q=>q?.width||0));
  for(let attempt=0;attempt<=36;attempt++){
    const width=longest+(total-longest)*attempt/36;
    const result=[{items:[],w:0}];
    for(const w of words){
      let row=result.at(-1);
      if(!w||(row.w&&row.w+w.space+w.width>width+.01)){
        row={items:[],w:0};result.push(row);
      }
      if(!w)continue;
      const x=row.w+(row.w?w.space:0);row.items.push({w,x});row.w=x+w.width;
    }
    const maxW=max(1,...result.map(q=>q.w));
    const empty=result.reduce((v,q)=>v+(1-q.w/maxW)**2,0);
    const score=min(ratio/maxW,1/(result.length*1150-370))*(1-.13*empty/result.length);
    if(score>best){lines=result;best=score;}
  }
  return lines;
}
function lineFunction(points){
  // A freehand baseline is interpolated continuously across the line. Smooth
  // pen noise, with a bounded local slope to avoid folding thin downstrokes.
  const a=Array.from({length:65},(_,i)=>{
    const j=points.findIndex(p=>p[0]>=i/64);
    if(j<0)return points.at(-1)[1];
    if(j===0)return points[0][1];
    const [x,y]=points[j-1],[X,Y]=points[j];
    return y+(Y-y)*(i/64-x)/(X-x||1);
  });
  for(let i=0;i<5;i++){
    const copy=a.slice();
    for(let j=1;j<a.length-1;j++)a[j]=(copy[j-1]+2*copy[j]+copy[j+1])/4;
  }
  return u=>{
    const k=clamp(u*64,0,63.999),i=Math.floor(k);
    return a[i]+(a[i+1]-a[i])*(k-i);
  };
}

function compose(text,letters,hand,options={}){
  const o={...neutral,seed:42,ratio:3.8,...hand.behavior,...options};
  const cursive=script.has(hand.structure?.id);
  const basic=hand.rhythm?.gap??(cursive?.009:.052);
  const gap=clamp(basic*1000,-15,100)+o.spacing*1000,space=clamp((hand.rhythm?.space??.33)*1000,160,700);
  let shapes=[],spaces=0;
  const words=[];
  function flush(){
    if(shapes.length)words.push({...word(shapes,gap),space:spaces*space});
    shapes=[];spaces=0;
  }
  for(let i=0;i<letters.length;i++){
    if(text[i]==='\n'){flush();words.push(null);}
    else if(!letters[i]){if(shapes.length)flush();spaces++;}
    else{
      shapes.push(profile(letters[i],hand));
      if(shapes.length===30)flush();
    }
  }
  flush();
  const lines=breakLines(words,o.ratio), path=o.path?.length>1?lineFunction(o.path):null;
  const paths=[];
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  lines.forEach(({items,w},j)=>{
    const amplitude=min(1,w/1300);
    const bend=x=>{
      const t=x/(w||1);
      return o.bend*1000*4*t*(1-t)*amplitude+(path?path(t)*min(1050,w*.38):0);
    };
    const lead=lines.length>1&&path?1630:1160;
    items.forEach(({w:run,x},k)=>{
      const phase=o.seed*.93+4.8*j+k*7.8;
      const amp=o.context*min(1,run.width/950);
      for(const m of run.items){
        const parts=S.map(m.parts,(a,b)=>{
          const u=m.origin+a, pos=x+u, t=u/max(1,run.width);
          const movement=amp*(68*sin(phase)*(t-.5)+36*cos(phase*.67)*4*t*(1-t)+11*sin(pos*.005+phase));
          const tilt=clamp((bend(pos+50)-bend(pos-50))/100,-.68,.68);
          const X=pos-w/2+amp*9*sin(b*.008+pos*.002)-tilt*(b+280)*.55;
          const Y=b+j*lead+movement+bend(pos);
          return [X,Y];
        });
        const bounds=S.bounds(parts),d=S.pointShape(parts);
        const pressure=clamp(m.pressure,0,8);
        x0=min(x0,bounds.x0-pressure);x1=max(x1,bounds.x1+pressure);
        y0=min(y0,bounds.y0-pressure);y1=max(y1,bounds.y1+pressure);
        paths.push({d,p:new Path2D(d),rule:m.trace?'evenodd':'nonzero',pressure});
      }
    });
  });
  if(!paths.length)return {paths,d:'',x:0,y:0,width:1,height:1};
  return {paths,d:paths.map(p=>p.d).join(''),x:Math.floor(x0)-4,y:Math.floor(y0)-4,
    width:Math.ceil(x1-x0)+8,height:Math.ceil(y1-y0)+8};
}

function draw(cv,proof,ink='#253beb'){
  const c=cv.getContext('2d'), w=cv.width,h=cv.height;
  c.clearRect(0,0,w,h);
  if(!proof?.paths.length)return;
  const s=min(w/proof.width,h/proof.height)*.982;
  c.save();c.translate((w-proof.width*s)/2,(h-proof.height*s)/2);c.scale(s,s);
  c.translate(-proof.x,-proof.y);
  c.fillStyle=c.strokeStyle=ink;c.lineJoin='round';
  for(const {p,rule,pressure} of proof.paths){
    c.fill(p,rule);
    if(pressure>.25){c.lineWidth=pressure*2;c.stroke(p);}
  }
  c.restore();
}
function svg(proof,ink='#253beb'){
  if(!/^#[0-9a-f]{6}$/i.test(ink))throw Error('Use a six-digit colour');
  return '<svg xmlns="http://www.w3.org/2000/svg" fill="'+ink+'" viewBox="'+[proof.x,proof.y,proof.width,proof.height].join(' ')+'">'+
    proof.paths.map(({d,rule,pressure})=>'<path fill-rule="'+rule+'" '+(pressure>.25?'stroke="'+ink+'" stroke-linejoin="round" stroke-width="'+(pressure*2).toFixed(2)+'" ':'')+'d="'+d+'"/>').join('')+'</svg>';
}
async function prepare(model,hand){
  await S.load();
  if(!hand.structure){
    const chars=hand.detail?.chars||hand.own?.chars||'anRHog';
    const samples=await model.write(Array.from(chars,ch=>({ch,z:hand.zs})),hand);
    hand.structure=S.fit(samples);
  }
  return hand;
}
async function write(model,hand,text,options={}){
  if(text.length>160||Array.from(text).some(ch=>!model.has(ch)&&ch!==' '&&ch!=='\n'))throw Error('Unsupported text or passage over 160 characters');
  await prepare(model,hand);
  const o={...neutral,observed:hand.observed??hand.detail?.chars??hand.own?.chars??'',gap:hand.gap,
    path:hand.baseline?.map((v,i)=>[i/64,v]),...hand.behavior,...options};
  if(hand.behavior && !options.speed && Array.isArray(options.pace) && options.speed==null)o.speed=hand.behavior.pace;
  const speed=Array.from(text,(_,i)=>clamp((o.pace?.[i]??0)+(typeof o.pace==='number'?o.pace:o.speed||0),-1,1));
  const glyphs=await WritnPhrase.decode(model,hand,text,{...o,pace:speed});
  respond(text,glyphs,o.rules,o.context);
  return compose(text,glyphs,hand,o);
}
window.WritnFlow={prepare,compose,draw,svg,write,rules,effects};
})();
