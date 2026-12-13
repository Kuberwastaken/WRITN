(() => {
'use strict';
const $=s=>document.querySelector(s);
const {draw,svg}=WritnFlow;
const input=$('#input'),canvas=$('#writer'),menu=$('#identity'),amount=$('#amount');
const params=new URLSearchParams(location.search);
let model,studies=[],active=null,proof,seed=params.has('seed')?Number(params.get('seed'))>>>0:42;
let sourceText='',pace=[],lastTime=0,writing=false,version=0,loadId=0,choicePending=false;
let demo=!params.has('text'),lastStrength=108,ready=false;
const retired=new Set();
let comparisons=0;
function release(){
  if(!writing&&!comparisons){
    for(const hand of retired)hand.dispose();
    retired.clear();
  }
}

function message(text){
  $('#status').textContent=text;$('#status').hidden=!text;
}
function size(){
  const r=canvas.getBoundingClientRect(),d=Math.min(2,window.devicePixelRatio||1.25,2600/r.width);
  canvas.width=Math.round(d*r.width);canvas.height=Math.round(d*r.height);
  if(proof)draw(canvas,proof);
}
new ResizeObserver(()=>{size();request();}).observe(canvas);
const alphabet="abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,!?'\"-:;()&/@#+=* \n";
function clean(t){
  return Array.from(t.replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/[–—]/g,'-').replace(/…/g,'...').replace(/\r/g,'')).map(c=>alphabet.includes(c)?c:'?').join('').slice(0,160);
}
function audit(text,ref){
  if(!text.trim())return 'Type a word to begin.';
  if(ref.lab)return 'A style from the Neural lab.';
  if(!ref.sample)return 'Writing with your saved style.';
  const chars=Array.from(text).filter(c=>c.trim()),n=chars.filter(c=>!ref.sample.includes(c)).length;
  if(!n)return 'Every character occurs in the sample.';
  if(n===chars.length)return n===1?'This letter is absent from the sample.':'None of these letters appear in the sample.';
  return n+' of '+chars.length+' characters absent from the sample.';
}

// Collapse a burst of edits to the newest passage. A retired hand stays alive
// until any already-started inference and comparison using it finish.
function request(){
  ++version; canvas.dataset.ready='false';$('#export').disabled=true;
  if(!writing&&active&&!choicePending)void render();
}
async function render(){
  writing=true;
  try{
    while(!choicePending && active){
      const revision=version, ref=active, text=input.value;
      const options={...behavior(),seed,path:baseline,pace:pace.slice(),observed:ref.sample,
        rhythm:ref.hand.rhythm,gap:ref.gap,ratio:canvas.width/canvas.height};
      const next=await WritnFlow.write(model,ref.hand,text,options);
      if(revision!==version)continue;

      proof=next;draw(canvas,next);
      $('#first').hidden=true;$('#empty').hidden=!!text.trim();
      canvas.dataset.ready='true';canvas.setAttribute('aria-label',text+' in '+ref.name);
      $('#audit').textContent=audit(text,ref);
      $('#export').disabled=!next.d;
      if(!ready){ready=true;message('');}
      $('#guide').textContent='Structural guide · '+(ref.hand.structure?.id||'automatic')+' · '+(ref.hand.traces?Object.keys(ref.hand.traces).length+' traced characters':'generated outlines');
      if(text.trim()&&!next.d)message('The model produced no visible ink. Try another sample.');
      break;
    }
  }catch(error){
    message('Couldn’t draw this passage. Try another reference or reload.');console.error(error);
  }finally{writing=false;release();}
}

function setText(t){
  sourceText=input.value=clean(t);
  pace=Array(sourceText.length).fill(0);
  lastTime=0;
}
function onEdit(){
  demo=false;
  const before=sourceText,now=performance.now(),value=clean(input.value);
  if(value!==input.value){
    const cursor=input.selectionStart;
    if(input.value.match(/[^\x20-\x7E\n‘’“”–—…]/u)||/[\[\]{}<>%_$^~|\\`]/.test(input.value))
      message('Unsupported marks appear as ?. Try Latin letters, digits or common punctuation.');
    input.value=value;input.setSelectionRange(cursor,cursor);
  }else if(ready)message('');
  let i=0,j=0;
  while(i<before.length&&before[i]===value[i])i++;
  while(j<before.length-i&&j<value.length-i&&before.at(-1-j)===value.at(-1-j))j++;
  const added=value.length-i-j;
  const speed=added===1&&lastTime?Math.max(-1,Math.min(1,(215-(now-lastTime))/170)):0;
  pace.splice(i,before.length-i-j,...Array(added).fill(speed));
  lastTime=now;sourceText=value;
  request();
}
input.oninput=e=>{if(!e.isComposing)onEdit();};
input.oncompositionend=()=>{if(input.value!==sourceText)onEdit();};
input.onfocus=()=>{$('#edit').hidden=true;if(demo)input.select();};
input.onblur=()=>$('#edit').hidden=false;
input.onpointerup=()=>{if(demo)input.select();};
$('#edit').onclick=()=>{input.focus({preventScroll:true});input.select();};
document.addEventListener('keydown',e=>{
  if($('#save').open||e.isComposing||e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==='Escape')input.blur();
  if(e.target.matches('input,textarea,select')||canvas.getBoundingClientRect().bottom<0)return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();step(e.key==='ArrowRight'?1:-1);}
  else if(e.key.length===1&&e.key!==' ')input.focus({preventScroll:true});
});
$('#again').onclick=()=>{seed=crypto.getRandomValues(new Uint32Array(1))[0];request();};
amount.oninput=()=>{
  if(+amount.value)lastStrength=+amount.value;
  $('#toggle').setAttribute('aria-checked',String(+amount.value>0));
  $('#value').value=amount.value+'%';request();
};
$('#toggle').onclick=()=>{amount.value=+amount.value?0:lastStrength;amount.oninput();};

function step(d){
  if(!model||!menu.options.length)return;
  menu.selectedIndex=(menu.selectedIndex+d+menu.options.length)%menu.options.length;
  choose(menu.value);
}
$('#prev').onclick=()=>step(-1);$('#next').onclick=()=>step(1);
menu.onchange=()=>choose(menu.value);
$('#sample').onclick=()=>$('#references').scrollIntoView({block:'start'});
function gallery(){
  for(const study of studies){
    const btn=document.createElement('button'),img=new Image();
    img.src=study.reference;img.alt=study.sample;
    btn.dataset.id=study.id;
    btn.append(img,study.name);
    btn.onclick=()=>{
      menu.value=study.id;choose(study.id);
      scrollTo({top:0,behavior:'instant'});
    };
    $('#samples').append(btn);
  }
}
async function choose(id){
  const current=++loadId;
  version++; choicePending=true;$('#export').disabled=true;
  let selected;
  try{
    const study=studies.find(s=>s.id===id);
    if(study){
      selected={...study,hand:new WritnHand(study.zs.map(z=>Float32Array.from(z)),{name:study.name})};
      selected.hand.structure=study.structure;
    }else{
      const file=await WritnLibrary.read(id);
      if(current!==loadId)return;
      const h=WritnFile.open(model,file);
      const settings=JSON.parse(file).preview?.dials;
      for(const [key,axis] of Object.entries(model.info.axes)){
        const v=settings?.[key];
        if(Number.isFinite(v))for(const z of h.zs)for(let i=0;i<z.length;i++)z[i]+=axis.v[i]*Math.max(-2.5,Math.min(2.5,v));
      }
      selected={id,hand:h,name:h.name,gap:h.gap,sample:h.observed??h.detail?.chars??h.own?.chars??'',personal:true};
    }
    await WritnFlow.prepare(model,selected.hand);
    if(current!==loadId){selected.hand.dispose();return;}
    if(selected.hand.behavior){applyBehavior(selected.hand.behavior);baseline=selected.hand.baseline?.map((v,i)=>[i/64,v])||null;}
    if(active)retired.add(active.hand);
    active=selected;release();
    $('#from').hidden=!selected.reference;$('#personal').hidden=!!selected.reference;
    if(selected.reference){
      $('#reference').src=selected.reference;
      $('#reference').alt=selected.sample;
      $('#reference').title=selected.name==='Ballpoint'?'From Kuber’s handwriting':'Generated reference study';
    }else{
      $('#personal').textContent='Writing with '+selected.name;
    }
    for(const btn of document.querySelectorAll('#samples button'))btn.setAttribute('aria-pressed',String(btn.dataset.id===id));
    if(ready)message('');
    choicePending=false;request();scheduleComparison();
  }catch{
    if(current!==loadId)return;
    choicePending=false;
    if(!active){menu.selectedIndex=0;await choose(menu.value);}
    else{menu.value=active.id;request();}
    message('Couldn’t read that style. Reopen it in Teach.');
  }
}

// Compare actual fields, before spacing, with identical position, pace and seed.
const one=$('#one'),two=$('#two'),overlap=$('#overlap');
let inView=false,checkId=0;
function scheduleComparison(){
  const id=++checkId;
  if(!active||!inView)return;
  setTimeout(()=>{if(id===checkId)void compare(id);},100);
}
async function compare(id){
  const a=one.value,b=two.value;
  const c=overlap.getContext('2d'),w=overlap.width,h=overlap.height;
  c.clearRect(0,0,w,h);
  $('#aKey').textContent=a;$('#bKey').textContent=b;
  if(!/^[a-zA-Z]{3}$/.test(a)||!/^[a-zA-Z]{3}$/.test(b)||a[1]!==b[1]){
    $('#delta').textContent='Use three letters with the same middle.';return;
  }
  const ref=active;comparisons++;
  try{
    const shapes=[];
    for(const word of [a,b]){
      const run=await WritnPhrase.decode(model,ref.hand,word,{seed:42,context:1,observed:ref.sample});
      if(id!==checkId)return;
      shapes.push(WritnStructure.measure({...run[1],scale:1,slant:0,dy:0},ref.hand));
    }
    const left=Math.min(...shapes.map(g=>g.x0)),right=Math.max(...shapes.map(g=>g.x1));
    const top=Math.min(...shapes.map(g=>g.y0)),bottom=Math.max(...shapes.map(g=>g.y1));
    const scale=.92*Math.min(w/(right-left),h/(bottom-top));
    const masks=shapes.map((m,i)=>{
      const layer=document.createElement('canvas');layer.width=w;layer.height=h;
      const ctx=layer.getContext('2d');
      ctx.translate(w/2,h/2);ctx.scale(scale,scale);ctx.translate(-(left+right)*.5,-(top+bottom)*.5);
      ctx.fillStyle=i?'#f75b2b':'#253beb';ctx.fill(new Path2D(m.d),ref.hand.traces?.[a[1]]?'evenodd':'nonzero');
      c.save();c.globalCompositeOperation='multiply';c.drawImage(layer,0,0);c.restore();
      return ctx.getImageData(0,0,w,h).data;
    });
    let count=0,union=0;
    for(let k=3;k<masks[0].length;k+=4){
      const x=masks[0][k]>127,y=masks[1][k]>127;
      if(x||y)union++;
      if(x!==y)count++;
    }
    $('#delta').textContent=union?(100*count/union).toFixed(1)+'% ink differs':'No ink';
    $('#compare em').textContent=a[1]+',';
  }catch{$('#delta').textContent='Comparison unavailable';}
  finally{comparisons--;release();}
}
one.oninput=two.oninput=scheduleComparison;
new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;scheduleComparison();},{rootMargin:'300px'}).observe(overlap);

function download(blob,ext){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);link.download='WRITN-'+active.name.replace(/[^\w-]/g,'')+'.'+ext;
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),20000);
}
$('#export').onclick=()=>{
  if(!proof?.d)return;
  draw($('#preview'),proof);
  $('#copy').hidden=!!(active.personal||active.lab);
  $('#feedback').textContent=$('#copy').hidden?active.hand.traces?'This style file includes traces of your example letters.':'This identity is local to this browser.':'Editable links include the text you typed.';
  $('#save').showModal();
};
$('#svg').onclick=()=>download(new Blob([svg(proof)],{type:'image/svg+xml'}),'svg');
$('#png').onclick=()=>{
  const out=document.createElement('canvas'),k=3200/Math.max(proof.width,proof.height);
  out.width=Math.max(1,Math.round(k*proof.width));out.height=Math.max(1,Math.round(k*proof.height));
  draw(out,proof);out.toBlob(b=>{if(b)download(b,'png');});
};
$('#copy').onclick=async()=>{
  const url=new URL(location.href);url.hash='';
  url.search=new URLSearchParams({study:active.id,text:sourceText,seed,context:amount.value});
  for(const el of sliders)url.searchParams.set(el.id,el.value);
  if(rules.length)url.searchParams.set('rules',rules.map(r=>r.word+'~'+r.effect).join(','));
  if(baseline)url.searchParams.set('path',baseline.map(p=>Math.round(1000*p[1])).join(','));
  try{await navigator.clipboard.writeText(url.href);$('#feedback').textContent='Copied. Typing speed stays private.';}
  catch{$('#feedback').textContent=url.href;}
};
async function start(){
  setText(params.get('text')??'letters');
  if(params.has('context')){amount.value=params.get('context');amount.oninput();}
  for(const el of sliders)if(params.has(el.id))el.value=params.get(el.id);
  if(params.has('rules'))setRules(params.get('rules').split(',').map(v=>{const [word,effect]=v.split('~');return {word,effect};}));
  const pairs=params.get('path')?.split(',').map(Number);
  if(pairs?.length===65&&pairs.every(v=>Number.isFinite(v)&&Math.abs(v)<=1000))baseline=pairs.map((v,i)=>[i/64,v/1000]);
  if(!demo||params.has('hand')||params.has('lab')||params.has('study'))$('#first').hidden=true;
  size();
  const waiting=setTimeout(()=>{if(!ready)message('Loading the writing model…');},450);
  try{
    const [list,net,library]=await Promise.all([
      fetch('model/studies.json').then(r=>r.json()),
      WritnModel.load('model/'),WritnLibrary.list().catch(()=>[]),WritnStructure.load()
    ]);
    studies=list.map(s=>({...s,id:s.name.toLowerCase()}));model=net;
    menu.replaceChildren();gallery();
    let selected=params.get('hand')||params.get('study')||studies[0].id;
    if(params.has('lab')){
      try{
        const z=JSON.parse(sessionStorage.getItem('writn.lab'));
        if(z.length===64&&z.every(Number.isFinite)){
          studies.push({id:'lab',name:'Neural lab',lab:true,zs:[z,z,z,z],sample:''});
          selected='lab';
          if(demo)setText(sessionStorage.getItem('writn.lab.text')||'letters');
        }
      }catch{}
    }
    for(const row of [...studies,...library])menu.add(new Option(row.name,row.id));
    menu.value=selected;
    if(!menu.value)menu.selectedIndex=0;
    await choose(menu.value);
    if(menu.value!==selected)message('Reference unavailable here. Showing Velvet.');
  }catch{
    clearTimeout(waiting);
    message('Couldn’t load WRITN. Reload the page or try Materials.');
  }
}
let baseline=null, rules=[];
function setRules(list){
  rules=WritnFlow.rules(list);
  $('#rules').replaceChildren();
  for(const rule of rules){
    const el=document.createElement('button');
    el.type='button';
    el.textContent=rule.word+' → '+rule.effect+' ×';
    el.title='Remove rule';
    el.onclick=()=>{setRules(rules.filter(r=>r!==rule));request();};
    $('#rules').append(el);
  }
}
$('#responses').onsubmit=e=>{
  e.preventDefault();
  const word=$('#trigger').value.toLowerCase(),effect=$('#effect').value;
  setRules([{word,effect},...rules.filter(r=>r.word!==word)]);
  if(!sourceText.toLowerCase().split(/[^a-z0-9]+/).includes(word)){
    if(demo){setText(word);demo=false;}
    else if(sourceText.length+word.length<160)setText(sourceText+' '+word);
    else message('Rule saved. Type the word to see it.');
  }
  $('#trigger').value='';
  if(!+amount.value){amount.value=lastStrength;amount.oninput();}
  request();
};

const sliders=[$('#spacing'),$('#bend'),$('#speed')];
function behavior(){
  return {version:1,rules,context:+amount.value/100,spacing:+sliders[0].value/1000,bend:+sliders[1].value/1000,speed:+sliders[2].value/100};
}
function applyBehavior(o){
  setRules(o.rules);
  sliders[0].value=o.spacing*1000;sliders[1].value=o.bend*1000;sliders[2].value=o.pace*100;
  amount.value=o.context*100;amount.oninput();
}
for(const el of sliders)el.oninput=request;
const line=$('#line'),pen=line.getContext('2d');
function capture(on){
  line.hidden=!on; if(on)line.scrollIntoView({block:'center',behavior:'instant'});
  line.width=line.clientWidth*2;line.height=line.clientHeight*2;
  $('#drawPath').setAttribute('aria-pressed',String(on));
  $('#drawPath').textContent=on?'Cancel drawing':'Draw a baseline';
  message(on?'Draw from left to right through the word.':'');
}
$('#tune').onclick=()=>{
  const panel=$('#behavior');
  panel.hidden=!panel.hidden;
  if(panel.hidden)capture(false);
  $('#tune').setAttribute('aria-expanded',String(!panel.hidden));
};
$('#reset').onclick=()=>{
  baseline=null;capture(false);applyBehavior({spacing:0,bend:0,pace:0,context:1.08});seed=42;request();
};
$('#drawPath').onclick=()=>capture(line.hidden);
line.onpointerdown=e=>{
  e.preventDefault();line.setPointerCapture(e.pointerId);
  const points=[],rect=line.getBoundingClientRect();
  pen.clearRect(0,0,line.width,line.height);pen.beginPath();pen.strokeStyle='#ee4325';pen.lineWidth=5;
  function plot(ev){
    const x=(ev.clientX-rect.left)/rect.width,y=(ev.clientY-rect.top)/rect.height;
    if(points.length&&points.at(-1)[0]>=x)return;
    points.push([x,y]);pen.lineTo(x*line.width,y*line.height);pen.stroke();
  }
  plot(e);line.onpointermove=plot;
  line.onlostpointercapture=()=>{
    line.onpointermove=null;
    const start=points[0][0],span=points.at(-1)[0]-start;
    if(span<.09){message('Make a longer stroke from left to right.');return;}
    baseline=Array.from({length:65},(_,i)=>{
      const x=start+i/64*span,j=Math.max(1,points.findIndex(p=>p[0]>=x-1e-6));
      const a=points[j-1],b=points[j],y=a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]);
      return [i/64,Math.min(1,Math.max(-1,(y-.5)*1.75))];
    });
    capture(false);request();
  };
};
$('#styleFile').onclick=async()=>{
  const ref=active,opts=behavior();
  const file=JSON.parse(await WritnFile.pack(model,ref.hand));
  file.behavior={version:1,context:opts.context,spacing:opts.spacing,rules,pace:opts.speed,bend:opts.bend};
  if(!baseline)delete file.baseline;
  if(ref.sample)file.observed=Array.from(new Set(ref.sample)).join('');
  if(Number.isFinite(ref.gap))file.gap=ref.gap;
  if(baseline)file.baseline=baseline.map(p=>p[1]);
  download(new Blob([JSON.stringify(file)],{type:'application/json'}),'writn');
};

start();
})();
