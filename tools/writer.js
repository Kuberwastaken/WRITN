const {serve,open,wait}=require('./browser'),assert=require('node:assert/strict');
(async()=>{
 const {b,page,errors}=await open({w:1320,h:800}),s=await serve();
 const ready=()=>page.waitForSelector('#writer[data-ready=true]',{timeout:90000});
 const pixels=()=>page.$eval('#writer',cv=>cv.toDataURL());
 try{
   page.on('pageerror',console.error);
   await page.goto(s.url+'writer.html');await ready();
   const before=await pixels();
   assert.equal(await page.$$eval('#samples button',els=>els.length),10);
   await page.click('#toggle');await ready();
   assert((await pixels())!==before);
   await page.click('#toggle');await ready();
   await page.click('#tune');
   await page.type('#trigger','ocean');await page.click('#responses button[type=submit]');await ready();
   assert.equal(await page.$eval('#input',el=>el.value),'ocean');
   await page.click('#drawPath');
   const rect=await (await page.$('#line')).boundingBox();
   await page.mouse.move(rect.x+5,rect.y+60);await page.mouse.down();
   await page.mouse.move(rect.x+rect.width*.5,rect.y+rect.height*.9,{steps:9});
   await page.mouse.move(rect.x+rect.width*.92,rect.y+100,{steps:8});await page.mouse.up();
   await ready();
   await page.evaluate(()=>{
     window.files={};
     HTMLAnchorElement.prototype.click=function(){fetch(this.href).then(r=>r.blob()).then(blob=>window.files[this.download.split('.').at(-1)]=blob);};
   });
   await page.click('#export');
   for(const id of ['#svg','#png','#styleFile'])await page.click(id);
   await page.waitForFunction(()=>Object.keys(window.files).length===3);
   const result=await page.evaluate(async()=>{
     const data=await files.writn.text(),json=JSON.parse(data);
     const id=await WritnLibrary.save('Reopened',data);
     return [json.behavior.rules[0].word,json.baseline.length,files.png.size>1024,(await files.svg.text()).includes('<path'),id];
   });
   assert.deepEqual(result.slice(0,4),['ocean',65,true,true]);
   await page.goto(s.url+'?hand='+result[4]);await ready();
   assert.equal(await page.$eval('#rules button',el=>el.textContent),'ocean → wave ×');
   await page.setViewport({width:375,height:800});await page.click('#tune');await wait(200);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
   await page.goto(s.url+'embed.html');
   await page.waitForFunction(()=>document.querySelector('#notice').textContent.startsWith('Rendered'),{timeout:90000});
   await page.select('select','Nocturne');
   await page.focus('#text');await page.keyboard.press('End');await page.type('#text','!');
   await page.waitForFunction(()=>document.querySelector('writn-text').getAttribute('aria-label')==='A moving line!',{timeout:60000});
   assert.deepEqual(errors.filter(e=>e.startsWith('pageerror')),[]);
   console.log('Writer · controls, path, rules, SVG, PNG, style round trip and reactive embed passed');
 }finally{await b.close();s.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
