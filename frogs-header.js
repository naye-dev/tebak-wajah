(() => {
  "use strict";
  const script=document.currentScript;
  const standalone=script.hasAttribute("data-standalone");
  const header=document.createElement("header");
  header.className="frogs-header";
  header.innerHTML=`
    <a class="frogs-header-brand" href="./"><img src="frogs-logo.png" alt=""> <span>Frogs Play</span></a>
    <a class="frogs-header-home" href="./">Beranda</a>
    <div class="frogs-header-controls">
      <button class="theme-toggle sound-toggle" id="themeToggle" type="button" aria-label="Aktifkan tema malam" aria-pressed="false"><span class="toggle-icon">🌙</span> <span class="toggle-label">Malam</span></button>
      <button class="sound-toggle" id="soundToggle" type="button" aria-label="Matikan suara"><span class="toggle-icon">🔊</span> <span class="toggle-label">Suara ON</span></button>
    </div>`;
  script.replaceWith(header);
  function updateHeaderScroll(){
    header.classList.toggle("is-scrolled",window.scrollY>12);
  }
  window.addEventListener("scroll",updateHeaderScroll,{passive:true});
  updateHeaderScroll();
  const dialog=document.createElement("dialog");
  dialog.className="frogs-confirm";
  dialog.innerHTML='<div class="frogs-confirm-card"><span class="frogs-confirm-mark" aria-hidden="true">!</span><h2 class="frogs-confirm-title">Konfirmasi</h2><p class="frogs-confirm-message"></p><div class="frogs-confirm-actions"><button type="button" class="frogs-confirm-cancel">Batal</button><button type="button" class="frogs-confirm-ok">Keluar room</button></div></div>';
  document.body.append(dialog);
  window.frogsConfirm=(message,title="Konfirmasi",confirmLabel="Keluar room")=>new Promise(resolve=>{
    const heading=dialog.querySelector(".frogs-confirm-title");
    const body=dialog.querySelector(".frogs-confirm-message");
    const cancel=dialog.querySelector(".frogs-confirm-cancel");
    const ok=dialog.querySelector(".frogs-confirm-ok");
    heading.textContent=title;body.textContent=message;ok.textContent=confirmLabel;
    let settled=false;
    const finish=value=>{if(settled)return;settled=true;dialog.close();resolve(value);};
    cancel.onclick=()=>finish(false);ok.onclick=()=>finish(true);
    dialog.oncancel=event=>{event.preventDefault();finish(false);};
    dialog.showModal();cancel.focus();
  });
  const theme=header.querySelector("#themeToggle"), sound=header.querySelector("#soundToggle");
  const read=key=>{try{return localStorage.getItem(key);}catch(_){return null;}};
  const save=(key,value)=>{try{localStorage.setItem(key,value);}catch(_){}};
  function setTheme(value){
    const dark=value==="dark";
    document.documentElement.dataset.theme=value;
    theme.querySelector(".toggle-icon").textContent=dark?"☀️":"🌙";
    theme.querySelector(".toggle-label").textContent=dark?"Siang":"Malam";
    theme.setAttribute("aria-pressed",String(dark));
    theme.setAttribute("aria-label",dark?"Aktifkan tema siang":"Aktifkan tema malam");
  }
  function setSound(muted){
    sound.querySelector(".toggle-icon").textContent=muted?"🔇":"🔊";
    sound.querySelector(".toggle-label").textContent=muted?"Suara OFF":"Suara ON";
    sound.setAttribute("aria-label",muted?"Nyalakan suara":"Matikan suara");
  }
  if(standalone){
    setTheme(read("tebakWajahTheme_v1")||"light");
    theme.onclick=()=>{
      const next=document.documentElement.dataset.theme==="dark"?"light":"dark";
      setTheme(next);save("tebakWajahTheme_v1",next);
    };
    let muted=read("frogsSoundMuted")==="true";
    setSound(muted);
    sound.onclick=()=>{muted=!muted;setSound(muted);};
  }else{
    document.addEventListener("DOMContentLoaded",()=>{
      if(read("frogsSoundMuted")==="true"&&sound.querySelector(".toggle-label").textContent==="Suara ON")sound.click();
    },{once:true});
  }
  sound.addEventListener("click",()=>queueMicrotask(()=>
    save("frogsSoundMuted",String(sound.querySelector(".toggle-label").textContent==="Suara OFF"))));
})();
