// Create the GitHub cover, contact sheet and social preview directly from the pens.
const {serve,open}=require('./browser');
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=(...parts)=>path.join(__dirname,'..',...parts);
(async()=>{
  const s=await serve(),{page,b,errors}=await open({w:1200,h:800});
  try{
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.goto(s.url+'materials.html');
    const draw=async(type,id=0,t=0)=>Buffer.from(await page.evaluate(({type,id,t})=>{
      const {faces,plan,paint}=WritnLoom;
      const cv=document.createElement('canvas'), c=cv.getContext('2d');
      const tile=(x,y,w,h,id,text,margin,seed=42)=>{
        c.fillStyle=faces[id].paper;c.fillRect(x,y,w,h);
        const plate=document.createElement('canvas');
        plate.width=w-2*margin;plate.height=h-2*margin;
        paint(plate,plan(text,id,{seed},plate.width/plate.height),t);
        c.drawImage(plate,x+margin,y+margin);
      };
      if(type==='sheet'){
        cv.width=1600;cv.height=1200;
        faces.forEach(({id,name,ink})=>{
          const x=(id%4)*400,y=Math.floor(id/4)*240;
          tile(x,y,400,240,id,'Aa',23);
          c.fillStyle=ink;c.font='18px Arial';c.fillText(name,x+18,y+220);
        });
      }else if(type==='og'){
        cv.width=1200;cv.height=630;
        tile(0,0,1200,480,0,'WRITN',30);
        [10,1,2,3,4,5,11,12].forEach((n,i)=>tile(i*150,480,150,150,n,'Aa',13));
      }else{
        cv.width=960;cv.height=318;
        tile(0,0,960,318,id,'WRITN',9);
      }
      return cv.toDataURL('image/png').split(',')[1];
    },{type,id,t}),'base64');
    fs.writeFileSync(root('docs','materials.png'),await draw('og'));
    fs.writeFileSync(root('docs','collection.png'),await draw('sheet'));
    const dir=root('tools','shots','frames');fs.mkdirSync(dir,{recursive:true});
    let i=0;
    for(const id of [0,10,1,2,3,12,11,17]) for(let j=0;j<11;j++){
      fs.writeFileSync(path.join(dir,String(i++)+'.png'),await draw('motion',id,j*.14));
    }
    execFileSync('ffmpeg',['-loglevel','error','-y','-framerate','10','-i',path.join(dir,'%d.png'),'-frames:v',String(i),'-c:v','libwebp_anim','-quality','81','-loop','0',root('docs','writing.webp')]);
    if(errors.length)throw Error(errors.join('\n'));
  }finally{await b.close();s.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
