(() => {
  const tag=document.currentScript;
  const base=new URL('../',tag.src).href;
  const nav=document.createElement('writn-nav');
  tag.after(nav);
  const root=nav.attachShadow({mode:'open'});
  const links=[['Studio','./'],['Writer','writer.html'],['Neural lab','lab.html'],['Materials','materials.html'],['About','about.html']];
  const active=name=>name===tag.dataset.page?'aria-current="page"':'';
  root.innerHTML=`<style>
  :host{display:block;background:#f7f5ee;color:#191816;position:relative;z-index:50;line-height:1}
  *{box-sizing:border-box}
  header,nav,a,aside{display:flex;align-items:center}
  header{height:76px;justify-content:space-between;padding:0 3.6vw;border-bottom:1px solid #19181638;font:500 15px/1 Helvetica,Arial,sans-serif;letter-spacing:-.02em}
  nav{gap:clamp(24px,2.6vw,56px);position:absolute;left:50%;transform:translateX(-50%)}
  a{position:relative;color:inherit;text-decoration:none;min-height:40px;white-space:nowrap}
  .logo{font:1000 34px/1 Helvetica,Arial,sans-serif;letter-spacing:-.084em;gap:9px}
  .logo img{width:37px;height:37px}
  aside{gap:24px}
  nav a[aria-current],a:hover{color:#253beb}
  nav a[aria-current]:after{content:"";position:absolute;left:0;right:0;bottom:3px;height:1px;background:currentColor}
  .cta{padding:0 16px;color:#fff;background:#253beb;border-radius:4px;gap:14px}
  .cta:hover{background:#171615;color:white}
  .arrow{font-size:19px;font-weight:400;line-height:1}
  button{display:none;background:none;border:0;color:inherit;font:inherit}
  :focus-visible{outline:2px solid #253beb;outline-offset:4px}
  @media(max-width:1160px){aside a:first-child{display:none}}
  @media(max-width:940px){
    header{height:64px;padding:0 5vw;font-size:14px}
    .logo{font-size:26px;gap:6px}.logo img{width:28px;height:28px}
    aside{gap:10px}.cta{min-height:35px;gap:7px;padding:0 11px}
    button{display:grid;place-content:center;min-height:40px;width:32px;gap:6px;cursor:pointer}
    button:before,button:after{content:"";height:1.5px;width:23px;background:currentColor}
    nav{display:none;top:100%;background:#f7f5ee;left:0;transform:none;width:100%;padding:14px 5vw;border-bottom:1px solid #19181638;justify-content:space-between;gap:5px;font-size:13px}
    nav.open{display:flex}
  }
  </style><header>
    <a class="logo" href="${base}" aria-label="WRITN home"><img src="${base}icon.svg" alt="">WRITN</a>
    <nav id="menu" aria-label="Main">${links.map(([n,url])=>'<a href="'+base+url+'" '+active(n)+'>'+n+'</a>').join('')}</nav>
    <aside><a href="https://github.com/Kuberwastaken/WRITN">GitHub ↗</a>
    <a class="cta" href="${base}teach/" ${active('Teach')}>Teach WRITN <span class="arrow">↗</span></a>
    <button aria-expanded="false" aria-controls="menu" aria-label="Navigation"></button></aside>
  </header>`;
  const btn=root.querySelector('button');
  const toggle=on=>{
    btn.setAttribute('aria-expanded',String(on));
    root.querySelector('nav').classList.toggle('open',on);
  };
  btn.onclick=()=>toggle(btn.getAttribute('aria-expanded')==='false');
  nav.onkeydown=e=>{if(e.key==='Escape')toggle(false);};
  nav.onfocusout=()=>queueMicrotask(()=>{if(!root.activeElement)toggle(false);});
})();
