// Run from tools/. --build writes the fifth Studio thumbnail.
const {serve,open,wait}=require('./browser');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
  const {page,b,errors}=await open({w:1440,h:900}),s=await serve();
  const root=path.join(__dirname,'../site/sources'),shots=path.join(__dirname,'shots');
  fs.mkdirSync(shots,{recursive:true});
  try{
    if(process.argv.includes('--build')){
      await page.goto(s.url+'llms.txt');
      await page.addScriptTag({url:s.url+'js/axon.js'});
      const raw=await page.evaluate(()=>{
        const cv=document.createElement('canvas');cv.width=720;cv.height=288;
        WritnAxon.paint(cv.getContext('2d'),WritnAxon.arrange('AXON',720,288));
        return cv.toDataURL('image/webp',.98).split(',')[1];
      });
      fs.writeFileSync(path.join(root,'axon.webp'),Buffer.from(raw,'base64'));
    }
    await page.goto(s.url+'?piece=axon');
    await page.waitForSelector('#art[data-ready=true]');
    await wait(200);
    await page.screenshot({path:path.join(shots,'axon.png'),fullPage:true});
    const checks=await page.evaluate(()=>{
      const A=WritnAxon,chars='ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890';
      const keys=new Set(),corners=A.corners;
      for(const ch of chars){
        const edges=A.edges(ch);
        for(const [a,b] of edges){
          if(corners[a].filter((v,i)=>v!==corners[b][i]).length!==1)throw Error('Non-edge in '+ch);
        }
        keys.add(edges.map(([a,b])=>Math.min(a,b)*8+Math.max(a,b)).sort().join('/'));
        if(!A.strokes()[ch].lines.length)throw Error('Missing route for '+ch);
      }
      const normal=A.camera(0,0),turn=A.camera(18,0);
      const dist=frame=>Math.abs(A.project(corners[0],frame)[0]-A.project(corners[7],frame)[0]);
      return [keys.size,dist(normal),dist(turn),document.querySelectorAll('#forms button').length];
    });
    assert.equal(checks[0],36);assert.equal(checks[1],0);assert(checks[2]>.1);assert.equal(checks[3],36);
    const rect=await (await page.$('#art')).boundingBox();
    const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+85,y-40,{steps:6});await page.mouse.up();
    assert.notEqual(await page.$eval('#yaw',e=>e.value),'0');
    await page.screenshot({path:path.join(shots,'axon-turn.png')});
    await page.evaluate(()=>{
      window.files={};
      HTMLAnchorElement.prototype.click=function(){fetch(this.href).then(r=>r.blob()).then(blob=>window.files[this.download]=blob);};
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>window.copied=value}});
    });
    await page.click('#homeAngle');
    await page.keyboard.type('WrItN 26');await page.keyboard.press('Escape');
    assert.equal(await page.$eval('#words',el=>el.value),'WrItN 26');
    await page.select('#finish','graphite');
    await page.click('#copyLink');await page.waitForFunction(()=>!!window.copied);
    const link=await page.evaluate(()=>window.copied);
    assert.equal(new URL(link).searchParams.get('finish'),'graphite');
    await page.click('#save');await page.click('#vector');await page.click('#sheet');
    await page.waitForFunction(()=>Object.keys(files).length===3);
    const results=await page.evaluate(async()=>{
      const a=await createImageBitmap(files['WRITN-axon.png']),b=await createImageBitmap(files['WRITN-Axon.specimen.png']);
      const svg=await files['WRITN-Axon.svg'].text();
      return [a.width,b.width,svg.includes('<polygon')&&!svg.includes('<text')];
    });
    assert.deepEqual(results,[2800,2400,true]);
    if(process.argv.includes('--build')){
      const png=await page.evaluate(async()=>{document.querySelector('#homeAngle').click();delete files['WRITN-Axon.specimen.png'];document.querySelector('#sheet').click();
        return new Promise(resolve=>{
          const t=setInterval(()=>{
            const blob=files['WRITN-Axon.specimen.png'];if(!blob)return;clearInterval(t);
            const f=new FileReader();f.onload=()=>resolve(f.result.split(',')[1]);f.readAsDataURL(blob);
          },50);
        });
      });
      fs.writeFileSync(path.join(__dirname,'../docs/axon.png'),Buffer.from(png,'base64'));
    }
    await page.goto(link);
    assert.equal(await page.$eval('#finish',el=>el.value),'graphite');
    await page.setViewport({width:390,height:844,deviceScaleFactor:1,isMobile:true,hasTouch:true});
    await page.goto(s.url+'?piece=axon');await page.waitForSelector('#art[data-ready=true]');
    await wait(200);
    await page.screenshot({path:path.join(shots,'axon-mobile.png')});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
    await page.click('#gallery button:nth-child(2)');await page.waitForSelector('#art[data-ready=true]');
    await page.select('#myHand','axon');await wait(120);
    assert.equal(await page.$eval('#copyLink',el=>el.disabled),false);
    await page.goto(s.url+'materials.html?strokes=axon&face=Carbon&text=AXON');
    assert.equal(await page.$eval('#source',el=>el.value),'axon');
    await page.click('#export');
    assert.equal(await page.$eval('#copy',el=>el.hidden),false);
    assert.deepEqual(errors,[]);
    console.log('Axon passed · 36 cube routes, rotation, input, sharing, three exports, mobile and remixed strokes.');
  }finally{await b.close();s.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
