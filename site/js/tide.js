/* A sung waterfall. A neutral polyline is the thalweg of each current.
   Offset banks split and rejoin along its length. Four lines of square
   notation connect the circles and carry the rhythm of the typed text. */
(() => {
  'use strict';
  const {PI, cos, sin, hypot, min, max, floor, exp} = Math, turn = 2 * PI;
  const textures = new WeakMap();
  const random = seed => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const clamp = (v,a,b) => min(b,max(a,v));
  function stock(img) {
    if (!img?.naturalWidth) return null;
    if (textures.has(img)) return textures.get(img);
    const cv = document.createElement('canvas');
    cv.width = 720; cv.height = 430;
    const ctx = cv.getContext('2d');
    // The uninscribed page margin is our paper. Mirror alternate strips to
    // keep a continuous fibre pattern, then add the grain of the printing.
    for (let j = 0; j < 4; j++) {
      ctx.setTransform(1,0,0,j%2 ? -1 : 1,0,110*(j+j%2));
      ctx.drawImage(img,img.naturalWidth*.28,img.naturalHeight*.8,img.naturalWidth*.64,img.naturalHeight*.15,0,0,720,110);
    }
    const pix = ctx.getImageData(0,0,720,430), data = pix.data, rnd = random(3831);
    for (let i=0; i<data.length; i+=4) {
      const grit = (rnd()+rnd()+rnd()-1.5)*11;
      data[i] = 167 + data[i]*.36 + grit;
      data[i+1] = 151 + data[i+1]*.38 + grit;
      data[i+2] = 117 + data[i+2]*.46 + grit;
    }
    ctx.putImageData(pix,0,0);
    textures.set(img,cv);
    return cv;
  }

  // Preserve the original joins while sampling long straight runs densely
  // enough for the narrower channels to meander.
  function sample(points, step) {
    const out = [points[0]];
    for (let i=1;i<points.length;i++) {
      const a=points[i-1],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1];
      const n=Math.ceil(hypot(dx,dy)/step);
      for(let k=1;k<=n;k++)out.push([a[0]+dx*k/n,a[1]+dy*k/n]);
    }
    return out;
  }

  window.WritnTide = function (c, scene) {
    const {w,h,lines,images=[],text='',seed=42,pointer}=scene;
    const r=max(.5,scene.r), u=min(w/2.1,h)/560, t=scene.time||0;
    const deep='#142e43',ink='#1b3851',blue='#206088', pale='#97c5c9', light='#fff2d0', gold='#b6883c', red='#be3725';
    const paper=stock(images[1]),falls=images[0],rnd=random(seed);
    const phase=(seed*.71684)%turn;
    const reach=max(r*4,u*116),p=pointer;
    const touch=(x,y)=>p?exp(-((x-p.x)**2+(y-p.y)**2)/(reach*reach)):0;
    const wave=(x,y)=>sin(x/(u*81)-t*.59+phase+y/(u*122))*.68+sin(x/(u*31)+t*.71)*.32;
    c.save();
    c.lineJoin=c.lineCap='round';
    c.fillStyle='#f3e7cb'; c.fillRect(0,0,w,h);
    if (paper) c.drawImage(paper,0,0,w,h);

    function stroke(points,color,width,close=false) {
      c.beginPath();
      for(const pt of points)c.lineTo(pt[0],pt[1]);
      if(close)c.closePath();
      c.lineWidth=width; c.strokeStyle=color; c.stroke();
    }
    function fill(points,color) {
      c.beginPath();
      for(const pt of points)c.lineTo(pt[0],pt[1]);
      c.fillStyle=color;c.fill();
    }
    function circle(x,y,a,color) {
      c.beginPath(); c.arc(x,y,a,0,turn); c.fillStyle=color;c.fill();
    }
    function ring(x,y,a,color,d) {
      c.beginPath(); c.arc(x,y,a,0,turn); c.strokeStyle=color;c.lineWidth=d;c.stroke();
    }
    function strip(top,bottom,color) {
      c.beginPath();
      for(const pt of top)c.lineTo(pt[0],pt[1]);
      for(let i=bottom.length-1;i>=0;i--)c.lineTo(bottom[i][0],bottom[i][1]);
      c.fillStyle=color;c.fill();
    }
    const valid = lines.filter(line=>line?.length);
    let left=w,right=0,top=h,base=0;
    for(const line of valid)for(const [x,y] of line) {
      left=min(left,x); right=max(right,x); top=min(top,y); base=max(base,y);
    }
    if(!valid.length){left=w*.17;right=w*.83;top=h*.28;base=h*.65;}
    const poolX=clamp(left+.04*w,.113*w,.29*w),poolY=clamp(top-r*.45,h*.123,h*.24);
    const poolR=min(h*.164,w*.145),sunX=w*.882,sunY=h*.188,sunR=u*48;
    // Two differently inked circular impressions. Cut the source whirlpool
    // directly from the coloured woodblock, at its original aspect ratio.
    circle(sunX,sunY,sunR,red);ring(sunX,sunY,sunR+4*u,gold,1.2*u);
    for(let j=0;j<75;j++){
      const a=rnd()*turn,s=Math.sqrt(rnd())*sunR;
      circle(sunX+cos(a)*s,sunY+sin(a)*s,u*rnd()*1.7,'#f0c48862');
    }
    const staff=(x,n)=>{
      const v=x/w, roll=touch(x,poolY);
      return poolY + (sunY-poolY)*v + .055*h*sin(v*turn+phase*.12)
        +u*(n-1.5)*(10+4*cos(v*7+t*.32))+u*wave(x,n*10*u)*5+(p ? roll*(x-p.x)*.18 : 0);
    };
    // The note patterns come from character codes, so transcribing a word
    // also changes the cadence of the line above it.
    for(let j=0;j<4;j++) {
      const points=[];
      for(let i=0;i<=180;i++){const x=i*w/180;points.push([x,staff(x,j)]);}
      stroke(points,j===2?red:'#ab633e',u*(j===2?1.6:1));
    }
    for(let i=0;i<max(10,min(25,text.length*3));i++) {
      const code=text.charCodeAt(i%max(text.length,1))||67;
      const x=(i+.6)*w/max(10,min(25,text.length*3)),j=(code+i)%4;
      if(Math.abs(x-poolX)<poolR*.95||Math.abs(x-sunX)<sunR*1.06)continue;
      const y=staff(x,j), d=(j<2?1:-1)*u;
      const tint=i%5===2?red:deep;
      c.save();c.translate(x,y);c.rotate(-.08);
      c.fillStyle=tint;c.fillRect(-4*u,-3.6*u,8*u,7.2*u);
      if(code%2)stroke([[3*u,0],[3*u,19*d]],tint,1.5*u);
      if(code%3===1){
        stroke([[0,0],[12*u,9*d]],tint,4*u);
        c.fillRect(9*u,9*d-3.5*u,7*u,7*u);
      }
      c.restore();
    }

    ring(poolX,poolY,poolR+5*u,gold,1.2*u);circle(poolX,poolY,poolR,ink);
    if(falls?.naturalWidth){
      c.save(); c.beginPath();c.arc(poolX,poolY,poolR,0,turn);c.clip();
      const a=falls.naturalWidth/960,b=falls.naturalHeight/1365;
      c.drawImage(falls,443*a,147*b,272*a,272*b,poolX-poolR,poolY-poolR,poolR*2,poolR*2);
      c.restore();
    }
    ring(poolX,poolY,poolR,deep,2*u);

    // Separate channels share a centreline. The tidal motion changes the
    // transverse spacing of the engraved ridges along the pen's arc length.
    function river(path,radius,id,branch=false) {
      const line=sample(path,max(2.5*u,radius*.15)), n=line.length;
      if(n<2) {circle(line[0][0],line[0][1],radius,deep);return;}
      const a=id*4.78+phase, local=[];
      let length=0;
      for(let j=0;j<n;j++){
        const [x,y]=line[j],l=line[max(0,j-3)],q=line[min(n-1,j+3)];
        if(j)length+=hypot(x-line[j-1][0],y-line[j-1][1]);
        const dx=q[0]-l[0],dy=q[1]-l[1],norm=hypot(dx,dy)||1;
        const pulse=touch(x,y), s=length/max(4*u,radius);
        const width=radius*(.936+.052*cos(s*.86+a)+.078*pulse);
        local.push({x,y,nx:-dy*width/norm,ny:dx*width/norm,s,
          swell:.22*sin(s*1.3+a-t*.8)+.13*sin(s*.67-t*1.04)+.14*pulse*sin(s-t*1.7)});
      }
      function bank(v){
        return local.map(({x,y,nx,ny,s,swell})=>{
          const f=v+(1-v*v)*(swell+.082*sin(s*1.71+v*7+t*.51+a));
          return [x+nx*f,y+ny*f];
        });
      }
      // Leave small areas of unprinted stock at crossings, like the white
      // seams between blocks in a register print.
      if(!branch)stroke(line,light,radius*2.06);
      stroke(line,deep,radius*1.91);
      stroke(line,blue,radius*1.75);
      const tones=branch?
        [[-.82,-.59,pale],[-.34,-.2,light],[-.05,.43,ink],[.55,.68,light]]:
        [[-.89,-.76,pale],[-.73,-.67,light],[-.65,-.52,deep],[-.47,-.38,pale],
          [-.34,-.18,ink],[-.16,-.04,light],[-.04,.12,pale],[.12,.29,deep],
          [.34,.39,light],[.46,.65,pale],[.68,.78,deep],[.78,.82,light]];
      for(const [v,b,color] of tones)strip(bank(v),bank(b),color);
      if(branch)return;
      const bright=bank(.55);
      stroke(bright,ink,max(.42*u,radius*.021));
      // The thin vermilion register carries the same beat as the notes.
      const thread=bank(-.58);
      for(let k=0;k<n-8;k+=39) {
        if((k+id)%3!==2)continue;
        const run=thread.slice(k,k+23);
        stroke(run,light,radius*.085);
        stroke(run,red,radius*.045);
        const [x,y]=thread[k], s=radius*.115;
        fill([[x-s,y],[x,y-s],[x+s,y],[x,y+s]],red);
      }
      for(let k=0;k<n;k+=6){
        const p=bright[k];
        if(k%18===0)circle(p[0],p[1],radius*.04,light);
      }
      for(const j of [0,n-1]){
        const here=local[j];
        const angle=Math.atan2(here.ny,here.nx)+(j?0:PI);
        for(let k=0;k<5;k++){
          c.beginPath();
          c.arc(here.x,here.y,radius*(.22+.145*k),angle+PI,angle+2*PI);
          c.strokeStyle=[ink,light,deep,pale,ink][k];c.lineWidth=radius*(k%2?.046:.096);
          c.stroke();
        }
      }
    }

    // Let the print's circular headwater spill into the highest stroke.
    const routes=valid.map((path,i)=>sample(path,max(r*.38,4*u)).map(([x,y])=>{
      const f=touch(x,y), damp=min(r,58*u);
      return [x+damp*(.19*sin(y/(u*72)+t*.52+phase)+f*.42*sin(y/(u*52)+t)),
        y+damp*(.24*wave(x,y)+f*.4*cos(x/(u*67)-t))];
    }));
    const points=routes.flat();
    function nearest(x,y){
      let found=null,score=Infinity;
      for(const p of points){
        const d=(p[0]-x)**2+(p[1]-y)**2;
        if(d<score){score=d;found=p;}
      }
      return found;
    }
    function bend(a,b,c,d) {
      return Array.from({length:42},(_,j)=>{
        const f=j/41,u=1-f;
        return [0,1].map(k=>u**3*a[k]+3*u*u*f*b[k]+3*u*f*f*c[k]+f**3*d[k]);
      });
    }
    const from=nearest(poolX,poolY+poolR);
    if(from)river(bend([poolX,poolY+.59*poolR],[poolX+poolR*.3,poolY+poolR],[from[0]-r,from[1]+r],from),min(poolR*.31,r*.64),41,true);
    // A continuous lower stream joins the downstrokes into the same pool.
    const tide=x=>.91*h+u*(10*sin(x/(u*74)-t*.49)+8*wave(x,h));
    const bed=Array.from({length:185},(_,i)=>{const x=w*(i/180-.01);return [x,tide(x)];});
    const fallsAt=[];
    for(const path of routes){
      let low=path[0];
      for(const p of path)if(p[1]>low[1])low=p;
      if(low[1]<base-1.5*r||fallsAt.some(x=>Math.abs(low[0]-x)<2.3*r))continue;
      const [x,y]=low,dx=u*(45+45*rnd());
      fallsAt.push(x);
      const bottom=tide(x+dx), drop=min(r*.65,h*.043),sign=rnd()<.5?1:-1;
      // Individual falling strands turn into the basal stream. Their
      // unequal lengths and divergent banks carry them past the frame.
      for(let j=-9;j<=9;j++){
        const drift=j*drop/9,depth=bottom+drift*.78;
        const sail=bend([x+drift,y],[x+drift*.56,y+r*1.6],
          [x+drift*1.22-sign*dx*.24,depth],[x+sign*dx*.84,depth]);
        const tail=bend(sail.at(-1),[x+sign*dx*1.66,depth],
          [x+sign*dx*2.13,depth+drift*1.05],[x+sign*(dx*3.7+drift),h+3*u]);
        stroke(sail.concat(tail),[blue,deep,light,pale,ink,blue,light][(j+9)%7],drop*(.088+.097*rnd()));
      }
    }
    for(let j=0;j<12;j++){
      const band=bed.map(([x,y])=>[x,y+u*(j*4.1-14+3*sin(x/(94*u)-j*.7+t*.29))]);
      stroke(band,[ink,blue,pale,gold,blue,deep][j%6],u*[.65,2,3.8,.78,1.2,1.7][j%6]);
    }
    for(const x of fallsAt){
      const y=tide(x);
      for(let j=0;j<37;j++){
        const xx=x+u*100*(rnd()-.5),yy=y-u*(8+21*rnd()+3*sin(j+t));
        const radius=u*(1+3.8*rnd());
        circle(xx,yy,radius+.78*u,blue);
        circle(xx,yy,radius,light);
      }
    }
    for(let i=0;i<routes.length;i++)river(routes[i],r,i);

    // The cloth grain of the woodblock runs through the entire new print.
    if(falls?.naturalWidth){
      c.save();c.globalAlpha=.145;c.globalCompositeOperation='soft-light';
      c.drawImage(falls,0,0,w,h);
      c.restore();
    }
    c.restore();
  };
})();
