const { serve, open, wait } = require('./browser');
const assert = require('node:assert/strict');
const fs = require('node:fs');

(async () => {
  const s = await serve(), { b, page, errors } = await open({w:1280,h:800});
  const ready = () => page.waitForFunction(() => window.WritnTeach, {timeout:90000});
  fs.mkdirSync('shots', { recursive: true });
  try {
    await page.goto(s.url + 'teach/');
    await ready();
    await page.screenshot({path:'shots/teach-start.png'});
    await page.setViewport({width:390,height:844});
    await wait(250);
    await page.screenshot({path:'shots/teach-phone.png',fullPage:true});
    await page.evaluate(() => {
      document.querySelector('#words').value = 'H';
      document.querySelector('#words').dispatchEvent(new Event('input'));
    });
    const pad = await (await page.$('#sheet canvas')).boundingBox();
    for (const [x,y,dx,dy] of [[60,145,0,78],[120,145,0,78],[60,185,60,0]]) {
      await page.mouse.move(pad.x+x,pad.y+y);
      await page.mouse.down();
      await page.mouse.move(pad.x+x+dx,pad.y+y+dy,{steps:10});
      await page.mouse.up();
    }
    await page.evaluate(() => document.querySelector('#read').click());
    await page.waitForFunction(() => WritnTeach.result || document.querySelector('#say').classList.contains('bad'));
    assert.equal(await page.evaluate(() => WritnTeach.result?.samples[0].ch), 'H');
    await page.evaluate(() => document.querySelector('#wipe').click());
    await page.setViewport({width:1280,height:800});
    await wait(250);
    await page.click('#read');
    assert.match(await page.$eval('#say', el => el.textContent), /Write something/);
    await page.click('[data-tab=photo]');
    await page.evaluate(async () => {
      const cv = document.createElement('canvas');
      cv.width = 600; cv.height = 160;
      const ctx = cv.getContext('2d');
      ctx.font = '100px Georgia';
      ctx.fillText('Hello', 60, 120);
      const blob = await new Promise(done => cv.toBlob(done));
      await WritnTeach.take(new File([blob], 'sample.png', {type:'image/png'}));
    });
    await page.type('#words','Hello');
    await page.click('#read');
    await page.waitForFunction(() => !document.querySelector('#read').disabled, {timeout:60000});
    assert.equal(await page.evaluate(() => WritnTeach.result.samples.length), 5);
    await page.screenshot({path:'shots/teach-read.png'});
    await page.click('#read');
    await page.waitForFunction(() => /^Step/.test(document.querySelector('#lt').textContent), {timeout:90000});
    if (process.env.EARLY) await page.evaluate(() => document.querySelector('#stop').click());
    await page.waitForFunction(() => WritnTeach.hand && !document.querySelector('#save').disabled, {timeout:90000});
    await page.evaluate(() => {
      document.querySelector('#name').value = 'Test <x>';
      const axis = document.querySelector('[data-ax=slant]');
      axis.value = '1.5';
      axis.oninput();
      document.querySelector('#cont').click();
      document.querySelector('#save').click();
    });
    await page.waitForSelector('#collection .title');
    await wait(500);
    await page.screenshot({path:'shots/teach-grown.png',fullPage:true});
    const library = () => page.evaluate(() => WritnLibrary.list());
    const rows = await library();
    assert.equal(rows.length,1);
    assert.equal(rows[0].name, 'Test <x>');
    const file = await page.evaluate(id => WritnLibrary.read(id), rows[0].id);
    assert.equal(JSON.parse(file).preview.dials.slant, 1.5);
    await page.reload();
    await ready();
    assert.equal(await page.$eval('#name', el => el.value), 'Test <x>');
    assert.equal(await page.evaluate(() => WritnTeach.writer.axes.slant), 1.5);
    assert.equal(await page.evaluate(() => WritnTeach.writer.ink.lines), 1);
    await page.evaluate(() => {
      document.querySelector('#name').value = 'Renamed';
      document.querySelector('#save').click();
    });
    await page.waitForFunction(() => document.querySelector('#collection .title').textContent === 'Renamed');
    assert.equal((await library()).length, 1);
    page.once('dialog', d => d.accept());
    await page.evaluate(() => document.querySelector('.remove').click());
    await page.waitForSelector('#collection li', {hidden:true});
    assert.equal((await library()).length,0);
    await page.evaluate(async source => {
      await WritnTeach.take(new File([source], 'test.writn'));
      document.querySelector('#save').click();
    }, file);
    await page.waitForSelector('#collection li');
    assert.equal((await library())[0].name, 'Test <x>');
    await page.evaluate(async () => WritnTeach.take(new File(['oops'], 'bad.writn')));
    assert.match(await page.$eval('#say', el => el.textContent), /valid .writn/);
    const link = await page.$eval('#collection a', el => el.href);
    const id = new URL(link).searchParams.get('hand');
    assert.equal(id, (await library())[0].id);
    await page.evaluate(async () => {
      WritnLibrary.save = async () => { throw new DOMException('Storage full', 'QuotaExceededError'); };
      await document.querySelector('#save').onclick();
    });
    assert.match(await page.$eval('#saved', el => el.textContent), /full or blocked/);
    const exported = await page.evaluate(async () => {
      let size;
      WritnApp.save = blob => { size = blob.size; };
      await document.querySelector('#keep').onclick();
      return size;
    });
    assert.ok(exported > 1000);
    // Exercise the cold path, without Teach's model or preloaded runtime.
    await page.goto(link);
    await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('strokes are ready'), {timeout:60000});
    assert.equal(await page.$eval('#source', el => el.value),id);
    await page.screenshot({path:'shots/teach-personal.png'});
    const metrics = await page.evaluate(async id => {
      const custom = await WritnLearned(id);
      const canvas = document.createElement('canvas');
      canvas.id = 'result';
      canvas.width = 1024;
      canvas.height = 440;
      document.body.prepend(canvas);
      for (const {id} of WritnLoom.faces) {
        WritnLoom.paint(canvas, WritnLoom.plan('WRITN', id, {custom}, 2.32));
      }
      WritnLoom.paint(canvas, WritnLoom.plan('Hello', 0, {custom}, 2.32));
      const lines = Object.values(custom).flatMap(g => g.lines);
      const gaps = lines.flatMap(l => l.slice(1).map(([x,y], i) => Math.hypot(x-l[i][0],y-l[i][1])));
      return {
        letters: Object.keys(custom).length,
        complete: Array.from('HelloWRITN').every(ch => custom[ch]),
        good: lines.every(l => l.length >= 2 && l.every(p => p.every(Number.isFinite))),
        mean: gaps.reduce((a,b) => a+b, 0) / gaps.length
      };
    },id);
    console.log(metrics);
    await (await page.$('#result')).screenshot({path:'shots/teach-loom.png'});
    assert.ok(metrics.complete && metrics.good && metrics.letters > 60);
    assert.ok(metrics.mean > 1.2 && metrics.mean < 1.5);
    assert.equal(errors.length, 0, errors.join('\n'));
    console.log('ok  Training, save, reopen, rename, remove, import and invalid file handling');
  } finally {
    console.log(errors);
    await b.close();
    s.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
