/* WRITN browser component v1. Host this script with its js, vendor, model
   and matter/shared directories. Text stays available during loading. */
(() => {
  'use strict';
  if(customElements.get('writn-text'))return;
  const root=new URL('./',document.currentScript.src);
  const here=p=>new URL(p,root).href;
  function script(name){
    return new Promise((resolve,reject)=>{
      const el=document.createElement('script');
      el.src=here(name+'.js');el.onload=resolve;
      el.onerror=()=>reject(Error('Could not load '+name));document.head.append(el);
    });
  }
  async function setup(){
    if(!window.tf)await script('vendor/tf.min');
    await script('js/model');
    await Promise.all(['js/read','js/hand','js/structure-fit','js/structure','js/coarticulation','matter/shared/writn-core'].map(script));
    await script('js/flow');
    const [model,studies]=await Promise.all([WritnModel.load(here('model/')),
      fetch(here('model/studies.json')).then(r=>r.json()), WritnStructure.load()]);
    return {model,studies};
  }
  let pending;
  const engine=()=>pending??=setup().catch(err=>{pending=null;throw err;});

  async function fromSource(model,studies,id,src){
    if(src){
      const response=await fetch(new URL(src,document.baseURI));
      if(!response.ok)throw Error('Could not load the style file');
      if(Number(response.headers.get('content-length'))>33554432)throw Error('Style exceeds 32 MB');
      const data=await response.text();
      if(data.length>33554432)throw Error('Style exceeds 32 MB');
      return WritnFile.open(model,data);
    }
    const entry=studies.find(s=>s.name.toLowerCase()===id.toLowerCase());
    if(!entry)throw Error('Unknown WRITN identity');
    return Object.assign(new WritnHand(entry.zs.map(z=>Float32Array.from(z)),{name:entry.name}),
      {structure:entry.structure,observed:entry.sample,gap:entry.gap});
  }

  class WritnText extends HTMLElement{
    static get observedAttributes(){return ['study','src','context','seed','ink','pace','bend'];}
    constructor(){
      super();
      const shadow=this.attachShadow({mode:'open'});
      shadow.innerHTML='<style>:host{display:block}canvas{display:block;width:100%;height:100%;object-fit:contain} [hidden]{display:none!important}</style><slot></slot><canvas hidden aria-hidden="true"></canvas>';
      this.cv=shadow.querySelector('canvas');
      this.slotEl=shadow.querySelector('slot');
      this.changes=new MutationObserver(()=>this.refresh());
      this.resize=new ResizeObserver(()=>{
        if(this.clientWidth!==this.width)this.refresh();
      });
      this.revision=0;
    }
    connectedCallback(){
      this.changes.observe(this,{childList:true,characterData:true,subtree:true});
      this.resize.observe(this);this.refresh();
    }
    disconnectedCallback(){
      this.changes.disconnect();this.resize.disconnect();this.revision++;
      if(!this.busy)this.release();
    }
    attributeChangedCallback(){if(this.isConnected)this.refresh();}
    release(){this.hand?.dispose();this.hand=null;this.key=null;}
    refresh(){
      ++this.revision;
      if(!this.busy)this.render();
    }
    async render(){
      this.busy=true;
      try{
        while(this.isConnected){
          const revision=this.revision;
          try{
            const text=this.textContent.trim();
            if(!text){this.cv.hidden=true;this.slotEl.hidden=false;this.removeAttribute('aria-label');break;}
            this.width=this.clientWidth;
            const {model,studies}=await engine();
            if(revision!==this.revision)continue;
            const src=this.getAttribute('src'),study=this.getAttribute('study')||'Velvet',key=JSON.stringify([src,study]);
            if(this.key!==key){
              this.release();this.hand=await fromSource(model,studies,study,src);this.key=key;
            }
            if(revision!==this.revision)continue;
            const opts={ratio:Math.min(12,Math.max(1.5,(this.width||600)/155))};
            for(const [k,a,b] of [['context',0,2],['seed',0,4294967295],['pace',-1,1],['bend',-.5,.5]]){
              if(!this.hasAttribute(k))continue;
              const v=Number(this.getAttribute(k));
              if(!Number.isFinite(v))throw Error('Invalid '+k);
              opts[k]=Math.min(b,Math.max(a,v));
            }
            const ink=this.getAttribute('ink')||'#253beb';
            if(!/^#[0-9a-f]{6}$/i.test(ink))throw Error('Use six-digit hex for ink');
            const proof=await WritnFlow.write(model,this.hand,text,opts);
            if(revision!==this.revision)continue;
            const ratio=proof.width/proof.height;
            this.cv.width=Math.max(1,Math.round(Math.min(3200,(this.width||600)*2,3200*ratio)));
            this.cv.height=Math.max(1,Math.round(this.cv.width/ratio));
            WritnFlow.draw(this.cv,proof,ink);
            this.slotEl.hidden=true;this.cv.hidden=false;
            this.setAttribute('role','img');this.setAttribute('aria-label',text);
            this.dispatchEvent(new CustomEvent('writn-ready',{detail:{text,study:this.hand.name}}));
          }catch(error){
            if(revision!==this.revision)continue;
            this.cv.hidden=true;this.slotEl.hidden=false;this.removeAttribute('aria-label');this.removeAttribute('role');
            this.dispatchEvent(new CustomEvent('writn-error',{detail:{message:error.message}}));
          }
          if(revision===this.revision)break;
        }
      }finally{this.busy=false;if(!this.isConnected)this.release();}
    }
  }
  customElements.define('writn-text',WritnText);
})();
