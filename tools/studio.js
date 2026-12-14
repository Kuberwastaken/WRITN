// Generate thumbnails from the real drawing systems and test the source mixer.
const {serve,open,wait}=require('./browser');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
  const {page,b,errors}=await open({w:1440,h:900}),s=await serve();
  const root=path.join(__dirname,'../site/sources'),create=process.argv.includes('--build');
  const shots=path.join(__dirname,'shots');fs.mkdirSync(shots,{recursive:true});
  const ready=()=>page.waitForSelector('#art[data-ready=true]',{timeout:30000});
  const shot=async name=>page.screenshot({path:path.join(shots,name+'.png')});
  try{
    if(create)await page.setRequestInterception(true);
    if(create)page.on('request',r=>/sources\/(market|garden|river|iris)\.webp/.test(r.url())?r.respond({status:200,contentType:'image/webp',body:fs.readFileSync(path.join(__dirname,'../site/model/mango.webp'))}):r.continue());
    page.on('pageerror',e=>console.error(e));
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.goto(s.url);
    await ready();
    for(const [i,name] of ['market','garden','river','iris'].entries()){
      if(i){await page.click('#next');await ready();}
      await shot(name);
      if(create){
        const png=await page.evaluate(()=>{
          const cv=document.createElement('canvas');cv.width=720;cv.height=288;
          cv.getContext('2d').drawImage(document.querySelector('#art'),0,0,720,288);
          return cv.toDataURL('image/webp',.93).split(',')[1];
        });
        fs.writeFileSync(path.join(root,name+'.webp'),Buffer.from(png,'base64'));
      }
    }
    await page.click('#gallery button:first-child');await ready();
    await page.keyboard.type('JUICE');await page.keyboard.press('Escape');await wait(150);
    await shot('juice');
    assert.equal(await page.$eval('#words',e=>e.value),'JUICE');
    await page.select('#texture','3');await ready();
    const input=await page.$('#file');await input.uploadFile(path.join(root,'leaf.jpg'));
    await page.waitForFunction(()=>document.querySelector('#texture').value==='local');
    await ready();
    assert(await page.$eval('#copyLink',e=>e.disabled));
    await page.click('#swap');await ready();
    assert.equal(await page.$eval('#baseSource',e=>e.value),'local');
    await page.setViewport({width:390,height:844});await wait(350);
    await shot('juice-small');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
    assert.deepEqual(errors,[]);
    console.log('Studio · four renderers, text, remix, local photo, privacy and phone layout passed');
  }finally{await b.close();s.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
