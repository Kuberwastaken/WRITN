(() => {
'use strict';
const {faces,plan,paint}=window.WritnLoom, $=s=>document.querySelector(s);
const art=$('#art'), words=$('#words'), rail=$('#rail'), stage=$('#stage'), dialog=$('#save');
const digits=n=>String(n).padStart(2,'0');
const params=new URLSearchParams(location.search);
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let id=Math.max(0,faces.findIndex(f=>f.name.toLowerCase()===params.get('face')?.toLowerCase()));
let playing=!reduced.matches, visible=true, time=0, last=0, frame=0, slot=0, per=0;
let layout, seed=params.has('seed')?Number(params.get('seed'))>>>0:42, custom={}, hand='', capture;
let pointer=null, fresh=!params.has('text'), noticeTimer, generation=0;
const holder=$('#pins');
const pins=[-.24,.24].flatMap(y=>[-.31,0,.31].map(x=>[x,y,0,0]));
const initial=params.get('pull')?.split(',').map(Number);
if(initial?.length===12 && initial.every(v=>Number.isInteger(v)&&Math.abs(v)<=180)){
  pins.forEach((p,i)=>{p[2]=initial[i*2]/1000;p[3]=initial[i*2+1]/1000;});
}
const sliders=Array.from($('#settings').querySelectorAll('input'));
for(const el of sliders) {
  if(params.has(el.id)) el.value=params.get(el.id);
  el.oninput=()=>{el.previousElementSibling.value=el.value+(el.id==='spread'?'':'%');rebuild();};
}
function normalize(text){
  return text.replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/…/g,'...').replace(/\r/g,'').replace(/[^\x20-\x7E\n]/gu,'?').slice(0,180);
}
if(!fresh) words.value=normalize(params.get('text'));
function notice(text,ms=3000){
  clearTimeout(noticeTimer);
  $('#notice').textContent=text; $('#notice').hidden=!text;
  if(ms)noticeTimer=setTimeout(()=>$('#notice').hidden=true,ms);
}
function rebuild(){
  if(!art.width)return;
  const o={seed,custom,pins,weight:+$('#weight').value/100,variation:+$('#variation').value/100,spread:+$('#spread').value};
  layout=plan(words.value,id,o,art.width/art.height);
  art.setAttribute('aria-label',(words.value||'Blank page')+' in '+faces[id].name);
  paint(art,layout,time,pointer,true);
  placePins();
}
function tick(now){
  frame=0;
  if(document.hidden||!visible||dialog.open)return;
  const dt=Math.min((now-last)/1000,.12);
  const fps=layout.paths.length>45?12:30;
  if(dt>=1/fps){
    last=now;
    if(playing)time+=dt*.69;
    if(pointer && pointer.power<1)pointer.power*=.75;
    if(pointer?.power<.02)pointer=null;
    paint(art,layout,time,pointer,true);
  }
  if((playing&&layout.paths.length)||pointer?.power<1) wake();
}
function wake(){if(!frame)frame=requestAnimationFrame(tick);}
function motion(on){
  playing=on;
  if(!on && pointer){pointer=null;rebuild();}
  const label=on?'Pause motion':'Play motion';
  $('#motion').title=label; $('#motion').setAttribute('aria-label',label);
  $('#motion use').setAttribute('href',on?'#pause':'#play'); wake();
}
$('#motion').onclick=()=>motion(!playing);
reduced.addEventListener('change',()=>motion(!reduced.matches));
document.addEventListener('visibilitychange',wake);
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;wake();}).observe(art);
$('.proof').onpointermove=e=>{
  if(!playing||!holder.hidden||e.pointerType==='touch')return;
  const r=art.getBoundingClientRect(), k=Math.min(r.width/layout.width,r.height/layout.height);
  pointer={x:(e.clientX-r.left-r.width/2)/k,y:(e.clientY-r.top-r.height/2)/k,power:1};
};
$('.proof').onpointerleave=()=>{if(pointer)pointer.power=.99;wake();};
function input(){
  fresh=false;
  const clean=normalize(words.value);
  if(words.value!==clean){
    const pos=words.selectionStart;
    if(/[^\x20-\x7E\n‘’“”–—…]/u.test(words.value))notice('These pens support Latin A–Z, numbers and ASCII punctuation.');
    words.value=clean;words.setSelectionRange(pos,pos);
  }
  rebuild();wake();
}
words.oninput=e=>{if(!e.isComposing)input();};
words.oncompositionend=input;
words.onfocus=()=>{pointer=null;$('#edit').hidden=true;if(fresh)words.select();};
words.onblur=()=>{$('#edit').hidden=false;};
words.onpointerup=()=>{if(fresh)words.select();};
$('#edit').onclick=()=>{words.focus({preventScroll:true});words.select();};
document.addEventListener('keydown',e=>{
  if(dialog.open||e.isComposing)return;
  if(e.key==='Escape'){
    if(!holder.hidden)togglePins(false);
    $('#links').classList.remove('open'); $('#menu').setAttribute('aria-expanded','false');
    words.blur();return;
  }
  if(e.ctrlKey||e.altKey||e.metaKey||e.target.matches('input,textarea,select')||!visible)return;
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
    e.preventDefault();choose(id+(e.key==='ArrowRight'?1:-1));
  }else if(e.key.length===1 && e.key!==' '){
    words.focus({preventScroll:true}); if(fresh)words.select();
  }
});
$('#roll').onclick=()=>{seed=crypto.getRandomValues(new Uint32Array(1))[0];time=0;rebuild();};
$('#adjust').onclick=e=>{
  const panel=$('#settings');
  if(!panel.hidden)togglePins(false);
  panel.hidden=!panel.hidden; e.currentTarget.setAttribute('aria-expanded',String(!panel.hidden));
};
function placement(){
  const k=Math.min(art.clientWidth/layout.width,art.clientHeight/layout.height);
  return [k*layout.width,k*layout.height];
}
function placePins(){
  if(holder.hidden)return;
  const [w,h]=placement();
  pins.forEach(([x,y,dx,dy],i)=>{
    const btn=holder.children[i];
    btn.style.left='calc(50% + '+((x+dx)*w)+'px)';
    btn.style.top='calc(50% + '+((y+dy)*h)+'px)';
  });
}
function togglePins(on){
  holder.hidden=!on;
  $('#pull').setAttribute('aria-pressed',String(on));pointer=null;
  placePins();
}
$('#pull').onclick=()=>togglePins(holder.hidden);
pins.forEach((p,i)=>{
  const btn=document.createElement('button');
  holder.append(btn);
  btn.setAttribute('aria-label','Anchor '+(i+1)+'. Use arrow keys to pull. Double click to reset.');
  function move(dx,dy){
    const bound=v=>Math.round(1000*Math.max(-.18,Math.min(.18,v)))/1000;
    p[2]=bound(dx);p[3]=bound(dy);placePins();
    paint(art,layout,time,null,true);
  }
  btn.onpointerdown=e=>{
    const [w,h]=placement(), [, ,dx,dy]=p;
    btn.setPointerCapture(e.pointerId);
    btn.onpointermove=m=>move(dx+(m.clientX-e.clientX)/w,dy+(m.clientY-e.clientY)/h);
    btn.onlostpointercapture=()=>btn.onpointermove=null;
  };
  btn.onkeydown=e=>{
    const d={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(!d)return;
    e.preventDefault();e.stopPropagation();move(p[2]+d[0]*.01,p[3]+d[1]*.01);
  };
  btn.ondblclick=()=>move(0,0);
});
$('#reset').onclick=()=>{
  pins.forEach(p=>{p[2]=p[3]=0;});
  for(const s of sliders){s.value=s.defaultValue;s.oninput();}
  seed=42;time=0;rebuild();
};
$('#menu').onclick=e=>e.currentTarget.setAttribute('aria-expanded',String($('#links').classList.toggle('open')));
$('#links').onclick=()=>{$('#links').classList.remove('open');$('#menu').setAttribute('aria-expanded','false');};

// A scrollable proof strip. Thumbnails use the same engine at a fixed instant.
const items=faces.map(f=>{
  const btn=document.createElement('button'), cv=document.createElement('canvas'), caption=document.createElement('span');
  cv.width=310;cv.height=276;cv.setAttribute('aria-hidden','true');
  caption.textContent=f.name;btn.title=f.description;
  btn.style.setProperty('--swatch',f.id===0?'#eae8e1':f.paper);
  btn.append(cv,caption);rail.append(btn);
  btn.onclick=()=>{choose(f.id); if(stage.getBoundingClientRect().top < -80)stage.scrollIntoView({block:'start'});};
  paint(cv,plan('Aa',f.id,{variation:.72,seed:18},1.12),.2,null,true);
  return btn;
});
$('#total').textContent=faces.length;
function setRange(){
  $('#range').textContent=digits(slot+1)+' – '+digits(Math.min(faces.length,slot+per));
}
function go(where){
  slot=Math.max(0,Math.min(faces.length-per,where));
  rail.scrollTo({left:items[slot].offsetLeft-items[0].offsetLeft,behavior:'instant'});
  setRange();
}
rail.onscroll=()=>{
  slot=Math.round(rail.scrollLeft/Math.max(1,items[1].offsetLeft-items[0].offsetLeft));
  setRange();
};
$('#earlier').onclick=()=>go(slot?slot-per:faces.length-per);
$('#later').onclick=()=>go(slot+per<faces.length?slot+per:0);
function choose(n){
  id=(n+faces.length)%faces.length;
  const f=faces[id];
  stage.style.setProperty('--paper',f.paper);stage.style.setProperty('--ink',f.ink);
  $('#face').textContent=f.name;$('#count').textContent=digits(id+1)+' / '+faces.length;
  items.forEach((el,i)=>el.setAttribute('aria-pressed',String(i===id)));
  if(id<slot||id>=slot+per)go(Math.floor(id/per)*per);
  pointer=null;rebuild();wake();
}
$('#prev').onclick=()=>choose(id-1);
$('#next').onclick=()=>choose(id+1);
function resize(){
  const r=art.getBoundingClientRect(), d=Math.min(2,window.devicePixelRatio||1,2600/r.width);
  art.width=Math.round(r.width*d);art.height=Math.round(r.height*d);
  per=innerWidth<360?3:innerWidth<600?4:innerWidth<850?5:innerWidth<1120?8:10;
  rail.style.setProperty('--n',per);go(Math.floor(id/per)*per);
  rebuild();
}
resize();choose(id);motion(playing);
for(const el of sliders)el.oninput();
new ResizeObserver(resize).observe(art);

const source=$('#source');
async function useHand(key){
  const ticket=++generation;
  notice(key?'Tracing your lettering…':'',0);
  try{
    const paths=key?await WritnLearned(key):{};
    if(ticket!==generation)return;
    hand=key;custom=paths;
    notice(key?'Your strokes are ready. Try any typeface.':'');
    rebuild();
  }catch(e){
    if(ticket!==generation)return;
    source.value=hand;notice('Couldn’t open the saved lettering. Try importing it in Teach.',5500);
  }
}
source.onchange=()=>useHand(source.value);
WritnLibrary.list().then(list=>{
  for(const row of list)source.add(new Option(row.name,row.id));
  $('#personal').hidden=!list.length;
  if(params.has('hand')){
    source.value=params.get('hand');
    if(source.value)useHand(source.value);
    else notice('This typeface isn’t saved in this browser.');
  }
}).catch(()=>{if(params.has('hand'))notice('The local library is unavailable.');});

// Export is always a clean frame. Sharing is opt-in, and only for public
// recipes. The location bar never records unshared typing.
const preview=$('#preview');
function renderPreview(){
  preview.width=680;preview.height=Math.round(680*art.height/art.width);
  paint(preview,layout,capture,null,$('#clear').checked);
}
$('#export').onclick=()=>{
  if(!layout.paths.length)return notice('Type something first.');
  capture=time;
  $('#feedback').textContent=hand?'Your saved lettering is private to this browser. Share the PNG or export a .writn file in Teach.':'';
  $('#copy').hidden=!!hand;
  renderPreview();dialog.showModal();
};
dialog.onclose=wake;
$('#clear').onchange=renderPreview;
$('#png').onclick=()=>{
  const cv=document.createElement('canvas'), k=3200/Math.max(art.width,art.height);
  cv.width=Math.round(art.width*k);cv.height=Math.round(art.height*k);
  paint(cv,layout,capture,null,$('#clear').checked);
  const filename='WRITN-'+faces[id].name+'.png';
  cv.toBlob(blob=>{
    if(!blob){$('#feedback').textContent='Couldn’t generate a PNG in this browser.';return;}
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);link.download=filename;link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
    dialog.close();
  });
};
$('#copy').onclick=async()=>{
  const url=new URL(location.href);
  url.hash='';url.search=new URLSearchParams({face:faces[id].name,text:words.value,seed});
  if(pins.some(p=>p[2]||p[3]))url.searchParams.set('pull',pins.flatMap(p=>p.slice(2).map(v=>Math.round(1000*v))).join(','));
  for(const s of sliders)url.searchParams.set(s.id,s.value);
  try{await navigator.clipboard.writeText(url.href);$('#feedback').textContent='Editable link copied.';}
  catch{$('#feedback').textContent=url.href;}
};
})();
