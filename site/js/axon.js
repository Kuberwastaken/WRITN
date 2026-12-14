/* Axon · Kuber's notebook alphabet, 14 December 2026.
   A letter is a walk on the edges of a cube. In the reading view two
   opposite corners coincide. The guide is never part of the drawing. */
(() => {
'use strict';
const {cos,sin,min,max,sqrt,PI,abs}=Math;
// Clockwise from the top. 0 is the projected centre. A stroke that goes
// through it switches between near and far only when its edges require it.
const routes={
  A:'56123 602', B:'104 12034', C:'216543', D:'123401',
  E:'1654 50', F:'104 12 03', G:'2165430',
  H:'654 502 123', I:'104', J:'2345', K:'104 203', L:'1043',
  M:'56023', N:'56032', O:'1234561', P:'40120', Q:'1234561 03',
  R:'561206 03', S:'2160345', T:'612 104', U:'65432',
  V:'65401', W:'65432 104', X:'603 205', Y:'604 02', Z:'12054',
  1:'6104', 2:'612054', 3:'1234 20', 4:'6502 104', 5:'165034',
  6:'21654305', 7:'61234', 8:'061205430', 9:'54321602', 0:'1234561 603',
  '.':'4', ',':'45', ':':'1 4', '!':'10 4', '?':'6120 4',
  '-':'60', '+':'104 602', '/':'502', '\\':'603', '=':'61 43',
  '*':'104 205 603', "'":'12', '"':'61 12', '(':'1654', ')':'1234',
  '<':'165', '>':'123', '_':'543'
};
const corners=[[1,1,0],[0,0,0],[1,0,0],[1,0,1],[1,1,1],[0,1,1],[0,1,0],[0,0,1]];
const edgeList=Object.create(null);
function paths(ch){return (routes[ch.toUpperCase()]||routes['?']).split(' ');}
function edges(ch){
  if(edgeList[ch])return edgeList[ch];
  const set=new Set(),result=[];
  for(const path of paths(ch)){
    if(path.length===1)result.push([+path,+path]);
    for(let i=1;i<path.length;i++){
      let a=+path[i-1],b=+path[i];
      if(!a && b%2)a=7;
      if(!b && a%2)b=7;
      const id=min(a,b)*8+max(a,b);
      if(!set.has(id)){result.push([a,b]);set.add(id);}
    }
  }
  return edgeList[ch]=result;
}
const colours={
  cobalt:['#3251ff','#0a187c','#96b6ff'],
  graphite:['#454a51','#151719','#aeb4ba'],
  copper:['#eb5729','#8c2313','#ffc063']
};
const defaults={yaw:0,pitch:0,weight:14,space:25,finish:'cobalt'};
function settings(args){
  const o={...defaults};
  for(const [key,lo,hi] of [['yaw',-36,36],['pitch',-30,30],['weight',3,33],['space',0,70]]){
    if(args.has(key)&&Number.isFinite(+args.get(key)))o[key]=max(lo,min(hi,+args.get(key)));
  }
  if(Object.hasOwn(colours,args.get('finish')))o.finish=args.get('finish');
  return o;
}
// Orthographic view. Columns form an orthonormal frame. The vertical axis
// points down on screen, and larger z values are closer to the observer.
function camera(yaw,pitch){
  const a=PI/180*yaw,b=PI/180*pitch;
  return [[sqrt(.5),1/sqrt(6),1/sqrt(3)],[-sqrt(.5),1/sqrt(6),1/sqrt(3)],[0,sqrt(2/3),-1/sqrt(3)]].map(([x,y,z])=>{
    const u=x*cos(a)+z*sin(a),v=z*cos(a)-x*sin(a);
    return [u,y*cos(b)-v*sin(b),v*cos(b)+y*sin(b)];
  });
}
function project(p,frame){
  return [0,1,2].map(j=>frame.reduce((v,axis,i)=>v+(p[i]-.5)*axis[j],0));
}
function palette(finish,frame){
  return colours[finish].map((hex,i)=>{
    const light=frame[i], tilt=(light[0]-light[1])*.16;
    const n=parseInt(hex.slice(1),16);
    return [n>>16,(n>>8)&255,n&255].map(x=>min(255,Math.round(x*(1-tilt*.55))));
  });
}
// A corner block and each of its outgoing rails occupy disjoint regions.
// Their common end faces are omitted. The painter order is the topological
// order along the three viewing axes, including when a face turns away.
function mesh(ch,frame,weight){
  const half=weight/200, nodes=new Map(),parts=[];
  for(const [a,b] of edges(ch)){
    for(const id of [a,b])if(!nodes.has(id))nodes.set(id,new Set());
    if(a===b)continue;
    const axis=corners[a].findIndex((v,i)=>v!==corners[b][i]);
    nodes.get(a).add(axis);nodes.get(b).add(axis);
    const centre=corners[a].slice(),size=[half,half,half];
    centre[axis]=.5;size[axis]=.5-half;
    parts.push({centre,size,omit:new Set([axis])});
  }
  for(const [id,joins] of nodes){
    const centre=corners[id];
    const omit=new Set([...joins].filter(i=>Boolean(centre[i])!==(frame[i][2]>0)));
    parts.push({centre,size:[half,half,half],omit});
  }
  for(const p of parts)p.position=project(p.centre,frame);
  parts.sort((a,b)=>a.position[2]-b.position[2]);
  const faces=[];
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  for(const {size,position,omit} of parts){
    for(let i=0;i<3;i++){
      if(omit.has(i)||abs(frame[i][2])<1e-6)continue;
      const j=(i+1)%3,k=(i+2)%3;
      const sign=frame[i][2]>0?1:-1;
      const poly=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>{
        const p=position.map((q,l)=>q+sign*frame[i][l]*size[i]+u*frame[j][l]*size[j]+v*frame[k][l]*size[k]);
        left=min(left,p[0]);right=max(right,p[0]);top=min(top,p[1]);bottom=max(bottom,p[1]);return p;
      });
      faces.push({axis:i,poly});
    }
  }
  // A walk can pass through the centre to an edge on the opposite face.
  // Join the front and rear hubs along the viewing axis with a hexagonal
  // section. It is completely hidden at the reading angle.
  if(nodes.has(0)&&nodes.has(7)){
    const ring=[1,2,3,4,5,6].map(id=>{
      const p=corners[id], height=p[0]+p[1]-p[2];
      return p.map((x,i)=>(x-.5-(i===2?-1:1)*(height-.5)/3)*half*1.5);
    });
    const near=ring.map(pt=>project(pt.map((x,i)=>x+corners[0][i]),frame));
    const far=ring.map(pt=>project(pt.map((x,i)=>x+corners[7][i]),frame));
    const bridge=[];
    for(let j=0;j<6;j++){
      const k=(j+1)%6;
      const poly=[far[j],far[k],near[k],near[j]];
      bridge.push({poly,axis:[1,0,2,0,2,1][j]});
    }
    const depth=f=>f.poly.reduce((sum,q)=>sum+q[2],0);
    bridge.sort((a,b)=>depth(a)-depth(b));
    const index=faces.findIndex(f=>depth(f)>0);
    faces.splice(index<0?faces.length:index,0,...bridge);
  }
  return {faces,left,right,top,bottom};
}
function arrange(text,w,h,opts={}){
  const o={...defaults,...opts},frame=camera(o.yaw,o.pitch),inks=palette(o.finish,frame);
  const cache=new Map(), gap=o.space/100;
  const chunks=text.toUpperCase().split(/(\n| +)/).filter(Boolean).map(word=>{
    if(word==='\n')return null;
    if(word[0]===' ')return {space:word.length*.85};
    const letters=Array.from(word,ch=>{
      if(!cache.has(ch))cache.set(ch,mesh(ch,frame,o.weight));
      return cache.get(ch);
    });
    return {letters,width:letters.reduce((n,l)=>n+l.right-l.left+gap,0)-gap};
  });
  // Preserve short words as a unit. Split longer strings only if it produces
  // a larger legible setting. All the symbols sit on the same cube centre.
  let best=null;
  const leading=2.25;
  for(let measure=0;measure<=text.length;measure++){
    const wrap=measure===text.length?Infinity:measure*.95;
    const rows=[{letters:[],w:0}];
    let row=rows[0],blank=0;
    const newline=()=>{row={letters:[],w:0};rows.push(row);blank=0;};
    for(const chunk of chunks){
      if(!chunk){newline();continue;}
      if(chunk.space){blank+=chunk.space;continue;}
      if(row.w&&row.w+blank+chunk.width>wrap)newline();
      for(const shape of chunk.letters){
        const width=shape.right-shape.left;
        if(row.w&&row.w+gap+width>wrap&&chunk.letters.length>7)newline();
        const x=row.w+(row.w?gap+blank:0);
        row.letters.push({shape,x:x-shape.left});row.w=x+width;blank=0;
      }
    }
    const W=max(.1,...rows.map(r=>r.w)),H=2+(rows.length-1)*leading;
    const scale=min(w*.905/W,h*.84/H);
    const score=scale*(1-.14*rows.reduce((s,r)=>s+(1-r.w/W)**2,0)/rows.length);
    if(!best||score>best.score)best={score,rows,scale};
  }
  const {scale,rows}=best,faces=[];
  rows.forEach((row,j)=>{
    for(const {shape,x} of row.letters){
      for(const face of shape.faces){
        faces.push({axis:face.axis,poly:face.poly.map(([u,v,z])=>[
          w/2+(x+u-row.w/2)*scale,h/2+(v+(j-(rows.length-1)/2)*leading)*scale,z*scale
        ])});
      }
    }
  });
  return {faces,scale,inks,w,h};
}
function paint(c,scene){
  const {faces,inks,scale,w,h}=scene;
  c.save();c.fillStyle='#edece6';c.fillRect(0,0,w,h);
  // Ink on the ground plane is projected from the same geometry as the bars.
  if(faces.length){
    const shadow=new Path2D();
    for(const {poly} of faces){
      poly.forEach(([x,y,z],i)=>{
        const d=scale*1.04+z;
        shadow[i?'lineTo':'moveTo'](x+d*.044,y+d*.088);
      });shadow.closePath();
    }
    c.save();c.filter='blur('+max(1,.034*scale)+'px)';c.fillStyle='#22295b36';c.fill(shadow);c.restore();
  }
  c.lineJoin='round';c.lineWidth=min(1,scale*.009);
  for(const {axis,poly} of faces){
    c.beginPath();
    poly.forEach(([x,y],i)=>c[i?'lineTo':'moveTo'](x,y));c.closePath();
    c.strokeStyle=c.fillStyle='rgb('+inks[axis].join(',')+')';c.fill();c.stroke();
  }
  c.restore();
}
function svg(scene){
  const {w,h,faces,inks}=scene;
  const polys=faces.map(({axis,poly})=>{
    const fill='rgb('+inks[axis].join(',')+')';
    return '<polygon fill="'+fill+'" stroke="'+fill+'" stroke-width=".6" stroke-linejoin="round" points="'+
      poly.map(([x,y])=>x.toFixed(2)+','+y.toFixed(2)).join(' ')+'"/>';
  });
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'">'+polys.join('')+'</svg>';
}
// The same routes can drive the other Studio tools. Match the projection
// exactly, including the narrow letters and the short M, N and X.
function strokes(){
  const frame=camera(0,0),output={};
  for(const ch of Object.keys(routes)){
    const raw=paths(ch).map(path=>Array.from(path,id=>{
      const [x,y]=project(corners[+id],frame);
      return [x*50*sqrt(1.5),50+y*50*sqrt(1.5)];
    }));
    const xs=raw.flat().map(p=>p[0]),left=min(...xs);
    const lines=raw.map(points=>{
      const line=[];
      let last=null;
      for(const [x,y] of points){
        if(last){
          const n=Math.ceil(Math.hypot(x-last[0],y-last[1])/1.3);
          for(let j=0;j<n;j++)line.push([last[0]+j/n*(x-last[0])-left,last[1]+j/n*(y-last[1])]);
        }
        last=[x,y];
      }
      line.push([last[0]-left,last[1]]);
      if(line.length===1)line.push([line[0][0],line[0][1]+1]);
      return line;
    });
    const g={lines,w:max(...xs)-left,pressure:.8};
    output[ch]=output[ch.toLowerCase()]=g;
  }
  return output;
}
window.WritnAxon={strokes,routes,edges,corners,camera,project,defaults,settings,arrange,paint,svg};
})();
