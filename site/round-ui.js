(() => {
  "use strict";
  let signature="", current=null, busy=false, decisionLockUntil=0;
  let lastPhaseKey="", playerTurnKey="", activeKey="", lastWrongCount=0;
  let soundDb=null, soundCache=new Map(), soundMuted=false, playingAudio=null;
  const SOUND_NAMES=["mulai","benar","salah","next","selesai"];
  const CUSTOM_KEY="__custom__";
  function node(tag,text,cls){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;}
  function openSoundDb(){
    if(soundDb)return Promise.resolve(soundDb);
    if(!window.indexedDB)return Promise.resolve(null);
    return new Promise(resolve=>{
      const req=indexedDB.open("tebak-wajah-soundboard",1);
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains("audio"))req.result.createObjectStore("audio");};
      req.onsuccess=()=>{soundDb=req.result;resolve(soundDb);};req.onerror=()=>resolve(null);
    });
  }
  async function localAudio(key){
    if(soundCache.has(key))return soundCache.get(key);
    const db=await openSoundDb();if(!db)return null;
    return new Promise(resolve=>{try{const req=db.transaction("audio").objectStore("audio").get(key);req.onsuccess=()=>{soundCache.set(key,req.result||null);resolve(req.result||null);};req.onerror=()=>resolve(null);}catch(_){resolve(null);}});
  }
  async function saveAudio(key,file){
    const db=await openSoundDb();if(!db)return false;
    return new Promise(resolve=>{try{const tx=db.transaction("audio","readwrite");tx.objectStore("audio").put(file,key);tx.oncomplete=()=>{soundCache.set(key,file);resolve(true);};tx.onerror=()=>resolve(false);}catch(_){resolve(false);}});
  }
  async function savedCustomLabels(){
    const db=await openSoundDb();if(!db)return [];
    return new Promise(resolve=>{try{const req=db.transaction("audio").objectStore("audio").get("__custom_labels__");req.onsuccess=()=>{try{resolve(JSON.parse(req.result||"[]"));}catch(_){resolve([]);}};req.onerror=()=>resolve([]);}catch(_){resolve([]);}});
  }
  async function playSound(key){
    if(soundMuted)return;
    try{
      const local=await localAudio(key);let src=local?URL.createObjectURL(local):"./sounds/"+(key===CUSTOM_KEY?"":key+".mp3");
      if(!src)return;
      const audio=new Audio(src);playingAudio=audio;
      audio.onended=()=>{if(local)URL.revokeObjectURL(src);if(playingAudio===audio)playingAudio=null;};
      audio.onerror=()=>{if(local)URL.revokeObjectURL(src);if(playingAudio===audio)playingAudio=null;};
      await audio.play();
    }catch(_){/* Missing files and blocked autoplay are safe no-ops. */}
  }
  function stopSound(){if(playingAudio){playingAudio.pause();playingAudio.currentTime=0;playingAudio=null;}}
  function soundboard(){
    const details=node("details",undefined,"soundboard");
    details.append(node("summary","Soundboard"));
    const grid=node("div",undefined,"soundboard-grid");
    const titles={mulai:"Mulai",benar:"Benar",salah:"Salah",next:"Next",selesai:"Selesai"};
    for(const key of SOUND_NAMES){
      const row=node("div",undefined,"soundboard-row");row.append(node("strong",titles[key]));
      const play=node("button","▶ Putar","btn secondary");play.type="button";play.onclick=()=>playSound(key);
      const upload=node("label","Upload/Ganti Audio","btn ghost");
      const input=node("input");input.type="file";input.accept="audio/*,.mp3";input.hidden=true;
      input.onchange=async()=>{const file=input.files?.[0];if(file)await saveAudio(key,file);input.value="";};upload.append(input);row.append(play,upload);grid.append(row);
    }
    const custom=node("div",undefined,"soundboard-row soundboard-custom");
    const customName=node("input");customName.type="text";customName.maxLength=32;customName.placeholder="Nama tombol meme";customName.setAttribute("aria-label","Nama tombol meme custom");
    const customFile=node("input");customFile.type="file";customFile.accept="audio/*,.mp3";customFile.setAttribute("aria-label","Pilih audio meme custom");
    const add=node("button","Tambah tombol meme","btn secondary");add.type="button";add.onclick=async()=>{const file=customFile.files?.[0],name=customName.value.trim();if(!file||!name)return;const id="meme:"+Date.now();if(await saveAudio(id,file)){const labels=await savedCustomLabels();labels.push({id,name});const db=await openSoundDb();if(db)try{db.transaction("audio","readwrite").objectStore("audio").put(JSON.stringify(labels),"__custom_labels__");}catch(_){};customName.value="";customFile.value="";render(current.s,current.api);}};
    custom.append(customName,customFile,add);grid.append(custom);
    savedCustomLabels().then(labels=>{if(!details.isConnected)return;for(const item of labels){const play=node("button","▶ "+item.name,"btn ghost");play.type="button";play.onclick=()=>playSound(item.id);custom.after(play);}});
    const controls=node("div",undefined,"soundboard-controls");
    const stop=node("button","Stop","btn ghost");stop.type="button";stop.onclick=()=>{stopSound();window.dispatchEvent(new Event("frogs-sound-stop"));};
    const mute=node("button","Mute","btn ghost");mute.type="button";mute.setAttribute("aria-pressed","false");mute.onclick=()=>{soundMuted=!soundMuted;mute.textContent=soundMuted?"Unmute":"Mute";mute.setAttribute("aria-pressed",String(soundMuted));window.dispatchEvent(new CustomEvent("frogs-sound-mute",{detail:{muted:soundMuted}}));if(soundMuted)stopSound();};
    controls.append(stop,mute);details.append(grid,controls);return details;
  }
  function observeName(el){
    if(!el)return;
    const fit=()=>{const style=getComputedStyle(el),ctx=document.createElement("canvas").getContext("2d");if(!ctx)return;let size=parseFloat(style.fontSize);ctx.font=style.fontWeight+" "+size+"px "+style.fontFamily;while(size>28&&ctx.measureText(el.textContent).width>el.clientWidth){size--;ctx.font=style.fontWeight+" "+size+"px "+style.fontFamily;}el.style.fontSize=size+"px";};
    fit();if(window.ResizeObserver){const observer=new ResizeObserver(fit);observer.observe(el.parentElement);}
  }
  function render(s,api){
    const root=document.getElementById("challengeContent");if(!root)return;
    current={s,api};
    const phaseKey=s.round+":"+s.phase+":"+(s.winner||"");
    const wrongCount=s.queue.filter(p=>p.status==="wrong").length;
    if(s.host){
      if(!lastPhaseKey&&s.phase==="PREPARE")playSound("mulai");
      else if(s.phase==="ROUND_END"&&phaseKey!==lastPhaseKey)playSound(s.winner?"benar":"next");
      else if(wrongCount>lastWrongCount)playSound("salah");
      else if(s.phase==="BUZZ_OPEN"&&lastPhaseKey&&lastPhaseKey.split(":")[1]==="ROUND_END")playSound("next");
      else if(s.phase==="FINISHED"&&phaseKey!==lastPhaseKey)playSound("selesai");
    }
    lastPhaseKey=phaseKey;lastWrongCount=wrongCount;
    if(!s.host){const mine=s.phase==="IMPERSONATE"&&s.queue[s.active]?.isYou?String(s.round)+":"+s.active:"";if(mine&&mine!==playerTurnKey)try{navigator.vibrate?.([120,60,120]);}catch(_){}playerTurnKey=mine;}
    const key=JSON.stringify([s.phase,s.round,s.total,s.stage,s.queue,s.active,s.winner,s.answer,s.division,s.imageKey,Boolean(api.image)]);
    if(key===signature&&root.childElementCount)return;
    signature=key;root.replaceChildren();root.classList.toggle("round-host",Boolean(s.host));root.dataset.phase=s.phase;
    let content=root;
    if(s.host){const viewport=node("div",undefined,"stage-viewport"),stage=node("div",undefined,"stage");viewport.append(stage);root.append(viewport);content=stage;}
    const meta=node("div",undefined,"projector-meta");if(s.host)meta.append(node("h1","Tebak Wajah","projector-board-title"));
    meta.append(node("span","Ronde "+Math.min(s.round+1,s.total)+" dari "+s.total,"round-chip"));
    const labels={PREPARE:"Siap menebak",BUZZ_OPEN:"Acungkan jari",IMPERSONATE:"Peragaan dan tebakan",ROUND_END:"Jawaban terungkap",FINISHED:"Permainan selesai"};
    if(!s.host)meta.append(node("span",labels[s.phase]||s.phase,"round-chip"));
    content.append(meta);
    function actionButton(label,action,cls,confirmText){const b=node("button",label,"btn "+cls);b.type="button";b.onclick=async()=>{if(busy||((action==="correct"||action==="wrong")&&Date.now()<decisionLockUntil))return;if(confirmText&&!(await (window.frogsConfirm?.(confirmText,"Lewati foto","Lewati")??Promise.resolve(confirm(confirmText)))))return;if(action==="correct"||action==="wrong")decisionLockUntil=Date.now()+700;busy=true;b.disabled=true;const ok=await api.act(action,{round:s.round,active:s.active});busy=false;if(!ok)b.disabled=false;};return b;}
    const error=node("p","","error-message");error.id="roundError";error.setAttribute("role","alert");
    if(s.phase==="FINISHED"){
      content.append(node("h2","Permainan selesai!"),node("p","Semua ronde telah dimainkan. Terima kasih sudah ikut bermain!"));
      if(s.host)content.append(soundboard());
    }else if(s.host){
      const board=node("div",undefined,"projector-board"),photo=node("div",undefined,"projector-board-photo");
      if(s.phase==="PREPARE")photo.append(node("p","Siap-siap!","board-prepare"));
      else if(api.image){photo.style?.setProperty("--photo-url","url("+JSON.stringify(api.image)+")");const img=node("img");img.src=api.image;img.alt=s.stage==="full"?"Foto lengkap":"Foto petunjuk";photo.append(img);}
      else photo.append(node("p","Memuat foto…"));board.append(photo);
      const side=node("aside",undefined,"projector-board-side"),turn=node("div",undefined,"board-turn");
      const active=s.phase==="IMPERSONATE"?s.queue[s.active]:null;
      if(active){turn.append(node("p",s.queue.some(p=>p.status==="wrong")?"Giliran sekarang":"Tercepat mengacung","board-eyebrow"),node("strong",active.name,"board-player-name"),node("p","Peragakan, lalu sebut namanya!","board-instruction"));}
      else if(s.phase==="ROUND_END")turn.append(node("p",s.winner?"Jawaban benar":"Ronde dilewati","board-eyebrow"),node("strong",s.answer||"Siap lanjut","board-player-name"),s.winner?node("p",s.winner+" berhasil menebak!","board-instruction"):node("span"));
      else turn.append(node("p",s.phase==="PREPARE"?"Persiapan ronde":"Menunggu acungan","board-eyebrow"));side.append(turn);
      const pending=s.queue.filter(p=>p.status==="pending");if(pending.length){const box=node("div",undefined,"board-queue");box.append(node("h3","Antrean berikutnya","board-queue-title"));const list=node("ol",undefined,"board-queue-list");pending.forEach(p=>list.append(node("li",p.name)));box.append(list);side.append(box);}board.append(side);
      const controls=node("div",undefined,"board-actions"),correct=actionButton("✓ Benar","correct","decision-correct"),wrong=actionButton("✕ Salah","wrong","decision-wrong");correct.disabled=wrong.disabled=!active;
      const next=actionButton(s.phase==="PREPARE"?"Mulai Ronde":s.round+1>=s.total?"Selesai":"Next","next","board-next");
      const skip=actionButton("Lewati foto","abandon","board-skip","Lewati foto ronde ini?");skip.disabled=! ["PREPARE","BUZZ_OPEN","IMPERSONATE"].includes(s.phase);
      controls.append(correct,wrong,next,skip);content.append(board,controls,soundboard());observeName(content.querySelector(".board-player-name"));
    }else{
      const panel=node("section",undefined,"projector-player");panel.append(node("h2",labels[s.phase]||"Tebak Wajah"));
      const hand=s.queue.find(p=>p.isYou);let status=s.phase==="PREPARE"?"Bersiap untuk ronde berikutnya.":"Tekan saat kamu siap menjawab.";
      if(hand)status=hand.status==="pending"?"Kamu antrean #"+(s.queue.indexOf(hand)+1)+". "+(s.queue[s.active]?.name||"Peserta lain")+" sedang menjawab.":({active:"Giliranmu! Peragakan, lalu sebut namanya.",wrong:"Tebakan belum tepat.",won:"Tebakan benar!"})[hand.status]||status;
      else if(s.phase==="IMPERSONATE"&&s.queue[s.active])status=s.queue[s.active].name+" sedang menjawab.";
      if(s.phase==="ROUND_END")status=s.winner?s.winner+" menjawab benar.":"Ronde dilewati.";
      panel.append(node("p",status));const buzz=actionButton("Acungkan Jari","buzz","participant-buzz");buzz.disabled=Boolean(hand)||!["BUZZ_OPEN","IMPERSONATE"].includes(s.phase);if(hand)buzz.classList.add("is-queued");
      buzz.innerHTML='<svg class="buzz-hand" viewBox="0 0 96 96" aria-hidden="true"><path d="M31 45V21a7 7 0 0 1 14 0v20-27a7 7 0 0 1 14 0v28-22a7 7 0 0 1 14 0v27-13a7 7 0 0 1 14 0v25c0 18-12 31-29 31H45c-9 0-16-4-21-12L10 57a8 8 0 0 1 13-9l8 9Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/></svg><span class="buzz-label">'+(hand?"Kamu antrean #"+(s.queue.indexOf(hand)+1):"Acungkan Jari")+"</span>";
      panel.append(buzz,node("p",status,"participant-status"));root.append(panel);
    }
    const exit=node("button",s.host?"Tutup room":"Keluar room","btn ghost");exit.type="button";exit.onclick=()=>api.leave();const footer=node("div",undefined,"round-exit-area");footer.append(exit);root.append(footer,error);
  }
  function stop(){signature="";current=null;lastPhaseKey="";lastWrongCount=0;playerTurnKey="";activeKey="";busy=false;decisionLockUntil=0;stopSound();}
  window.FrogsRoundUI={render,stop};
})();
