// Rebuild the ten starter identities from single words. The fitter is given
// only the rendered sample fields. It has to choose its own structural prior.
const {serve,open}=require('./browser');
const fs=require('node:fs'),path=require('node:path');
(async()=>{
  const s=await serve(), {b,page,errors}=await open({w:1420,h:1560});
  try{
    await page.goto(s.url+'llms.txt');
    for(const name of ['vendor/tf.min','matter/shared/writn-core','matter/shared/hand-data','js/model','js/read','js/structure-fit','js/structure','js/coarticulation','js/flow'])
      await page.addScriptTag({url:s.url+name+'.js'});
    page.on('console',m=>{if(m.type()==='log')console.log(m.text());});
    const {data,poster}=await page.evaluate(async ()=>{
      const [model,bank]=await Promise.all([WritnModel.load('model/'),WritnStructure.load()]);
      let seed=67;
      Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
      const recipes=[
        ['Velvet','mango','shrikhand',.94,1.07,.09,.018],
        ['Ballpoint','handy','Kuber',1,1,0,.02],
        ['Broadside','mango','abrilfatface',1.05,1.04,-.065,.034],
        ['Overpass','magnify','bebasneue',.86,1.05,.035,.055],
        ['Marshmallow','mango','fredoka',1.17,.98,.05,.037],
        ['Tangle','magnify','pacifico',.94,.98,.09,-.01],
        ['Chalk','magnify','kalam',.88,1.02,-.04,.033],
        ['Quarry','magnify','bungee',1.08,.92,-.085,.037],
        ['Nocturne','magnify','unifrakturcook',1.08,1.04,.04,.031],
        ['Index','mango','spacemono',.92,.95,.11,.054]
      ];
      document.body.replaceChildren();document.body.style='margin:0;color:black;background:#f7f5ee';
      const data=[];
      let poster;
      for(const [name,sample,first,width,height,shear,gap] of recipes){
        const D=WRITN_HAND;
        const scale=700/Math.max(...D.chars.H[0].p.flat().map(p=>-p[1]));
        const anchor=bank.find(s=>s.id===first);
        const ref=document.createElement('canvas');ref.width=600;ref.height=186;
        const paths=[];
        const examples=Array.from(sample,(ch,index)=>{
          let parts;
          if(first==='Kuber'){
            parts=[];
            for(const loop of D.chars[ch][0].p){
              loop.forEach(([x,y],i)=>parts.push([i?'L':'M',[x*scale,y*scale]]));parts.push(['Z']);
            }
          }else{
            parts=WritnStructure.map(WritnStructure.commands(anchor.paths[ch]),(x,y)=>[
              x*width-y*shear+12*Math.sin(y*.009+index),height*y+10*Math.sin(x*.008+index)
            ]);
          }
          const box=WritnStructure.bounds(parts), d=WritnStructure.pointShape(parts);
          const p=new Path2D(d);paths.push({p,...box});
          const c=document.createElement('canvas');c.width=c.height=128;
          const ctx=c.getContext('2d',{willReadFrequently:true});
          ctx.scale(128/1500,128/1500);ctx.translate(300+model.info.shape.l[model.index.get(ch)]*1000-box.x0,1000);
          ctx.fill(p,anchor?'nonzero':'evenodd');
          const img=ctx.getImageData(0,0,128,128);
          return {ch,field:WritnRead.fieldOf(Float32Array.from({length:128*128},(_,i)=>img.data[i*4+3]/255))};
        });
        const cx=ref.getContext('2d'),sep=gap*1000;
        const w=paths.reduce((sum,p)=>sum+p.x1-p.x0+sep,0)-sep;
        const top=Math.min(...paths.map(p=>p.y0)),bottom=Math.max(...paths.map(p=>p.y1));
        const k=Math.min(ref.width/w,ref.height/(bottom-top))*.96;
        cx.translate((ref.width-w*k)*.5,(ref.height-(bottom-top)*k)*.5);cx.scale(k,k);cx.fillStyle='#191816';
        for(const m of paths){
          cx.save();cx.translate(-m.x0,-top);cx.fill(m.p,anchor?'nonzero':'evenodd');cx.restore();
          cx.translate(m.x1-m.x0+sep,0);
        }
        const hand=await model.learn(examples,{layers:[],steps:10,lrZ:model.info.recipe.lrZ*.35,close:{steps:0}});
        hand.structure=WritnStructure.fit(examples);
        console.log(name,JSON.stringify(hand.structure));
        const options={seed:42,context:1.08,observed:sample,gap};
        const held=await WritnFlow.write(model,hand,'letters',options);
        const row=document.createElement('div');
        row.style='display:flex;align-items:center;justify-content:space-evenly;height:154px;border-bottom:1px solid gray;';
        const title=document.createElement('div');title.textContent=name;title.style='font:18px Georgia;width:130px;';row.append(title);
        ref.style.width='300px';row.append(ref);
        const cv=document.createElement('canvas');cv.width=820;cv.height=132;
        WritnFlow.draw(cv,held);row.append(cv);document.body.append(row);
        if(!data.length){
          const plate=document.createElement('canvas');plate.width=2400;plate.height=760;
          WritnFlow.draw(plate,held);poster=plate.toDataURL('image/webp',.97);
        }
        data.push({name,sample,gap,structure:hand.structure,reference:ref.toDataURL('image/webp',.97),
          zs:hand.zs.map(v=>Array.from(v,x=>+x.toFixed(5)))});
        hand.dispose();
      }
      return {data,poster};
    });
    fs.mkdirSync(path.join(__dirname,'shots'),{recursive:true});
    await page.screenshot({path:path.join(__dirname,'shots','studies.png')});
    if(errors.length)throw Error(errors.join('\n'));
    const dest=str=>path.join(__dirname,'../site/model',str);
    fs.writeFileSync(dest('studies.json'),JSON.stringify(data));
    fs.writeFileSync(dest('first.webp'),Buffer.from(poster.split(',')[1],'base64'));
    fs.writeFileSync(dest('mango.webp'),Buffer.from(data[0].reference.split(',')[1],'base64'));
  }finally{await b.close();s.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
