/* Topology-conditioned decoder. Preserve connected components and apertures
   with a high resolution prior. A low-frequency deformation transfers the
   predicted field to the controls without resampling corners from a bitmap. */
(() => {
'use strict';
const dataURL=new URL('../model/structures/bank.json',document.currentScript.src);
const {min,max,hypot,round,abs,floor}=Math;
const clamp=(v,a,b)=>min(b,max(a,v));
let bank,pending;
const byID=new Map();
async function load(){
  if(!pending)pending=fetch(dataURL).then(async r=>{
    if(!r.ok)throw Error('Structure bank unavailable');
    const data=await r.json();
    for(const style of data){
      byID.set(style.id,style);
      style.fields=Object.create(null);
      for(const ch of Object.keys(style.masks)){
        Object.defineProperty(style.fields,ch,{enumerable:true,configurable:true,get(){
          const b=atob(style.masks[ch]), alpha=new Uint8Array(4096);
          for(let i=0;i<alpha.length;i++)alpha[i]=(b.charCodeAt(i>>3)>>(7-(i&7)))&1;
          const field=WritnRead.fieldOf(alpha);
          Object.defineProperty(style.fields,ch,{value:field});
          return field;
        }});
      }
    }
    return bank=data;
  }).catch(e=>{pending=null;throw e;});
  return pending;
}
function fit(samples){return WritnFit.train(samples,bank);}
const syntax=/[MLCQZ]|-?\d+(?:\.\d+)?/g;
const arity={M:2,L:2,Q:4,C:6,Z:0};
const memo=new Map();
function commands(d){
  if(memo.has(d))return memo.get(d);
  const tokens=d.match(syntax), parts=[];
  for(let i=0;i<tokens.length;){
    const op=tokens[i++],n=arity[op];
    if(n===undefined||i+n>tokens.length)throw Error('Invalid stroke command');
    const part=[op];
    for(let j=0;j<n;j+=2){
      const x=Number(tokens[i++]),y=Number(tokens[i++]);
      if(!(abs(x)<=6500&&abs(y)<=6500))throw Error('Invalid stroke coordinates');
      part.push([x,y]);
    }
    parts.push(part);
  }
  if(memo.size>=480)memo.delete(memo.keys().next().value);
  memo.set(d,parts);return parts;
}
function vertices(parts,callback){
  let start,p;
  for(const part of parts){
    const op=part[0],end=op==='Z'?start:part.at(-1);
    if(op==='M'){start=p=end;callback(p[0],p[1],true);continue;}
    if(op==='Q'||op==='C'){
      const a=part[1],b=part[2],n=op==='Q'?8:12;
      for(let j=1;j<n;j++){
        const t=j/n,u=1-t;
        if(op==='Q')callback(u*u*p[0]+2*u*t*a[0]+t*t*b[0],u*u*p[1]+2*u*t*a[1]+t*t*b[1]);
        else callback(u**3*p[0]+3*u*u*t*a[0]+3*u*t*t*b[0]+t**3*end[0],u**3*p[1]+3*u*u*t*a[1]+3*u*t*t*b[1]+t**3*end[1]);
      }
    }
    callback(end[0],end[1]);p=end;
  }
}
function bounds(parts){
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  vertices(parts,(x,y)=>{x0=min(x0,x);x1=max(x1,x);y0=min(y0,y);y1=max(y1,y);});
  return {x0,x1,y0,y1};
}
const pointShape=parts=>parts.map(p=>p[0]+p.slice(1).map(([x,y])=>round(x)+' '+round(y)).join(' ')).join('');
function map(parts,f){
  return parts.map(([op,...points])=>[op,...points.map(p=>f(p[0],p[1]))]);
}
// Centroid, second moments and oriented stroke mass in five overlapping
// horizontal bands. Unlike a bounding box, a detached fleck has little power.
function features(field){
  const row=Array.from({length:6},()=>[0,0,0]);
  let n=0,x=0,y=0,xx=0,yy=0,xy=0;
  for(let i=0;i<4096;i++){
    const k=field[i];if(k<-.12)continue;
    const a=clamp(k*5+.5,0,1),u=(i%64+.5)*1500/64-300,v=((i>>6)+.5)*1500/64-1000;
    n+=a;x+=a*u;y+=a*v;xx+=a*u*u;yy+=a*v*v;xy+=a*u*v;
    const band=clamp((v+780)/190,0,4.999),j=floor(band);
    for(let b=j;b<=j+1;b++){
      const w=a*(1-abs(b-band));
      row[b][0]+=w;row[b][1]+=w*u;row[b][2]+=w*u*u;
    }
  }
  if(!n)return null;
  x/=n;y/=n;
  const sx=Math.sqrt(max(1,xx/n-x*x)),sy=Math.sqrt(max(1,yy/n-y*y));
  const lean=clamp((xy/n-x*y)/(sy*sy+1300),-.6,.6);
  const offsets=row.map(([m,s,s2],i)=>{
    const a=s/(m||1),spread=Math.sqrt(max(0,s2/(m||1)-a*a)),trust=m/(m+16);
    return [trust*clamp(a-x-lean*(i*190-780-y),-120,120),trust*clamp(spread-sx,-70,70)];
  });
  return {x,y,sx,sy,lean,offsets,density:n*550/(sx*sy)};
}
const priors=new WeakMap();
function measure(g, hand){
  const guide=hand.structure||{},style=byID.get(guide.id)||byID.get('calistoga');
  const trace=hand.traces?.[g.ch];
  const parsed=commands(trace||style.paths[g.ch]);
  let meta=priors.get(parsed);
  if(!meta){
    meta={box:bounds(parsed),template:trace?null:features(style.fields[g.ch])};
    priors.set(parsed,meta);
  }
  const {box,template}=meta, cx=(box.x0+box.x1)*.5;
  const predicted=features(g.field), base=template||(g.neutralField&&features(g.neutralField))||predicted;
  const personal=!!trace, w=personal?1:(guide.width||1), h=personal?1:(guide.height||1);
  const italic=personal?0:(guide.slant||0), expansion=personal?0:(guide.weight||0)*1000;
  const dx=predicted&&base?clamp((predicted.sx/base.sx-w)*.46,-.14,.14):0;
  const dy=predicted&&base?clamp((predicted.sy/base.sy-h)*.34,-.086,.086):0;
  const tilt=predicted&&base?clamp((predicted.lean-base.lean+italic)*.42,-.124,.124):0;
  const ink=predicted&&base?clamp((predicted.density-base.density)*2.8,-6,6):0;
  const scale=g.scale??1, slant=g.slant||0, drift=(g.dy||0)*1000;
  const mapped=map(parsed,(x,y)=>{
    const pos=clamp((y+780)/190,0,4.999),i=floor(pos),t=pos-i;
    let shift=0,span=0;
    if(predicted&&base){
      const diff=(j,k)=>predicted.offsets[j][k]-base.offsets[j][k];
      shift=clamp(((1-t)*diff(i,0)+t*diff(i+1,0))*.26,-18,18);
      span=clamp(((1-t)*diff(i,1)+t*diff(i+1,1))*.00095,-.058,.058);
    }
    const v=(y<0?h:1)*y;
    return [(cx*w+(x-cx)*(w+dx+span)-v*(italic+slant)+tilt*(y+300)+shift)*scale,
      (v+y*dy)*scale+drift];
  });
  const d=pointShape(mapped);
  return {d,parts:mapped,...bounds(mapped),pressure:clamp(expansion*.54+ink,-6,10)};
}
// The lab needs signed distances for its contour and hollow tools. Two passes
// over the antialiased vector mask approximate Euclidean distance in pixels.
let cv,c;
function raster(g,hand,N=160){
  if(!cv){cv=document.createElement('canvas'); c=cv.getContext('2d',{willReadFrequently:true});}
  if(cv.width!==N||cv.height!==N)cv.width=cv.height=N;
  c.resetTransform();c.clearRect(0,0,N,N);
  const m=measure(g,hand), k=N/1500;
  const fit=min(1,1370/(m.x1-m.x0),900/max(1,-m.y0),425/max(1,m.y1));
  const x=clamp(30-m.x0*fit,-235-m.x0*fit,1135-m.x1*fit);
  c.setTransform(k*fit,0,0,k*fit,k*(300+x),1000*k);c.fill(new Path2D(m.d),hand.traces?.[g.ch]?'evenodd':'nonzero');
  const pixels=c.getImageData(0,0,N,N).data, out=new Float32Array(N*N), sign=new Int8Array(N*N);
  for(let i=0;i<out.length;i++){
    const a=pixels[i*4+3]/255;sign[i]=a>.5?1:-1;
    out[i]=a===0||a===1?N:abs(a-.5);
  }
  function relax(i,j,d){
    out[i]=min(out[i],sign[i]===sign[j]?out[j]+d:d*.5);
  }
  for(let i=N+1;i<out.length;i++){
    relax(i,i-1,1);relax(i,i-N,1);relax(i,i-N-1,1.414);relax(i,i-N+1,1.414);
  }
  for(let i=out.length-N-2;i>=0;i--){
    relax(i,i+1,1);relax(i,i+N,1);relax(i,i+N+1,1.414);relax(i,i+N-1,1.414);
  }
  for(let i=0;i<out.length;i++)out[i]=clamp((sign[i]*out[i]/k+m.pressure)/200,-1,1);
  return out;
}
window.WritnStructure={load,fit,measure,raster,commands,vertices,map,pointShape,bounds,features,
  shape:(g,h)=>measure(g,h).d,get ready(){return !!bank;},get bank(){return bank;}};
})();
