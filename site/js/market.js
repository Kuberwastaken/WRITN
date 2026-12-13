/* A sign painter’s tools. Sample pigment and dry-brush grain from the source
   board. The second plate changes the bands in the paint across the full line. */
(() => {
'use strict';
const {sin,cos,PI,min,max,hypot,round}=Math;
const cache=new WeakMap();
function sample(img){
  if(cache.has(img))return cache.get(img);
  const v=document.createElement('canvas'),c=v.getContext('2d',{willReadFrequently:true});
  const w=v.width=1024,h=v.height=640;
  c.drawImage(img,0,0,w,h);
  const a=c.getImageData(0,0,w,h).data, shade=new Float32Array(w*h);
  const zones=new Map();
  for(let i=0;i<shade.length;i++){
    const j=i*4,r=a[j],g=a[j+1],b=a[j+2];
    shade[i]=.26*r+.62*g+.12*b;
    const key=(r>>5)*64+(g>>5)*8+(b>>5);
    const m=zones.get(key)||[0,0,0,0];
    m[0]+=r;m[1]+=g;m[2]+=b;m[3]++;zones.set(key,m);
  }
  const swatches=[...zones.values()].sort((a,b)=>b[3]-a[3]).slice(0,60).map(m=>m.slice(0,3).map(v=>v/m[3]));
  const nearest=target=>swatches.reduce((p,s)=>{
    const distance=t=>Math.hypot(...target.map((v,i)=>v-t[i]));
    return distance(s)<distance(p)?s:p;
  });
  const base=nearest([12,45,120]), yellow=nearest([255,194,10]),red=nearest([209,36,15]);
  const color=(v,a)=>'rgb('+v.map((x,i)=>round(x*.78+a[i]*.22)).join(',')+')';
  const data={base:color(base,[12,42,126]),ink:color(yellow,[255,190,2]),shadow:color(red,[218,39,17]),shade,w,h};
  cache.set(img,data);return data;
}
function star(c,x,y,r,tone,accent){
  c.save();c.translate(x,y);
  c.beginPath();
  for(let i=0;i<4;i++){
    c.rotate(PI/2);c.lineTo(r,0);c.quadraticCurveTo(r*.08,r*.09,0,r);
  }
  c.closePath();c.fillStyle=tone;c.fill();
  c.beginPath();c.arc(0,0,r*.13,0,PI*2);c.fillStyle=accent;c.fill();c.restore();
}
function weather(c,scene,texture,vein){
  const {w,h}=scene;
  const image=c.getImageData(0,0,w,h), data=image.data;
  let state=scene.seed+111;
  // Small patches of high-frequency pigment break up without superimposing
  // the old word. A continuous second grain follows the geological reference.
  for(let y=0;y<h;y++){
    const row=(y*624/h)|0;
    const block=(y*37/h)|0;
    const v=(((y*570/h)|0)+23)*vein.w;
    for(let x=0;x<w;x++){
      const col=(x*1011/w)|0;
      const q=texture.w*3+16+((row+block*61+(col>>6)*103)%600)*texture.w+((col+block*113)%983);
      const detail=texture.shade[q]-(texture.shade[q-4]+texture.shade[q+4]+texture.shade[q-texture.w*2]+texture.shade[q+texture.w*2])*.25;
      state=(Math.imul(state,1664525)+1013904223)>>>0;
      const n=state/4294967296;
      const stone=vein.shade[v+col];
      const i=(x+y*w)*4;
      let d=min(23,max(-25,detail*.67))+(n-.5)*16;
      if(data[i]>170&&data[i+1]>108)d+=(stone-128)*.33;
      else d+=(stone-128)*.1;
      const rim=min(x,w-x,y,h-y)/h;
      const wear=(rim<.025?.25:.032)*(absDetail(detail)+.02);
      if(n<wear){data[i]=203;data[i+1]=155;data[i+2]=102;}
      for(let k=i;k<i+3;k++)data[k]+=d;
    }
  }
  c.putImageData(image,0,0);
  function absDetail(d){return min(1,Math.abs(d)/90);}
}
window.WritnMarket=function(c,scene){
  const {w,h,r,images,lines,pointer,seed}=scene,scale=min(h,w/2)/560;
  const pigment=sample(images[0]),rock=sample(images[1]);
  const navy='#061741',cream='#fff2b9',mint='#74c2bb';
  const wash=c.createLinearGradient(0,0,w*.1,h);
  wash.addColorStop(0,'#051d57');wash.addColorStop(.29,pigment.base);wash.addColorStop(1,'#092366');
  c.fillStyle=wash;c.fillRect(0,0,w,h);
  let state=seed|0;
  const rand=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
  c.lineJoin='round';c.lineCap='round';
  function stroke(path,ink,n,dx=0,dy=0){
    c.save();c.translate(dx,dy);c.lineWidth=n;c.strokeStyle=ink;c.stroke(path);c.restore();
  }
  function sweep(ink,count,len){
    c.strokeStyle=ink;
    for(let i=0;i<count;i++){
      const X=rand()*w,Y=rand()*h;
      c.lineWidth=scale*(.3+rand()*2.5);c.beginPath();c.moveTo(X,Y);
      c.lineTo(X+w*len*rand(),Y+scale*(rand()-.48)*4);c.stroke();
    }
  }
  sweep('#ffefd60d',530,.38);sweep('#03072023',590,.28);
  // Nested mouldings and pinstriped corner returns.
  for(const [inset,color,width] of [[12,navy,5],[16,cream,3],[23,mint,2],[29,navy,1.6]]){
    const p=new Path2D(),d=inset*scale,q=30*scale;
    p.moveTo(d+q,d);p.lineTo(w-d-q,d);p.quadraticCurveTo(w-d-q,d+q,w-d,d+q);
    p.lineTo(w-d,h-d-q);p.quadraticCurveTo(w-d-q,h-d-q,w-d-q,h-d);
    p.lineTo(d+q,h-d);p.quadraticCurveTo(d+q,h-d-q,d,h-d-q);
    p.lineTo(d,d+q);p.quadraticCurveTo(d+q,d+q,d+q,d);
    stroke(p,color,width*scale);
  }
  for(let side=0;side<2;side++){
    const x=side?w-71*scale:71*scale;
    for(const y of [76*scale,h-76*scale]){
      star(c,x,y,27*scale,pigment.ink,pigment.shadow);
      star(c,x+(side?-1:1)*32*scale,y,9*scale,cream,navy);
    }
    for(let j=-2;j<=2;j++)star(c,45*scale+(w-90*scale)*side,h/2+j*24*scale,(j===0?14:6)*scale,cream,navy);
  }
  // Painted underlining is one gesture from the first stroke to the last.
  const swoop=new Path2D(),level=h*.837;
  swoop.moveTo(w*.16,level-scale*14);
  swoop.bezierCurveTo(w*.125,level+52*scale,w*.58,level-90*scale,w*.857,level+9*scale);
  swoop.bezierCurveTo(w*.59,level-46*scale,w*.19,level+61*scale,w*.154,level+25*scale);
  swoop.quadraticCurveTo(w*.139,level+6*scale,w*.16,level-scale*14);
  c.fillStyle=pigment.shadow;c.save();c.translate(5*scale,8*scale);c.fill(swoop);c.restore();
  c.fillStyle=pigment.ink;c.fill(swoop);stroke(swoop,cream,1*scale);
  const path=new Path2D();
  for(const line of lines){
    path.moveTo(...line[0]);for(let i=1;i<line.length;i++)path.lineTo(...line[i]);
  }
  const light=pointer?pointer.x/w-.5:0, d=r*.64, dropX=d*(.88+light*.8),dropY=d*(1-light*.25);
  c.lineCap='square';c.lineJoin='bevel';
  // Extrude all the strokes before laying down any of the face paint.
  for(let i=12;i>=0;i--){
    stroke(path,navy,r*2.25,dropX*i/12,dropY*i/12);
  }
  for(let i=12;i>=0;i--)stroke(path,i>9?'#9f210e':pigment.shadow,r*2.05,dropX*i/12,dropY*i/12);
  stroke(path,navy,r*2.15);
  stroke(path,cream,r*1.98);
  const orange=c.createLinearGradient(0,h*.18,0,h*.76);
  orange.addColorStop(0,'#ffda4a');orange.addColorStop(.5,pigment.ink);orange.addColorStop(1,'#f08c03');
  stroke(path,orange,r*1.82,r*.073,r*.074);
  stroke(path,'#ffef9759',r*.048,-r*.67,-r*.67);
  c.lineCap='round';
  sweep('#f4da9f1f',380,.125);sweep('#001a3f2b',350,.11);
  for(let i=0;i<210;i++){
    const x=rand()*w,y=rand()*h,s=rand()**4*scale*30;
    c.beginPath();c.moveTo(x,y);c.lineTo(x+s,y-1.2*scale);c.lineTo(x+s*.35,y+rand()*scale*1.3);
    c.fillStyle=rand()>.5?'#f7da9580':'#18111e75';c.fill();
  }
  weather(c,scene,pigment,rock);
};
})();
