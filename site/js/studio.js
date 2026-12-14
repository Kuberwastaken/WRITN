/* A study pairs two source images and an interpretation of the entire line.
   All coordinates, including the pointer and the generated stroke radii, are
   in backing pixels. New studies can use any pair and provide a paint function. */
(() => {
'use strict';
const $=s=>document.querySelector(s);
const sources=[
  ['mango.png','Mango sign'],['agate.jpg','Blue lace agate'],['algae.jpg','Seaweed print'],
  ['leaf.jpg','Leaf veins'],['falls.jpg','Amida Falls'],['gradual.jpg','Choral manuscript'],
  ['peacock.jpg','Peacock feathers']
];
const editions=[
  {id:'market',name:'Mango season',word:'MANGO',pair:[0,1],paint:WritnMarket,
    story:'A fruit stall meets a slice of stone. The sign lends its blue ground, yellow paint and red shadow. Mineral bands cross the whole word. Move over the board to change the angle of the shadow.'},
  {id:'garden',name:'After the tide',word:'BLOOM',pair:[2,3],paint:WritnBotany,
    story:'A nineteenth-century seaweed print grows the veins of a leaf. Each stroke becomes a stem. Give a plant room with your pointer and watch new branches open between letters.'},
  {id:'river',name:'A river score',word:'RIVER',pair:[4,5],paint:WritnTide,
    story:'Hokusai’s waterfall meets a page of medieval music. The letters conduct the current. Each key places a note and the water carries its rhythm past the edge of the sheet.'},
  {id:'iris',name:'Eyes of stone',word:'IRIS',pair:[6,1],paint:WritnIris,
    story:'A peacock feather borrows the contours of a mineral. Its fibres follow your strokes and its eyes take their rings from the agate. Move across the line to turn the plumage.'},
  {id:'axon',name:'Axon',word:'AXON',paint:WritnAxon.paint}
];
const url=new URL(location.href),args=url.searchParams;
const cv=$('#art'),area=$('#surface'),words=$('#words'),tex=$('#texture'),baseSource=$('#baseSource'),personal=$('#myHand');
const assets=new Map();
function asset(i){
  if(!assets.has(i)){
    const im=new Image();im.src='sources/'+sources[i][0];
    assets.set(i,im.decode().then(()=>im));
  }
  return assets.get(i);
}
let page=Math.max(0,editions.findIndex(ed=>ed.id===args.get('piece')));
let fresh=!args.has('text'),seed=Number(args.get('seed')||42)>>>0,first,second,photos,custom={},ticket=0,photo,sourceID=0;
let request=0,timer,visible=true,last=0,moment=0,pointer=null,layout,typed=false;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const clean=text=>text.replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/…/g,'...').replace(/[^\x20-\x7e\n]/gu,'?').slice(0,64);
function notice(text,delay=2800){
  clearTimeout(timer);$('#status').textContent=text;$('#status').hidden=!text;
  if(delay)timer=setTimeout(()=>$('#status').hidden=true,delay);
}
// The fifth study draws its own geometry. Nothing from the notebook photo is loaded.
const axis=WritnAxon.settings(args),axControls=['yaw','pitch','weight','space','finish'];
const isAxon=()=>editions[page].id==='axon';
const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890';
const forms=[];
function grid(){
  if(forms.length)return;
  for(const ch of chars){
    const button=document.createElement('button'),tile=document.createElement('canvas');
    tile.width=288;tile.height=210;tile.setAttribute('aria-hidden','true');
    button.append(tile,ch);button.setAttribute('aria-label','Add '+ch);
    button.onclick=()=>{
      if(fresh)words.value='';
      if(words.value.length<words.maxLength)words.value+=ch;
      else notice('The line is full.');
      input();area.scrollIntoView({block:'start'});
    };
    $('#forms').append(button);forms.push([ch,tile]);
  }
}
let formFrame=0;
function updateAxis(){
  for(const key of axControls){
    const el=$('#'+key);
    el.value=axis[key];
    if(key!=='finish')el.previousElementSibling.value=axis[key]+(['yaw','pitch'].includes(key)?'°':'');
  }
  if(!isAxon())return;
  refresh();
  if(!formFrame)formFrame=requestAnimationFrame(()=>{
    formFrame=0;
    for(const [ch,tile] of forms)WritnAxon.paint(tile.getContext('2d'),WritnAxon.arrange(ch,tile.width,tile.height,axis));
  });
}
for(const key of axControls)$('#'+key).oninput=e=>{
  axis[key]=key==='finish'?e.target.value:+e.target.value;updateAxis();
};
$('#homeAngle').onclick=()=>{Object.assign(axis,WritnAxon.defaults);updateAxis();};
let drag=null;
cv.onpointerdown=e=>{
  if(!isAxon()||!e.isPrimary||e.button!==0)return;
  drag={x:e.clientX,y:e.clientY,yaw:axis.yaw,pitch:axis.pitch,moved:false};
  cv.setPointerCapture(e.pointerId);
};
cv.onpointermove=e=>{
  if(!isAxon()||!drag||!e.isPrimary)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!drag.moved&&Math.hypot(dx,dy)<4)return;
  drag.moved=true;
  const k=96/cv.clientHeight;
  axis.yaw=Math.max(-36,Math.min(36,Math.round(drag.yaw+dx*k)));
  axis.pitch=Math.max(-30,Math.min(30,Math.round(drag.pitch-dy*k)));
  updateAxis();
};
cv.onpointerup=e=>{
  if(!drag||!e.isPrimary)return;
  if(!drag.moved&&isAxon())$('#typeNow').click();
  drag=null;
};
cv.onlostpointercapture=()=>{drag=null;};
function downloadAxon(blob,file){
  if(!blob)return notice('Couldn’t save the drawing.');
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);link.download='WRITN-Axon.'+file;link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),20000);
}
$('#vector').onclick=()=>{
  const scene=WritnAxon.arrange(words.value,2800,Math.round(2800*cv.height/cv.width),axis);
  downloadAxon(new Blob([WritnAxon.svg(scene)],{type:'image/svg+xml'}),'svg');
};
$('#sheet').onclick=()=>{
  const out=document.createElement('canvas');out.width=2400;out.height=1920;
  const c=out.getContext('2d');
  c.fillStyle='#edece6';c.fillRect(0,0,out.width,out.height);
  c.fillStyle='#191816';c.font='italic 108px Georgia';c.fillText('Axon',100,156);
  c.font='bold 41px Helvetica, sans-serif';c.textAlign='right';c.fillText('WRITN',2300,152);
  c.lineWidth=2;c.strokeStyle='#b6b5ae';c.beginPath();c.moveTo(100,214);c.lineTo(2300,214);c.stroke();
  c.font='32px Consolas, monospace';c.textAlign='center';
  const rows=['ABCDEFG','HIJKLMN','OPQRSTU','VWXYZ','1234567890'];
  rows.forEach((row,j)=>{
    const step=Math.min(320,2240/row.length);
    Array.from(row).forEach((ch,i)=>{
      const x=out.width/2+(i-(row.length-1)/2)*step,y=260+j*325;
      c.save();c.translate(x-step*.5,y);
      WritnAxon.paint(c,WritnAxon.arrange(ch,step,225,axis));
      c.restore();c.fillText(ch,x,y+269);
    });
  });
  out.toBlob(blob=>downloadAxon(blob,'specimen.png'));
};


