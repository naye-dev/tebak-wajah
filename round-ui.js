(() => {
  "use strict";
  let signature="", timer=null, current=null, offset=0, advancing=false, nextAttempt=0, busy=false;
  let queueKey="";
  let activeKey="",activeUntil=0,decisionLockUntil=0;
  let resultText="",resultKind="",resultUntil=0,lastWrong=0,lastResultKey="",nextTurn=false,playerTurnKey="";
  let nameObserver=null, nameElement=null;
  function fitPanelName(){
    const el=nameElement;
    if(!el||!window.getComputedStyle||!el.clientWidth)return;
    el.style.fontSize="";
    const style=window.getComputedStyle(el);
    const context=document.createElement("canvas").getContext?.("2d");
    if(!context)return;
    let size=parseFloat(style.fontSize);
    const words=el.textContent.trim().split(/\s+/);
    const widest=px=>{
      context.font=style.fontWeight+" "+px+"px "+style.fontFamily;
      return Math.max(...words.map(word=>context.measureText(word).width));
    };
    while(size>32&&widest(size)>el.clientWidth)size=Math.max(32,size-1);
    el.style.fontSize=size+"px";
  }
  function observePanelName(root){
    nameObserver?.disconnect();nameObserver=null;
    nameElement=root.querySelector?.(".board-player-name")||null;
    if(!nameElement)return;
    fitPanelName();
    if(typeof ResizeObserver!=="undefined"){
      nameObserver=new ResizeObserver(fitPanelName);
      nameObserver.observe(nameElement.parentElement.parentElement);
    }
  }
  window.addEventListener?.("resize",fitPanelName);
  document.fonts?.ready.then(fitPanelName);
  function updateProjectorStatus(s){
    const banner=document.getElementById("projectorStatus");
    if(!banner||!s.host)return;
    if(s.phase==="ROUND_END"&&s.winner){banner.hidden=true;return;}
    const now=Date.now();
    let text="",kind="waiting";
    if(now<resultUntil){text=resultText;kind=resultKind;}
    else if(["PREPARE","ROUND_END"].includes(s.phase)&&s.deadline){
      const seconds=Math.ceil(Math.max(0,s.deadline-(now+offset))/1000);
      text=(s.phase==="PREPARE"?"Siap menebak · ":(s.answer?s.answer+" · ":"")+"Ronde berikutnya · ")+seconds+" detik";kind="countdown";
    }
    if(banner.textContent!==text)banner.textContent=text;
    banner.className="board-status status-"+kind;
    banner.hidden=!text;
    const prepare=document.getElementById("boardPrepare");
    if(prepare&&s.phase==="PREPARE"){
      const seconds=Math.ceil(Math.max(0,s.deadline-(Date.now()+offset))/1000);
      prepare.textContent="Siap-siap! "+seconds;
    }
  }
  function fullscreenElement(){return document.fullscreenElement||document.webkitFullscreenElement||null;}
  function syncFullscreen(){
    fitPanelName();
    const control=document.getElementById("projectorFullscreen");
    if(!control)return;
    const enabled=Boolean(fullscreenElement());
    control.textContent=enabled?"Keluar layar penuh":"Layar penuh";
    control.setAttribute("aria-pressed",String(enabled));
  }
  document.addEventListener?.("fullscreenchange",syncFullscreen);
  document.addEventListener?.("webkitfullscreenchange",syncFullscreen);
  function node(tag,text,cls){
    const el=document.createElement(tag);
    if(text!==undefined)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  }
  function render(s,api){
    const root=document.getElementById("challengeContent");
    if(!root)return;
    current={s,api};offset=s.serverMs-Date.now();
    const roundKey=String(s.round)+":"+Boolean(s.tie);
    if(roundKey!==queueKey){queueKey=roundKey;lastWrong=0;resultUntil=0;nextTurn=false;}
    const wrongCount=s.queue.filter(p=>p.status==="wrong").length;
    const resultKey=roundKey+":"+s.phase+":"+(s.winner||"");
    if(s.host&&wrongCount>lastWrong){
      resultText="Jawaban salah";resultKind="wrong";resultUntil=Date.now()+1500;
      nextTurn=true;
    }
    if(s.host&&s.phase==="ROUND_END"&&s.winner&&lastResultKey!==resultKey){
      resultText="Jawaban benar · +100 poin";resultKind="correct";resultUntil=Date.now()+1500;
    }
    lastWrong=wrongCount;lastResultKey=resultKey;
    const active=s.host&&s.phase==="IMPERSONATE"?s.queue[s.active]:null;
    const nextActive=active?roundKey+":"+s.active+":"+active.name:"";
    if(nextActive!==activeKey){
      activeKey=nextActive;activeUntil=active?Date.now()+(nextTurn?4700:3200):0;
      if(active)api.sound?.("ding");
      if(!active)nextTurn=false;
    }
    if(!s.host){
      const mine=s.phase==="IMPERSONATE"&&s.queue[s.active]?.isYou?roundKey+":"+s.active:"";
      if(mine&&mine!==playerTurnKey){
        api.sound?.("ding");
        try{navigator.vibrate?.([120,60,120]);}catch(_){}
      }
      playerTurnKey=mine;
    }
    const key=JSON.stringify([s.phase,s.round,s.total,s.stage,s.queue,s.active,s.winner,
      s.answer,s.division,s.board,s.you,s.deadline,s.tie,s.tieWinner,s.imageKey,Boolean(api.image)]);
    if(key===signature&&root.childElementCount){tick();return;}
    signature=key;
    root.replaceChildren();
    root.classList.toggle("round-host",Boolean(s.host));
    root.dataset.phase=s.phase;
    let content=root;
    if(s.host){
      const stageViewport=node("div",undefined,"stage-viewport");
      const stageElement=node("div",undefined,"stage");
      stageViewport.append(stageElement);root.append(stageViewport);content=stageElement;
    }
    const meta=node("div",undefined,"projector-meta");
    if(s.host)meta.append(node("h1","Tebak Wajah","projector-board-title"));
    meta.append(node("span",s.tie?"Ronde penentu":"Ronde "+(s.round+1)+" dari "+s.total,"round-chip"));
    const labels={PREPARE:"Siap menebak",BUZZ_OPEN:"Acungkan jari",IMPERSONATE:"Peragaan dan tebakan",
      ROUND_END:"Jawaban terungkap",FINISHED:"Permainan selesai"};
    if(!s.host)meta.append(node("span",labels[s.phase]||s.phase,"round-chip"));
    if(s.host){
      const full=node("button",fullscreenElement()?"Keluar layar penuh":"Layar penuh","btn projector-fullscreen");
      full.id="projectorFullscreen";full.type="button";
      full.setAttribute("aria-pressed",String(Boolean(fullscreenElement())));
      full.onclick=async()=>{
        const target=document.documentElement;
        try{
          if(fullscreenElement())await (document.exitFullscreen||document.webkitExitFullscreen).call(document);
          else {
            const request=target.requestFullscreen||target.webkitRequestFullscreen;
            if(!request)throw new Error("Layar penuh tidak tersedia di browser ini.");
            await request.call(target);
          }
          syncFullscreen();
        }catch(e){
          const message=document.getElementById("roundError");
          if(message)message.textContent="Layar penuh tidak dapat dibuka di browser ini.";
        }
      };
      meta.append(full);
    }
    content.append(meta);
    function button(label,action,cls,confirmText){
      const b=node("button",label,"btn "+cls);b.type="button";
      b.onclick=async()=>{
        const decision=action==="correct"||action==="wrong";
        if(busy||decision&&Date.now()<decisionLockUntil||confirmText&&!(await (window.frogsConfirm?.(confirmText,"Lewati foto","Lewati")??Promise.resolve(confirm(confirmText)))))return;
        if(decision)decisionLockUntil=Date.now()+700;
        if(action==="buzz"){
          try{navigator.vibrate?.(45);}catch(_){}
          b.classList.add("is-pressed");
          setTimeout(()=>b.classList.remove("is-pressed"),180);
        }
        busy=true;b.disabled=true;error.textContent="";
        try{await api.act(action,decision||action==="abandon"?{round:s.round,active:s.active}:{});}finally{busy=false;b.disabled=false;}
      };
      if(cls.startsWith("decision-"))b.dataset.decision="true";
      return b;
    }
    const error=node("p","","error-message");error.id="roundError";error.setAttribute("role","alert");
    if(s.phase==="FINISHED"){
      content.append(node("h2","Hasil akhir"));
      content.append(node("p",s.tieWinner?"Juara ronde penentu: "+s.tieWinner:"Peringkat akhir permainan."));
      const podium=node("section",undefined,"final-podium");
      podium.setAttribute("aria-label","Podium pemenang");
      const places=[
        {rank:2,cls:"podium-second",label:"Juara 2"},
        {rank:1,cls:"podium-first",label:"Juara 1"},
        {rank:3,cls:"podium-third",label:"Juara 3"}
      ];
      for(const place of places){
        const player=s.board[place.rank-1];
        if(!player)continue;
        const column=node("article",undefined,"podium-place "+place.cls);
        column.append(node("strong",player.name,"podium-name"));
        column.append(node("span",player.score+" poin","podium-score"));
        column.append(node("div",String(place.rank),"podium-block"));
        column.setAttribute("aria-label",place.label+": "+player.name+", "+player.score+" poin");
        podium.append(column);
      }
      if(podium.children.length)content.append(podium);
      const list=node("ol",undefined,"round-list");
      for(const p of s.board)list.append(node("li",p.name+" · "+p.score+" poin","round-list-row"));
      content.append(list);
    }else if(s.host){
      const board=node("div",undefined,"projector-board");
      const photo=node("div",undefined,"projector-board-photo");
      if(s.phase==="PREPARE"){
        const prepare=node("p","Siap-siap!","board-prepare");prepare.id="boardPrepare";photo.append(prepare);
      }else if(api.image){
        photo.style?.setProperty("--photo-url","url("+JSON.stringify(api.image)+")");
        const img=node("img");img.src=api.image;img.alt=s.stage==="full"?"Foto lengkap":"Foto petunjuk";
        photo.append(img);
      }else photo.append(node("p","Memuat foto…"));
      board.append(photo);
      const side=node("aside",undefined,"projector-board-side");
      side.setAttribute("aria-label","Giliran dan antrean peserta");
      const banner=node("div",undefined,"board-status");
      banner.id="projectorStatus";banner.setAttribute("role","status");banner.setAttribute("aria-live","polite");
      side.append(banner);
      const turn=node("div",undefined,"board-turn");
      side.append(turn);
      const active=s.phase==="IMPERSONATE"?s.queue[s.active]:null;
      if(active){
        turn.append(node("p",s.queue.findIndex(p=>p.status==="wrong")<0?"Tercepat mengacung":"Giliran sekarang","board-eyebrow"));
        turn.append(node("strong",active.name,"board-player-name"));
        turn.append(node("p","Peragakan, lalu sebut namanya!","board-instruction"));
      }else if(s.phase==="ROUND_END"){
        turn.append(node("p",s.winner?"Jawaban benar":"Jawaban","board-eyebrow"));
        turn.append(node("strong",s.answer||"Foto dilewati","board-player-name"));
        if(s.winner)turn.append(node("p",s.winner+" +100 poin","board-instruction"));
      }else{
        turn.append(node("p",s.phase==="PREPARE"?"Persiapan ronde":"Menunggu acungan","board-eyebrow"));
      }
      const pending=s.queue.filter(p=>p.status==="pending");
      if(pending.length){
        const queue=node("div",undefined,"board-queue");
        queue.append(node("h3","Antrean berikutnya","board-queue-title"));
        const list=node("ol",undefined,"board-queue-list");
        pending.forEach((p,i)=>list.append(node("li",(i+2)+". "+p.name)));
        queue.append(list);side.append(queue);
      }
      board.append(side);
      const controls=node("div",undefined,"board-actions");
      const correct=button("✓ Benar","correct","decision-correct");
      const wrong=button("✕ Salah","wrong","decision-wrong");
      correct.disabled=wrong.disabled=!active;
      const skip=button("Lewati foto","abandon","board-skip");
      skip.disabled=!["PREPARE","BUZZ_OPEN","IMPERSONATE"].includes(s.phase);
      controls.append(correct,wrong,skip);
      content.append(board,controls);
    }else{
      const panel=node("section",undefined,"projector-player");
      panel.append(node("h2",labels[s.phase]||"Tebak Wajah"));
      const own=s.you||{}, hand=s.queue.find(p=>p.isYou);
      let status=s.phase==="PREPARE"?"Bersiap untuk ronde berikutnya.":"Tekan saat kamu siap menjawab.";
      if(hand)status=hand.status==="pending"
        ?"Kamu antrean #"+(s.queue.indexOf(hand)+1)+". "+(s.queue[s.active]?.name||"Peserta lain")+" sedang menjawab."
        :({active:"Giliranmu! Peragakan, lalu sebut namanya.",wrong:"Tebakan belum tepat.",won:"Tebakan benar! +100 poin."})[hand.status]||status;
      else if(s.phase==="IMPERSONATE"&&s.queue[s.active])status=s.queue[s.active].name+" sedang menjawab.";
      if(!own.eligible)status="Ronde penentu khusus peserta yang seri.";
      if(s.phase==="ROUND_END")status=s.winner?s.winner+" menjawab benar.":"Ronde dilewati.";
      panel.append(node("p",status));
      const buzz=button("Acungkan Jari","buzz","participant-buzz");
      buzz.disabled=!own.eligible||Boolean(hand)||!["BUZZ_OPEN","IMPERSONATE"].includes(s.phase);
      if(hand)buzz.classList.add("is-queued");
      buzz.setAttribute("aria-label",hand?"Kamu antrean nomor "+(s.queue.indexOf(hand)+1):"Acungkan jari");
      buzz.innerHTML='<svg class="buzz-hand" viewBox="0 0 96 96" aria-hidden="true"><path d="M31 45V21a7 7 0 0 1 14 0v20-27a7 7 0 0 1 14 0v28-22a7 7 0 0 1 14 0v27-13a7 7 0 0 1 14 0v25c0 18-12 31-29 31H45c-9 0-16-4-21-12L10 57a8 8 0 0 1 13-9l8 9Z" fill="currentColor" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/></svg><span class="buzz-label">'+(hand?"Kamu antrean #"+(s.queue.indexOf(hand)+1):"Acungkan Jari")+'</span>';
      const statusNode=node("p",status,"participant-status");
      panel.append(buzz,statusNode,node("p","Skor: "+(own.score||0)+" poin"));root.append(panel);
    }
    const exit=node("button",s.host?"Tutup room":"Keluar room","btn ghost");exit.type="button";
    exit.onclick=async()=>{const host=s.host;const ok=window.frogsConfirm
      ?await window.frogsConfirm(host?"Keluar sebagai Host akan menutup room untuk semua peserta. Lanjutkan?":"Kamu akan keluar dari room. Lanjutkan?",host?"Tutup room?":"Keluar room?",host?"Tutup room":"Keluar")
      :confirm(host?"Keluar sebagai Host akan menutup room untuk semua peserta. Lanjutkan?":"Kamu akan keluar dari room. Lanjutkan?");
      if(ok)api.leave();};
    const footer=node("div",undefined,"round-exit-area");footer.append(exit);root.append(footer,error);
    observePanelName(root);
    tick();if(!timer)timer=setInterval(tick,200);
  }
  function tick(){
    if(!current)return;
    if(!busy)document.querySelectorAll?.("[data-decision]").forEach(b=>{b.disabled=current.s.phase!=="IMPERSONATE"||Date.now()<decisionLockUntil;});
    const {s,api}=current;
    updateProjectorStatus(s);
    // Room versi 2 memerlukan aksi call. Jalankan otomatis tanpa klik Host.
    if(s.host&&s.version===2&&s.phase==="BUZZ_OPEN"&&s.queue.some(p=>p.status==="pending")
      &&!advancing&&Date.now()>=nextAttempt){
      advancing=true;nextAttempt=Date.now()+2000;
      Promise.resolve(api.act("call")).catch(()=>{}).finally(()=>{advancing=false;});
    }
    if(!s.deadline)return;
    const left=Math.max(0,s.deadline-(Date.now()+offset));
    if(s.host&&left===0&&["PREPARE","ROUND_END"].includes(s.phase)&&!advancing&&Date.now()>=nextAttempt){
      advancing=true;nextAttempt=Date.now()+2000;
      Promise.resolve(api.act("advance")).catch(()=>{}).finally(()=>{advancing=false;});
    }
  }
  function stop(){
    nameObserver?.disconnect();nameObserver=null;nameElement=null;
    clearInterval(timer);timer=null;signature="";current=null;advancing=false;nextAttempt=0;
    queueKey="";
    activeKey="";activeUntil=0;decisionLockUntil=0;
    resultText="";resultKind="";resultUntil=0;lastWrong=0;lastResultKey="";nextTurn=false;playerTurnKey="";
  }
  window.FrogsRoundUI={render,stop};
})();
