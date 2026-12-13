/* Iris. The peacock supplies the fibres' colour and the agate supplies their
   contour. Composite pen positions in order so the vanes overlap like scales. */
(() => {
'use strict';
const {PI,sin,cos,atan2,hypot,floor,min,max,round}=Math;
const TAU=2*PI;
const clamp=(v,a,b)=>min(b,max(v,a));
function random(n){
  return ()=>((n=Math.imul(1664525,n)+1013904223>>>0)/4294967296);
}

// Keep the photographs at the level of the instrument. Every passage uses
// the same scans and the same small family of high-resolution nib stamps.
function scan(image){
  if(!image?.naturalWidth)return null;
  const cv=document.createElement('canvas');cv.width=256;cv.height=160;
  const c=cv.getContext('2d',{willReadFrequently:true});
  c.drawImage(image,0,0,256,160);
  const d=c.getImageData(0,0,256,160).data;
  return (u,v)=>{
    const k=4*(round(clamp(u,0,1)*255)+round(clamp(v,0,1)*159)*256);
    return [d[k],d[k+1],d[k+2]];
  };
}
function read(images) {
  const bird=scan(images[0]), stone=scan(images[1]);
  const plumage=[],bands=[],outline=[];
  for(let i=0;i<128;i++){
    // A horizontal traverse cuts across the light and dark feather barbs.
    const u=i/127;
    plumage.push(bird?bird(.23+u*.51,.45+.26*sin(u*10)):[170,182,84]);
    // The central section crosses the alternating blue and ivory strata.
    const rgb=stone?stone(.54,.13+.58*u):[110,160+50*sin(u*38),185];
    bands.push((rgb[0]+2*rgb[1]+rgb[2])/1020);
    let y=.3-.16*sin(u*PI);
    if(stone){
      y=0;
      while(y<.6&&stone(.1+.8*u,y)[0]>213)y+=1/160;
    }
    outline.push(y);
  }
  return {plumage,bands,outline};
}
function gradient(c,stops){
  const g=c.createLinearGradient(0,1.3,0,-1.18);
  stops.forEach(([n,color])=>g.addColorStop(n,color));
  return g;
}
function eye(c,data,phase){
  const {outline,bands}=data;
  // Each stratum narrows toward the quill. The stone silhouette supplies
  // the same asymmetric deviation at every radius, as in a cut geode.
  function ring(radius,fill,y=0,shape=1){
    c.beginPath();
    for(let i=0;i<100;i++){
      const a=TAU*i/100, k=round(63.5+63.5*cos(a+phase));
      const s=radius*(1+.47*(.23-outline[k])+.028*sin(a*3+phase));
      c.lineTo(s*cos(a)*(1-.23*sin(a)),y+shape*s*sin(a)*1.17);
    }
    c.closePath();c.fillStyle=fill;c.fill();
  }
  c.save();c.translate(0,-.39);c.scale(1.08,1.08);
  ring(.64,'#152d1d');
  ring(.61,'#f9ce64');
  ring(.581,'#493614');
  ring(.56,'#c17c25');
  for(let i=0;i<16;i++){
    const m=bands[8+i*6];
    ring(.55-i*.009,'rgb('+round(68+182*m)+' '+round(29+158*m)+' '+round(9+49*m)+')');
  }
  ring(.417,'#dbe67c',-.005);
  ring(.382,'#028675',-.021);
  ring(.355,'#33ecda',-.019);
  ring(.33,'#0e84c1',-.016);
  ring(.3,'#094192',-.015);
  ring(.26,'#141955',-.045);
  ring(.227,'#08182d',-.086,.93);
  c.beginPath();
  c.moveTo(-.16,.18);c.quadraticCurveTo(0,.19,.045,-.026);
  c.quadraticCurveTo(.07,.22,.17,.2);c.lineTo(.02,.285);
  c.fillStyle='#102778';c.fill();
  c.restore();
}
function plume(data,key,hasEye){
  const rand=random(83743+key*778821), phase=rand()*TAU;
  const cv=document.createElement('canvas');
  cv.width=256;cv.height=350;
  const c=cv.getContext('2d',{willReadFrequently:true});
  c.translate(128,175);c.scale(78,78);
  // A dark underwing separates an individual feather from the row below.
  c.beginPath();c.moveTo(0,1.28);
  c.bezierCurveTo(-1.35,-.1,-1.08,-1.23,0,-1.27);
  c.bezierCurveTo(1.08,-1.23,1.35,-.1,0,1.28);
  c.fillStyle=gradient(c,[[0,'#05352f'],[.38,'#01514b'],[.74,'#003631'],[1,'#001719']]);
  c.fill();
  const shade=key%3;
  const tones=[
    ['#0f7799','#08b88e','#e5de43','#fcdfa0'],
    ['#0638b5','#0989c3','#3bf9c3','#d2da5b'],
    ['#017582','#d2aa3a','#eac64e','#ffc95b']
  ][shade];
  const sheen=gradient(c,[[0,'#0b393b'],[.21,tones[0]],[.41,tones[1]],[.63,tones[2]],[1,tones[3]]]);
  const branches=[];
  for(const side of [-1,1]){
    for(let i=0;i<=92;i++){
      const u=i/92, a=u*2.29, rgb=data.plumage[(i+key*9)%128];
      const strength=(rgb[0]+rgb[1]*2+rgb[2])/1020;
      const extension=.87+.13*strength+.14*rand()+.085*sin(11*u+phase);
      const x=side*extension*sin(a)*(.97+.08*sin(u*9+phase)), y=-1.31*cos(a)*extension-.045;
      const start=-.52+1.97*u, spill=i%9===0?.12*rand():0;
      const tip=1+spill;
      const line=[0,start, x*.25,start-.19, x*.95,y+.6,x*tip,y-spill];
      branches.push({line,rgb,strength});
    }
  }
  c.lineCap='round';
  const draw=(line,color,width)=>{
    c.beginPath();c.moveTo(line[0],line[1]);
    c.bezierCurveTo(...line.slice(2));
    c.strokeStyle=color;c.lineWidth=width;c.stroke();
  };
  for(const {line,rgb,strength} of branches){
    const [r,g,b]=rgb;
    draw(line,'rgb('+r+' '+g+' '+b+')',.042);
    c.globalAlpha=.63+.35*strength;
    draw(line,sheen,.037);
    c.globalAlpha=.3+.52*rand();
    draw(line,rand()<.35?'#e3ed99':'#001a23',.009);
    c.globalAlpha=1;
  }
  // A few long unpaired filaments escape the silhouette.
  for(let i=0;i<28;i++){
    const side=i%2?1:-1,b=rand(),x=side*(1.02+.39*rand()),y=b*1.65-.25;
    const q=rand()*.5;
    draw([0,y,x*.41,y-.26,x*1.17,y-.86,x*(.59+q),y-1.38-q],
      ['#ffe272','#459a78','#59e7df','#03bd95'][i%4],.009+.009*rand());
  }
  if(hasEye)eye(c,data,phase);
  return cv;
}

let cache;
function instrument(images){
  const a=images[0]?.naturalWidth?images[0].src:null,b=images[1]?.naturalWidth?images[1].src:null;
  if(cache&&a===cache.a&&b===cache.b)return cache;
  const data=read(images);
  const stamps=Array.from({length:7},(_,i)=>plume(data,i,i>=5));
  return cache={a,b,data,stamps};
}

// Subdivide by travelled distance. Reverse a descending stem so its fan opens
// towards the top of the sheet, regardless of the source's stroke order.
function walk(input,step){
  const line=input.at(-1)[1]>input[0][1]?input.slice().reverse():input;
  const dist=[0];
  for(let i=1;i<line.length;i++){
    dist.push(dist[i-1]+hypot(line[i][0]-line[i-1][0],line[i][1]-line[i-1][1]));
  }
  const n=max(1,round(dist.at(-1)/step)),points=[];
  let i=1;
  for(let j=0;j<=n;j++){
    const d=j/n*dist.at(-1);
    while(i<line.length-1&&dist[i]<d)i++;
    const u=(d-dist[i-1])/(dist[i]-dist[i-1]||1),a=line[i-1],b=line[i];
    points.push([a[0]+u*(b[0]-a[0]),a[1]+u*(b[1]-a[1])]);
  }
  return points;
}
window.WritnIris=function(c,{w,h,lines,r,seed=42,pointer,images=[],time=0}){
  const rand=random(seed), {data,stamps}=instrument(images);
  const tx=pointer?pointer.x/w-.5:0, ty=pointer?pointer.y/h-.5:0;
  const breeze=tx*1.6+time*.45;
  c.save();
  c.fillStyle='#02262a';c.fillRect(0,0,w,h);
  // The strata continue behind the writing, stretched to the width of a page.
  for(let j=0;j<86;j++){
    c.beginPath();
    for(let k=0;k<128;k++){
      const u=k/127;
      c.lineTo(u*w,h*(j/72-.1+.11*data.outline[k]+.023*sin(j*.14+u*8+breeze)));
    }
    c.strokeStyle='rgba(46,145,132,'+max(.02,data.bands[j]-.38)*.3+')';
    c.lineWidth=max(.45,h*.0012);c.stroke();
  }
  if(!(r>0)){c.restore();return;}
  c.lineJoin=c.lineCap='round';
  c.imageSmoothingEnabled=true;
  c.imageSmoothingQuality='medium';
  for(const line of lines){
    if(!line.length)continue;
    const points=line.length===1?[line[0]]:walk(line,r*.83);
    const phase=rand()*TAU;
    c.beginPath();line.forEach(p=>c.lineTo(...p));
    c.strokeStyle='#053d36';c.lineWidth=r*1.35;c.stroke();
    const n=points.length;
    const sockets=[];
    let crown;
    for(let i=0;i<n;i++){
      const [x,y]=points[i];
      const prev=points[max(0,i-1)],next=points[min(n-1,i+1)];
      const dir=atan2(next[1]-prev[1],next[0]-prev[0])+PI/2;
      const wave=sin(x/w*7+y/h*4+phase+breeze*2);
      const pull=pointer?Math.exp(-((x-pointer.x)**2+(y-pointer.y)**2)/(r*r*16)):0;
      const yaw=dir+.17*wave+.09*(i%2?1:-1)+.35*tx+.48*pull;
      const scale=r*(.94+rand()*.1+.08*wave+.13*pull);
      const eyeHere=i===n-1;
      const key=eyeHere?5+floor(rand()*2):floor(rand()*5);
      const stamp=stamps[key];
      const place=()=>{
        c.save();
        c.translate(x,y);c.rotate(yaw);
        c.scale(scale*(1-.28*ty),scale*(.84+.1*cos(i+phase)+.18*pull));
        c.drawImage(stamp,-128/78,-175/78,256/78,350/78);
        c.restore();
      };
      if(eyeHere)crown=place;else place();
      sockets.push([x,y]);
    }
    if(n<3){crown();continue;}
    c.beginPath();
    for(let i=0;i<n-1;i++){
      const [a,b]=sockets[i],[x,y]=sockets[i+1];
      if(!i)c.moveTo(a,b);
      c.quadraticCurveTo(a,b,(a+x)/2,(b+y)/2);
    }
    c.strokeStyle='#09433d';c.lineWidth=.058*r;c.stroke();
    c.strokeStyle='#f6cb76';c.lineWidth=.021*r;c.stroke();
    crown();
  }
  c.restore();
};
})();
