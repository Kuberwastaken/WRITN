// End-to-end compositor checks. Run from tools with node press.js.
const {open,serve,wait}=require('./browser');
const assert=require('node:assert/strict');
(async()=>{
  const server=await serve(), {page,b,errors}=await open();
  const text=selector=>page.$eval(selector,el=>el.textContent);
  const noOverflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  const urls=[];
  page.on('request',r=>urls.push(r.url()));
  try{
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.goto(server.url+'materials.html');
    assert.equal(await page.$$eval('#rail button',a=>a.length),20);
    assert.equal(await page.$eval('#motion',e=>e.title),'Play motion');
    assert.equal(await page.evaluate(()=>window.tf),undefined);
    await page.keyboard.type('Boo!');
    assert.equal(await page.$eval('#words',e=>e.value),'Boo!');
    await page.keyboard.press('Escape');
    for(const expected of ['Bloom','Carbon','Mercury']){
      await page.click('#next');assert.equal(await text('#face'),expected);
    }
    await page.click('#later');
    await page.click('#rail button:nth-child(12)');
    assert.equal(await text('#face'),'Vesper');
    await page.click('#adjust');await page.click('#pull');
    const pin=await page.$('#pins button');
    await pin.focus();await page.keyboard.press('ArrowDown');
    await page.click('#roll');
    await page.evaluate(()=>{
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async url=>window.link=url}});
      HTMLAnchorElement.prototype.click=function(){ window.blob=fetch(this.href).then(r=>r.blob()); };
    });
    await page.click('#export');await page.click('#copy');
    const link=await page.evaluate(()=>window.link);
    assert.match(link,/pull=0%2C10/);
    await page.click('#clear');await page.click('#png');
    await page.waitForFunction(()=>!!window.blob);
    const png=await page.evaluate(async()=>{
      const blob=await window.blob, bmp=await createImageBitmap(blob);
      return [blob.type,bmp.width];
    });
    assert.deepEqual(png,['image/png',3200]);
    await page.goto(link);
    assert.equal(await text('#face'),'Vesper');
    assert.equal(await page.$eval('#words',e=>e.value),'Boo!');
    const result=await page.evaluate(()=>{
      const cv=document.createElement('canvas');cv.width=520;cv.height=174;
      const ctx=cv.getContext('2d',{willReadFrequently:true}), {faces,plan,paint}=WritnLoom;
      const blank=cv.toDataURL(), shots=new Set();
      for(const f of faces){
        const proof=plan('WRITN',f.id,{},3);
        paint(cv,proof,0,null,true);
        const src=cv.toDataURL(); if(src===blank)throw Error(f.name+' is blank');
        const rgba=()=>ctx.getImageData(0,0,cv.width,cv.height).data; const first=rgba();shots.add(src);
        paint(cv,proof,1,null,true);
        if(src===cv.toDataURL())throw Error(f.name+' static');
        paint(cv,proof,0,null,true);
        const diff=rgba().reduce((s,v,i)=>s+Math.abs(v-first[i]),0)/first.length; if(diff>.2)throw Error(f.name+' nondeterministic '+diff);
        const all=plan(Array.from({length:95},(_,i)=>String.fromCharCode(32+i)).join(''),f.id,{},2.9);
        if(!all.paths.every(p=>p.line.flat().every(Number.isFinite)))throw Error('Invalid marks');
        paint(cv,all,1,null,true);
      }
      const run=plan('ee',0,{},3);
      const [a,d]=run.paths;
      const difference=a.line.some(([x,y],i)=>Math.abs(y-d.line[i][1])>.01);
      return [shots.size,difference];
    });
    assert.deepEqual(result,[20,true]);
    for(const width of [320,390,768,1024,1440]){
      await page.setViewport({width,height:790});await wait(100);await noOverflow();
      await page.click('#adjust');await noOverflow();await page.click('#adjust');
    }
    assert(!urls.some(u=>u.includes('/model/')||u.includes('tf.min.js')));
    await page.goto(server.url+'spec.html');
    await page.click('#tool');
    await page.setViewport({width:360,height:720});await wait(100);await noOverflow();
    await page.setViewport({width:1200,height:800});
    await page.goto(server.url+'#2026').catch(e=>{if(!e.message.includes('ERR_ABORTED'))throw e;});
    await page.waitForFunction(()=>window.__hero && !__hero.busy,{timeout:90000});
    assert.match(page.url(),/lab.html#2026$/);
    assert.match(await text('#no'),/02026/);
    assert.deepEqual(errors.filter(e=>!e.endsWith('/#2026')),[]);
    console.log('ok   20 animated pens, path coverage, keyboard, anchor links, PNG, mobile, spec and lab redirects');
  } finally{await b.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
