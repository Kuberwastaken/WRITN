// node lab.js [directory for desktop and phone proofs]
const { serve, open, wait }=require('./browser');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
  const s=await serve(), {page,b,errors}=await open({w:1366,h:968});
  const read=()=>page.evaluate(()=>Array.from(__hero.hand.z));
  const click=q=>page.$eval(q,b=>b.click());
  const settle=()=>page.waitForFunction(()=>window.__hero&&!__hero.busy&&document.querySelectorAll('#family button').length===4,{timeout:90000});
  async function shot(name){
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'viewport overflow');
    if(process.argv[2])await page.screenshot({path:path.resolve(process.argv[2],'lab-'+name+'.png')});
  }
  try{
    await page.goto(s.url+'lab.html');
    await settle();await wait(900);
    await shot('desktop');
    const first=await read();
    await page.focus('#axes input');
    await page.keyboard.press('ArrowRight');
    assert.notDeepEqual(await read(),first);
    await click('#undo');
    assert.deepEqual(await read(),first);
    await click('#family button');
    assert.notDeepEqual(await read(),first);
    await click('#plain');
    assert.deepEqual(await read(),first);
    await page.evaluate(()=>window.__wild(2026));
    assert.equal(new URL(page.url()).hash,'#2026');
    const study=await read();
    await page.reload(); await settle();
    assert.deepEqual(await read(),study);
    await click('#plain');
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
    await wait(1800);await shot('mobile');
    await click('[aria-controls=mix]');
    await page.focus('#nums');await page.keyboard.press('ArrowDown');
    assert.notDeepEqual(await read(),first);
    await click('[aria-controls=finish]');
    await page.focus('#knobs .cap');await page.keyboard.press('ArrowUp');
    assert(await page.evaluate(()=>__points.covered));
    await click('#clear');
    assert(!(await page.evaluate(()=>__points.covered)));
    await page.focus('#atlas');await page.keyboard.press('ArrowRight');
    await click('#takeMap');
    await settle();
    const vector=await read();
    assert.notDeepEqual(vector,first);
    await page.evaluate(()=>__hero.type('Ink test'));
    await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),click('#use')]);
    assert.equal(new URL(page.url()).search,'?lab=1');
    const saved=await page.evaluate(()=>[JSON.parse(sessionStorage.getItem('writn.lab')),sessionStorage.getItem('writn.lab.text')]);
    assert.deepEqual(saved,[vector,'Ink test']);
    await page.waitForSelector('#writer[data-ready=true]',{timeout:90000});
    assert.equal(await page.$eval('#input',el=>el.value),'Ink test');
    assert.deepEqual(errors.filter(e=>e.startsWith('pageerror:')),[]);
    console.log('Lab passed on desktop and mobile. Checked axes, undo, variations, numbered studies, ink, coordinates, map and writer handoff.');
  }finally{await b.close();s.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
