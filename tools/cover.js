// Regenerate four-study plates for social cards and the project page.
const {serve,open}=require('./browser');
const fs=require('node:fs'),path=require('node:path');
(async()=>{
  const {page,b}=await open(),s=await serve();
  try{
    await page.goto(s.url+'llms.txt');
    const png=await page.evaluate(async()=>{
      const sheet=document.createElement('canvas');sheet.width=1280;sheet.height=672;
      const c=sheet.getContext('2d');
      c.fillStyle='#f7f5ee';c.fillRect(0,0,1280,672);
      const tiles=await Promise.all(['market','garden','river','iris'].map(async key=>{
        const img=new Image();img.src='sources/'+key+'.webp';await img.decode();return img;
      }));
      for(const [i,img] of tiles.entries())c.drawImage(img,16+630*(i%2),16+322*Math.floor(i/2),618,310);
      return sheet.toDataURL().split(',')[1];
    });
    fs.writeFileSync(path.join(__dirname,'../site/og.png'),Buffer.from(png,'base64'));
  }finally{await b.close();s.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
