/* Cyanotype garden. The specimen is read once as an opacity mask and
   the backlit leaf as a vein map. Both source files stay unmodified. */
(() => {
'use strict';
const {sin, cos, PI, max, min, hypot, atan2, exp} = Math;
const tau = 2*PI;
const clamp = v => min(1,max(0,v));
function random(n) {
  return () => {
    n = (Math.imul(n,1664525) + 1013904223) >>> 0;
    return n/4294967296;
  };
}
function sheet(w,h) {
  const cv = document.createElement('canvas');
  cv.width=w; cv.height=h;
  return cv.getContext('2d');
}
function recast(c, convert) {
  const {width:w,height:h}=c.canvas;
  const frame=c.getImageData(0,0,w,h), p=frame.data;
  for(let j=0;j<h;j++) for(let i=0;i<w;i++) convert(p,(j*w+i)*4,i,j);
  c.putImageData(frame,0,0);
}
const cache=new WeakMap();
function negatives(algae,leaf) {
  const key=algae||leaf||window, prev=cache.get(key);
  if(prev && prev.leaf===leaf)return prev;
  const rnd=random(1651);
  const specimen=sheet(366,396);
  if(algae) {
    specimen.drawImage(algae,108,153,732,792,0,0,366,396);
    recast(specimen,(p,i)=>{
      const a=clamp((p[i]-69)/95);
      p[i]=180+67*a;p[i+1]=226+26*a;p[i+2]=246;p[i+3]=255*a;
    });
  }
  // The fine vein mesh of Ficus religiosa. Lift the yellow channels
  // around the rib into a silver deposit against the darker tissue.
  const tissue=sheet(512,300);
  if(leaf)tissue.drawImage(leaf,252,274,693,322,0,0,512,300);
  recast(tissue,(p,i,x,y)=>{
    const light=p[i]/255, rib=clamp((p[i]-125)*.013);
    const lum=.10+.34*light+.45*rib+.11*sin(PI*x/510)+.035*(rnd()-.5);
    p[i]=25+225*lum;p[i+1]=91+166*lum;p[i+2]=158+102*lum;p[i+3]=255;
  });
  const leaves=[];
  for(let i=0;i<10;i++){
    const f=sheet(240,112), s=i%2?-1:1, dy=s*(13+rnd()*14);
    const edge=new Path2D();
    edge.moveTo(2,56);
    edge.bezierCurveTo(49,8,136,6+dy,237,56+dy);
    edge.bezierCurveTo(146,94+dy,77,113,2,56);
    f.save();f.clip(edge);
    f.drawImage(tissue.canvas,Math.floor(rnd()*246),Math.floor(rnd()*158),260,136,0,0,240,112);
    f.globalAlpha=.08+.36*rnd();f.fillStyle='#e3fbfb';f.fillRect(0,0,240,112);
    f.globalAlpha=.75;f.strokeStyle='#edfbfb';f.lineWidth=2;
    f.beginPath();f.moveTo(2,56);f.quadraticCurveTo(142,57+.6*dy,237,56+dy);f.stroke();
    f.globalAlpha=.52;f.lineWidth=1.25;
    for(let u=13;u<201;u+=11+8*rnd())for(const j of [-1,1]){
      const y=56+dy*u/235;
      f.beginPath();f.moveTo(u,y);
      f.quadraticCurveTo(u+24,y+4*j,u+45+18*rnd(),y+j*62);f.stroke();
    }
    f.restore();
    f.strokeStyle='#ecfdf6';f.lineWidth=1.8;f.stroke(edge);
    leaves.push(f.canvas);
  }
  // A fixed emulsion grain keeps the paper still when plants move.
  const grain=sheet(512,384);
  recast(grain,(p,i,x,y)=>{
    const n=rnd()+rnd()+rnd()-1.5;
    const v=n*19+4*sin((x+y)*.088)*rnd()+3*cos(y*.25);
    p[i]=p[i+1]=p[i+2]=v>0?255:0;p[i+3]=Math.abs(v)*(v>0?.52:1.15);
  });
  const value={leaf,leaves,grain:grain.canvas,specimen:specimen.canvas};
  cache.set(key,value);
  return value;
}

// Arc length rather than vertex number controls leaf spacing.
function stem(points){
  const lengths=[0];
  for(let i=1;i<points.length;i++){
    lengths.push(lengths[i-1]+hypot(points[i][0]-points[i-1][0],points[i][1]-points[i-1][1]));
  }
  const length=lengths.at(-1);
  function at(d){
    if(d<=0 || length===0)return points[0];
    if(d>=length)return points.at(-1);
    let i=0,j=lengths.length-1;
    while(j-i>1){
      const k=(i+j)>>1;
      if(lengths[k]<d)i=k;else j=k;
    }
    const t=(d-lengths[i])/(lengths[j]-lengths[i]);
    return [points[i][0]*(1-t)+points[j][0]*t,points[i][1]*(1-t)+points[j][1]*t];
  }
  return {length,at};
}

window.WritnBotany=function(c,{w,h,lines,r,seed=42,images=[],pointer,time=0}) {
  const available=images.map(im=>im && im.naturalWidth!==0 ? im : null);
  const {leaves,specimen,grain}=negatives(available[0],available[1]);
  const rnd=random(seed), R=max(1.5,r), k=R/42;
  const influence=(x,y)=>pointer?exp(-((x-pointer.x)**2+(y-pointer.y)**2)/(R*R*10)):0;
  const lift=(x,y)=>.045*sin(time*.65+x*.009+y*.003)+.36*influence(x,y);
  const pale='#eaf9f3', ice='#abd9ee';
  const path=(color,width)=>{
    c.lineWidth=width;c.strokeStyle=color;c.stroke();
  };
  const dot=(x,y,rad,color)=>{
    c.beginPath();c.arc(x,y,rad,0,tau);c.fillStyle=color;c.fill();
  };
  function leaf(x,y,a,len,width,idx,opacity){
    c.save();c.translate(x,y);c.rotate(a);
    c.globalAlpha*=opacity;
    c.drawImage(leaves[idx%leaves.length],0,-width/2,len,width);c.restore();
  }
  function weed(x,y,a,len,sign,opacity){
    c.save();c.translate(x,y);c.rotate(a+PI/2-.32*sign);
    c.scale(sign*len/870,len/870);c.globalAlpha*=opacity;
    c.drawImage(specimen,-225,-768,732,792);c.restore();
  }
  function flowers(x,y,a,L,spread){
    const side=(rnd()-.5)*L*.55;
    const X=x+cos(a)*L,Y=y+sin(a)*L;
    c.globalAlpha=.85;c.beginPath();c.moveTo(x,y);
    c.quadraticCurveTo((x+X)/2+side,(y+Y)/2-side,X,Y);path(ice,max(.65,1.25*k));
    const n=18+Math.floor(rnd()*16), offset=rnd()*tau;
    for(let j=0;j<n;j++){
      const v=offset+j/n*tau, f=spread*(.38+.64*rnd());
      const tx=X+f*cos(v),ty=Y+f*sin(v);
      c.globalAlpha=.36+.5*rnd();
      c.beginPath();c.moveTo(X,Y);c.quadraticCurveTo((X+tx)*.5,(Y+ty)*.5+f*.08,tx,ty);
      path(pale,max(.38,k*.65));
      c.globalAlpha=.96;
      for(let m=-1;m<=1;m++){
        const angle=v+m*.85;
        const rad=(1.8+2.9*rnd())*k;
        const qx=tx+rad*cos(angle),qy=ty+rad*sin(angle);
        c.beginPath();c.moveTo(tx,ty);c.lineTo(qx,qy);path(pale,max(.4,.6*k));
        dot(qx,qy,max(.55,k*(.74+1.1*rnd())),pale);
      }
    }
    c.globalAlpha=1;
  }
  c.save();
  c.lineCap=c.lineJoin='round';
  c.imageSmoothingEnabled=true;
  const field=c.createRadialGradient(w*.47,h*.45,0,w*.45,h*.46,max(w,h)*.69);
  field.addColorStop(0,'#103c85');field.addColorStop(.72,'#0a2562');field.addColorStop(1,'#091d51');
  c.fillStyle=field;c.fillRect(0,0,w,h);

  const stems=lines.filter(l=>l.length).map(stem);
  const buds=[], nodes=[], tips=[];
  for(const {length,at} of stems){
    const n=max(1,Math.ceil(length/(R*.39)));
    const direction=at(0)[1]>at(length)[1]?1:-1, offset=rnd()*tau;
    for(let j=0;j<=n;j++){
      const u=j/n,d=length*u,[x,y]=at(d), [x0,y0]=at(d-R*.3),[x1,y1]=at(d+R*.3);
      const a=atan2(y1-y0,x1-x0)+(direction===1?0:PI);
      const growth=lift(x,y);
      const node={x,y,a:a+growth,j,u,v:sin(offset+d/R*1.8),vigor:influence(x,y)};
      nodes.push(node);
      if(j===0 || j===n)tips.push(node);
    }
  }
  // Contact prints caught on the same paper, like plants crossing on
  // a drying rack. Each print grows from a point on the written line.
  for(const p of nodes){
    const roll=rnd();
    if(roll<.12)weed(p.x,p.y,p.a+(rnd()-.5)*2.55,R*(2.5+3.6*rnd()+p.vigor),rnd()<.5?-1:1,.24+.24*rnd());
  }
  // Aerial roots reach through the negative space to a neighbouring stem.
  for(const t of tips){
    let target=null,dist=R*5.6;
    for(const p of nodes){
      const q=hypot(p.x-t.x,p.y-t.y);
      if(q>R*2.7 && q<dist && Math.abs(p.x-t.x)>R*2.1){dist=q;target=p;}
    }
    if(!target || target.x<t.x)continue;
    for(let j=0;j<3;j++){
      const amp=R*(.4+.38*rnd()+.15*j);
      c.globalAlpha=.2+.25*rnd();c.beginPath();c.moveTo(t.x,t.y);
      c.bezierCurveTo(t.x+R,t.y+amp,target.x-R,target.y+amp*(1+t.vigor),target.x,target.y);
      path(ice,max(.5,.86*k));
    }
  }
  c.globalAlpha=1;
  for(const {length,at} of stems){
    for(let j=0;j<8;j++){
      const offset=rnd()*tau, freq=.6+.6*rnd();
      const n=max(1,Math.ceil(length/max(1.5,R*.15)));
      c.beginPath();
      for(let i=0;i<=n;i++){
        const d=length*i/n,[x,y]=at(d),v=d/R*freq+offset;
        const width=R*(j<4?.21:.62);
        c.lineTo(x+width*cos(v),y+width*sin(v));
      }
      c.globalAlpha=.5+.35*rnd();path(j<4?ice:pale,max(.5,j<4?.07*R:.018*R));
    }
  }
  c.globalAlpha=1;
  for(const p of nodes){
    const {x,y,a,u,j,v,vigor}=p;
    if(j%3===0)weed(x,y,a+v*.8,R*(1.35+1.1*rnd()+.45*vigor),j%2?1:-1,.5+.5*rnd());
    const side=j%2?-1:1;
    const length=R*(1.01+.47*rnd()+.17*v+.62*vigor);
    leaf(x,y,a+side*(.78+.31*v+.21*rnd()),length,length*(.38+.15*rnd()+.085*v),Math.floor(rnd()*10),.68+.31*rnd());
    if(rnd()<.36)buds.push(p);
  }
  // A small second species fills the central rib with paired leaflets.
  for(const p of nodes){
    const {x,y,a,j,v,vigor}=p;
    const b=a+v*.38, l=R*(.5+.51*rnd()+.32*vigor);
    for(let side of [-1,1]){
      leaf(x,y,b+side*(.38+.2*rnd()),l,l*(.24+.18*rnd()),Math.floor(rnd()*10),.91);
    }
    if(j%3===0){
      const d=R*(.45+.3*rnd());
      c.beginPath();c.moveTo(x,y);c.lineTo(x+d*cos(a),y+d*sin(a));path(pale,max(.6,1.3*k));
      dot(x+d*cos(a),y+d*sin(a),max(.65,R*.048),pale);
    }
  }

  const heads=[];
  for(const p of buds){
    const {x,y,vigor}=p;
    const dir=atan2((y-h*.5)*1.5,x-w*.5)+(rnd()-.5)*1.65;
    // Choose planting sites independently of the pointer so opening one
    // head doesn't move the seeds on the opposite side of the page.
    const len=R*(1.2+.95*rnd()),spread=R*(.33+.4*rnd());
    const X=x+cos(dir)*len,Y=y+sin(dir)*len;
    if(X<spread || X>w-spread || Y<spread || Y>h-spread)continue;
    if(heads.some(([a,b])=>hypot(X-a,Y-b)<R*3.2))continue;
    if(nodes.some(q=>hypot(X-q.x,Y-q.y)<R*1.38))continue;
    heads.push([X,Y]);
    flowers(x,y,dir+.1*sin(time*.4+x*.01)+.24*vigor,len+.55*R*vigor,spread+.31*R*vigor);
  }
  for(let j=0;j<min(nodes.length*1.8,1300);j++){
    const p=nodes[Math.floor(rnd()*nodes.length)],a=rnd()*tau;
    const d=R*(.5+2*rnd()**3+p.vigor);
    c.globalAlpha=.18+.65*rnd();
    dot(p.x+cos(a)*d,p.y+sin(a)*d,max(.32,k*(.35+1.15*rnd()**3)),pale);
  }
  c.globalAlpha=.87;
  c.fillStyle=c.createPattern(grain,'repeat');c.fillRect(0,0,w,h);
  c.restore();
};
})();