function geometry(ed,text,w,h,custom,seed){
  if(ed.id==='axon')return WritnAxon.arrange(text,w,h,axis);
  const market=ed.id==='market',garden=ed.id==='garden',iris=ed.id==='iris';
  const strength=market?.24:garden?.5:.6;
  const raw=WritnLoom.plan(text,market?2:0,{variation:strength,weight:market?1.42:.89,seed,custom,spread:market?5:4},w/h);
  const vertices=raw.paths.flatMap(p=>p.line);
  if(!vertices.length)return {lines:[],r:1};
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
  for(const [x,y] of vertices){x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);}
  const unit=market?13:garden?14:iris?16:15;
  const k=Math.min(w*(market?.83:.85)/(x1-x0+2*unit),h*(market?.65:.63)/(y1-y0+2*unit));
  const r=k*unit,sy=market?Math.min(k*1.47,h*.64/(y1-y0+2*unit)):k;
  const sx=market?Math.min(k*1.37,w*.795/(x1-x0+2*unit)):k;
  const lines=raw.paths.map(p=>p.line.map(([x,y])=>{
    x=(x-(x0+x1)/2)*sx;y=(y-(y0+y1)/2)*sy;
    if(market){
      x-=y*.19;
      y-=h*.047*(1-(2*x/w)**2)+x*.036;
    }else y+=r*.31*Math.sin(x*5/w+seed);
    return [x+w*.5,y+h*(market?.487:.5)];
  }));
  return {lines,r};
}
function resize(){
  const rect=cv.getBoundingClientRect(),d=Math.min(1.6,1800/rect.width,Math.max(1,devicePixelRatio||1));
  cv.width=Math.round(rect.width*d);cv.height=Math.round(rect.height*d);
  refresh();
}
function refresh(){
  const text=words.value;
  layout=geometry(editions[page],text,cv.width,cv.height,custom,seed);
  pointer=null;
  cv.setAttribute('aria-label',text+' · '+editions[page].name);
  paint();wake();
}
function paint(out=cv,customLayout=layout){
  if(isAxon()){
    if(!customLayout?.faces)return;
    WritnAxon.paint(out.getContext('2d'),customLayout);
    if(out===cv){
      cv.dataset.ready='true';
      $('#save').disabled=$('#vector').disabled=!customLayout.faces.length;
    }
    return;
  }
  if(!photos||!customLayout)return;
  const w=out.width,h=out.height,c=out.getContext('2d',{willReadFrequently:page===0});
  c.save();
  if(customLayout.lines.length)editions[page].paint(c,{w,h,...customLayout,text:words.value,images:photos,seed,pointer:out===cv?pointer:null,time:moment});
  else{c.fillStyle='#142a6e';c.fillRect(0,0,w,h);}
  c.restore();
  if(out===cv){cv.dataset.ready='true';$('#save').disabled=!customLayout.lines.length;}
}
function frame(now){
  request=0;
  if(!photos||!visible||document.hidden||!layout?.lines.length)return;
  if(now-last>=(page===0?70:46)){
    moment+=Math.min(.15,(now-last)/1000);last=now;paint();
  }
  if(!reduced.matches&&page!==0)wake();
}
function wake(){if(!isAxon()&&!request)request=requestAnimationFrame(frame);}
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;wake();}).observe(cv);
new ResizeObserver(resize).observe(cv);
document.addEventListener('visibilitychange',wake);
reduced.addEventListener('change',wake);
area.onpointermove=e=>{
  if(isAxon()||reduced.matches||e.pointerType==='touch')return;
  const rect=cv.getBoundingClientRect();
  pointer={x:(e.clientX-rect.left)*cv.width/rect.width,y:(e.clientY-rect.top)*cv.height/rect.height};
  if(page===0 && performance.now()-last>85){last=performance.now();paint();}
};
area.onpointerleave=()=>{pointer=null;if(page===0)paint();};
function input(){
  const value=clean(words.value);
  if(words.value!==value){words.value=value;notice('Use Latin letters, numbers or punctuation.');}
  fresh=false;typed=true;
  if(isAxon()&&Array.from(value).some(ch=>ch.trim()&&!WritnAxon.routes[ch.toUpperCase()]))notice('Unsupported marks appear as a question mark.');
  if(!value.trim())notice('Type a word to begin.',0);else if($('#status').textContent==='Type a word to begin.')notice('');
  refresh();
}
words.oninput=e=>{if(!e.isComposing)input();};
words.oncompositionend=input;
words.onfocus=()=>{$('#editArt').hidden=true;if(fresh)words.select();};
words.onblur=()=>$('#editArt').hidden=false;
words.onpointerup=()=>{if(fresh)words.select();};
$('#typeNow').onclick=$('#editArt').onclick=()=>{words.focus({preventScroll:true});words.select();};
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){words.blur();return;}
  if(e.metaKey||e.ctrlKey||e.altKey||e.isComposing||e.target.matches('input,textarea,select')||e.target.matches('button')&&e.key===' '||!visible)return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();choose(page+(e.key==='ArrowLeft'?-1:1));}
  else if(e.key.length===1&&e.key!==' '){words.focus({preventScroll:true});if(fresh)words.select();}
});
function creditList(){
  const credits=$('#credits');
  const ai=document.createElement('li');ai.textContent='Mango sign · original AI-generated reference for WRITN. The editable sign above is painted by code.';credits.append(ai);
  Promise.all(['credits','textures'].map(f=>fetch('sources/'+f+'.json').then(r=>r.json()))).then(sets=>{
    for(const item of sets.flat()){
      const el=document.createElement('li'),link=document.createElement('a');
      link.href=item.source;link.textContent=item.title;
      el.append(link,' · '+[item.creator,item.date,item.institution,item.license].join(' · '));credits.append(el);
    }
  }).catch(()=>notice('Source credits could not load.'));
}
async function choose(index,texture,origin){
  page=(index+editions.length)%editions.length;
  const ed=editions[page],stamp=++ticket;
  area.style.backgroundImage='url("sources/'+ed.id+'.webp")';

  if(!typed)words.value=clean(args.get('text')??ed.word);
  $('#title').textContent=ed.name;
  $('#counter').textContent='0'+(page+1)+' / 0'+editions.length;
  for(const [i,btn] of [...$('#gallery').children].entries())btn.setAttribute('aria-pressed',String(i===page));
  area.classList.toggle('turned',isAxon());
  $('#mix').hidden=isAxon();
  $('#axon').hidden=$('#alphabet').hidden=!isAxon();
  $('#shuffle').hidden=isAxon();
  if(isAxon()){
    photos=null;
    $('#copyLink').disabled=false;
    notice('');grid();updateAxis();
    return;
  }
  first=origin??ed.pair[0];baseSource.value=String(first);
  second=texture??ed.pair[1];tex.value=String(second);
  $('#story').textContent=first===ed.pair[0]&&second===ed.pair[1]?ed.story:'This is your variation on '+ed.name+'. The first image supplies '+['paint and pigment','botanical shapes','the source pool and its grain','the colour of the fibres'][page]+'. The second image changes the '+['grain in the paint.','surface of the cyanotype.','paper beneath the currents.','rings of the feather eyes.'][page];
  $('#copyLink').disabled=first==='local'||second==='local'||(personal.value!==''&&personal.value!=='axon');
  $('#save').disabled=true;
  photos=null;cv.dataset.ready='false';
  const wait=setTimeout(()=>{if(stamp===ticket)notice('Preparing the print…',0);},2600);
  try{
    const images=await Promise.all([first==='local'?photo:asset(first),second==='local'?photo:asset(second)]);
    if(stamp!==ticket)return;
    photos=images;moment=0;
    for(const [i,el] of [$('#firstSource'),$('#secondSource')].entries()){
      const key=i?second:first;
      const label=key==='local'?'Your photo':sources[key][1];
      el.src=images[i].src;el.alt=label;
      $(i?'#captionB':'#captionA').textContent=label;
    }
    notice('');refresh();
  }catch(e){
    if(stamp===ticket)notice('Couldn’t read this pair. Try another source.',0);
    console.error(e);
  }finally{clearTimeout(wait);}
}
editions.forEach((ed,i)=>{
  const button=document.createElement('button'),thumb=new Image(),number=document.createElement('span');
  thumb.alt='';thumb.src='sources/'+ed.id+'.webp';number.textContent='0'+(i+1);
  button.append(thumb,number,ed.name);
  button.onclick=()=>{choose(i);window.scrollTo({top:0,behavior:'instant'});};
  $('#gallery').append(button);
});
sources.forEach(([file,name],i)=>{tex.add(new Option(name,i));baseSource.add(new Option(name,i));});
baseSource.onchange=()=>{choose(page,second,baseSource.value==='local'?'local':Number(baseSource.value));window.scrollTo(0,0);};
$('#swap').onclick=()=>{choose(page,first,second);window.scrollTo(0,0);};
tex.onchange=()=>{choose(page,tex.value==='local'?'local':Number(tex.value),first);window.scrollTo(0,0);};
$('#prev').onclick=()=>choose(page-1);
$('#next').onclick=()=>choose(page+1);
$('#shuffle').onclick=()=>{seed=crypto.getRandomValues(new Uint32Array(1))[0];refresh();};
$('#save').onclick=()=>{
  if(!isAxon()&&(!photos||!layout?.lines.length))return;
  const out=document.createElement('canvas'),name=editions[page].id;
  out.width=2800;out.height=Math.round(out.width*cv.height/cv.width);
  paint(out,geometry(editions[page],words.value,out.width,out.height,custom,seed));
  out.toBlob(blob=>{
    if(!blob)return notice('Couldn’t generate the print.');
    const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download='WRITN-'+name+'.png';link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),20000);
  });
};
$('#copyLink').onclick=async()=>{
  const link=new URL('./',location.href);
  const state={piece:editions[page].id,text:words.value};
  link.search=new URLSearchParams(isAxon()?{...state,...axis}:{...state,seed,texture:second,source:first});
  if(!isAxon()&&personal.value==='axon')link.searchParams.set('strokes','axon');
  try{await navigator.clipboard.writeText(link.href);notice('Copied a link with your words and source pair.');}
  catch{prompt('Copy the link to this print',link.href);}
};
$('#upload').onclick=()=>$('#file').click();
async function useImage(file){
  if(isAxon())return notice('Axon uses geometry. Pick a picture study for photo mixing.');
  if(!file||!/^image\/(webp|jpeg|png)$/.test(file.type)||file.size>18000000){
    $('#privacy').textContent='Choose a JPEG, PNG or WebP under 18 MB.';return;
  }
  const im=new Image();im.src=URL.createObjectURL(file);
  try{
    await im.decode();
    if(photo)URL.revokeObjectURL(photo.src);
    photo=im;
    if(!baseSource.querySelector('[value=local]'))baseSource.add(new Option('Your photo','local'));
    if(!tex.querySelector('[value=local]'))tex.add(new Option('Your photo','local'));
    $('#privacy').textContent='Local photo. Save a PNG to keep this mix. It stays out of shared links.';
    await choose(page,'local',first);window.scrollTo(0,0);
  }catch{URL.revokeObjectURL(im.src);$('#privacy').textContent='Couldn’t open that photo.';}
}
$('#file').onchange=e=>{if(e.target.files[0])useImage(e.target.files[0]);e.target.value='';};
window.addEventListener('paste',e=>{if(e.clipboardData.files.length){e.preventDefault();useImage(e.clipboardData.files[0]);}});
area.ondragover=e=>e.preventDefault();
area.ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length)useImage(e.dataTransfer.files[0]);};
personal.onchange=async()=>{
  const id=personal.value,n=++sourceID;
  $('#privacy').textContent=id?'Tracing your saved hand…':'Your photo and saved styles stay in this browser.';
  try{
    const paths=id==='axon'?WritnAxon.strokes():id?await WritnLearned(id):{};
    if(n!==sourceID)return;
    custom=paths;if(isAxon())return;$('#copyLink').disabled=(!!id&&id!=='axon')||first==='local'||second==='local';
    $('#privacy').textContent=id==='axon'?'Using the notebook alphabet in its reading view.':id?'Your hand stays in this browser. Export a PNG to share the result.':'Choose a photo or a saved hand.';
    refresh();window.scrollTo(0,0);
  }catch{personal.value='';custom={};refresh();$('#privacy').textContent='Couldn’t open this style. Try importing it again in Teach.';}
};
WritnLibrary.list().then(list=>list.forEach(row=>personal.add(new Option(row.name,row.id)))).catch(()=>{});
if(args.get('strokes')==='axon'){personal.value='axon';custom=WritnAxon.strokes();}
creditList();
resize();
choose(page,args.has('texture')&&sources[+args.get('texture')]?+args.get('texture'):undefined,args.has('source')&&sources[+args.get('source')]?+args.get('source'):undefined);
})();
