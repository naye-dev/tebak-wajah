(() => {
  "use strict";
  let signature="", timer=null, current=null, offset=0, advancing=false, nextAttempt=0, busy=false;
  let queueKey="";
  let activeKey="",activeUntil=0,decisionLockUntil=0;
  let resultText="",resultKind="",resultUntil=0,lastWrong=0,lastResultKey="",nextTurn=false;
  function updateProjectorStatus(s){
    const banner=document.getElementById("projectorStatus");
    if(!banner||!s.host)return;
    const now=Date.now();
    let text="",kind="waiting";
    if(now<resultUntil){text=resultText;kind=resultKind;}
    else if(["PREPARE","ROUND_END"].includes(s.phase)&&s.deadline){
      const seconds=Math.ceil(Math.max(0,s.deadline-(now+offset))/1000);
      text=(s.phase==="PREPARE"?"Siap menebak · ":(s.answer?s.answer+" · ":"")+"Ronde berikutnya · ")+seconds+" detik";kind="countdown";
    }else if(s.phase==="IMPERSONATE"&&s.queue[s.active]){
      const name=s.queue[s.active].name;
      text=now<activeUntil?(nextTurn?"Giliran berikutnya · "+name:name+" mengacungkan jari"):"Giliran "+name;kind="turn";
    }else if(s.phase==="BUZZ_OPEN")text="Menunggu peserta mengacungkan jari";
    if(banner.textContent!==text)banner.textContent=text;
    banner.className="projector-status status-"+kind;
    banner.hidden=!text;
  }
  function fullscreenElement(){return document.fullscreenElement||document.webkitFullscreenElement||null;}
  function syncFullscreen(){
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
      if(!active)nextTurn=false;
    }
    const key=JSON.stringify([s.phase,s.round,s.total,s.stage,s.queue,s.active,s.winner,
      s.answer,s.division,s.board,s.you,s.deadline,s.tie,s.tieWinner,s.imageKey,Boolean(api.image)]);
    if(key===signature&&root.childElementCount){tick();return;}
    signature=key;
    root.replaceChildren();
    root.classList.toggle("round-host",Boolean(s.host));
    const meta=node("div",undefined,"projector-meta");
    meta.append(node("span",s.tie?"Ronde penentu":"Ronde "+(s.round+1)+" / "+s.total,"round-chip"));
    const labels={PREPARE:"Siap menebak",BUZZ_OPEN:"Acungkan jari",IMPERSONATE:"Peragaan dan tebakan",
      ROUND_END:"Jawaban terungkap",FINISHED:"Permainan selesai"};
    meta.append(node("span",labels[s.phase]||s.phase,"round-chip"));
    if(s.host){
      const full=node("button",fullscreenElement()?"Keluar layar penuh":"Layar penuh","btn projector-fullscreen");
      full.id="projectorFullscreen";full.type="button";
      full.setAttribute("aria-pressed",String(Boolean(fullscreenElement())));
      full.onclick=async()=>{
        const target=document.getElementById("challengeContent");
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
    root.append(meta);
    function button(label,action,cls,confirmText){
      const b=node("button",label,"btn "+cls);b.type="button";
      b.onclick=async()=>{
        const decision=action==="correct"||action==="wrong";
        if(busy||decision&&Date.now()<decisionLockUntil||confirmText&&!confirm(confirmText))return;
        if(decision)decisionLockUntil=Date.now()+700;
        busy=true;b.disabled=true;error.textContent="";
        try{await api.act(action);}finally{busy=false;b.disabled=false;}
      };
      if(cls.startsWith("decision-"))b.dataset.decision="true";
      return b;
    }
    const error=node("p","","error-message");error.id="roundError";error.setAttribute("role","alert");
    if(s.phase==="FINISHED"){
      root.append(node("h2","Hasil akhir"));
      root.append(node("p",s.tieWinner?"Juara ronde penentu: "+s.tieWinner:"Peringkat akhir permainan."));
      const list=node("ol",undefined,"round-list");
      for(const p of s.board)list.append(node("li",p.name+" · "+p.score+" poin","round-list-row"));
      root.append(list);
    }else if(s.host){
      const layout=node("div",undefined,"projector-layout");
      const stage=node("section",undefined,"projector-stage");
      stage.append(node("h2",s.phase==="ROUND_END"?(s.answer||"Foto lengkap"):"Tebak Wajah"));
      const banner=node("div",undefined,"projector-status");
      banner.id="projectorStatus";banner.setAttribute("role","status");banner.setAttribute("aria-live","polite");
      stage.append(banner);
      const photo=node("div",undefined,"projector-photo-wrap");
      if(api.image){
        const img=node("img");img.src=api.image;img.alt=s.stage==="full"?"Foto lengkap":"Foto petunjuk";
        img.className="projector-photo";photo.append(img);
      }else photo.append(node("p","Memuat foto…"));
      stage.append(photo);
      if(api.meme?.data){
        const meme=node("img",undefined,"projector-meme");meme.src=api.meme.data;meme.alt="Meme ronde";
        stage.append(meme);
      }
      const controls=node("div",undefined,"projector-controls");
      if(s.phase==="BUZZ_OPEN"){
        controls.append(node("p",s.queue.some(p=>p.status==="pending")
          ?"Menyiapkan giliran peserta…":"Menunggu peserta mengacungkan jari."));
      }else if(s.phase==="IMPERSONATE"){
        controls.append(node("p","Minta peserta memperagakan gaya, lalu menebak namanya.","projector-instruction"));
        controls.append(button("Benar","correct","decision-correct"),button("Salah","wrong","decision-wrong"));
      }
      stage.append(controls);layout.append(stage);
      const side=node("aside",undefined,"projector-queue");
      side.setAttribute("aria-label","Antrean acungan");
      side.append(node("h3","Acungan jari"));
      const list=node("ol",undefined,"round-list");
      const status={pending:"Menunggu",active:"Sedang tampil",wrong:"Salah",won:"Benar"};
      for(const p of s.queue){
        const row=node("li",undefined,"round-list-row"+(p.status==="active"?" round-active":""));
        row.append(node("strong",p.name),node("small",status[p.status]||p.status));list.append(row);
      }
      if(!s.queue.length)side.append(node("p","Belum ada acungan.","round-empty"));
      side.append(list);layout.append(side);root.append(layout);
      if(["PREPARE","BUZZ_OPEN","IMPERSONATE"].includes(s.phase)){
        const extra=node("details",undefined,"projector-extra");
        extra.append(node("summary","Kontrol tambahan"),
          button("Lewati ronde","abandon","help-action","Lewati ronde ini dan tampilkan foto lengkap?"));
        root.append(extra);
      }
    }else{
      const panel=node("section",undefined,"projector-player");
      panel.append(node("h2",labels[s.phase]||"Tebak Wajah"));
      const own=s.you||{}, hand=s.queue.find(p=>p.isYou);
      let status=s.phase==="PREPARE"?"Siapkan diri. Lihat foto di proyektor.":"Lihat foto di proyektor.";
      if(hand)status=({pending:"Acungan tercatat. Tunggu giliran.",active:"Giliranmu. Peragakan gaya, lalu sebutkan namanya.",wrong:"Tebakan belum tepat.",won:"Tebakan benar! +100 poin."})[hand.status]||status;
      if(!own.eligible)status="Ronde penentu khusus peserta yang seri.";
      if(s.phase==="ROUND_END")status=s.winner?s.winner+" menjawab benar.":"Ronde dilewati.";
      panel.append(node("p",status));
      const buzz=button("Acungkan Jari","buzz","primary full");
      buzz.disabled=!own.eligible||Boolean(hand)||!["BUZZ_OPEN","IMPERSONATE"].includes(s.phase);
      panel.append(buzz,node("p","Skor: "+(own.score||0)+" poin"));root.append(panel);
    }
    const exit=node("button",s.host?"Tutup room":"Keluar room","btn ghost");exit.type="button";
    exit.onclick=()=>{if(confirm(s.host?"Menutup room mengakhiri permainan untuk semua peserta. Lanjutkan?":"Keluar dari room?"))api.leave();};
    const footer=node("div",undefined,"round-exit-area");footer.append(exit);root.append(footer,error);
    tick();if(!timer)timer=setInterval(tick,200);
  }
  function tick(){
    if(!current)return;
    if(!busy)document.querySelectorAll?.("[data-decision]").forEach(b=>{b.disabled=Date.now()<decisionLockUntil;});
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
    clearInterval(timer);timer=null;signature="";current=null;advancing=false;nextAttempt=0;
    queueKey="";
    activeKey="";activeUntil=0;decisionLockUntil=0;
    resultText="";resultKind="";resultUntil=0;lastWrong=0;lastResultKey="";nextTurn=false;
  }
  window.FrogsRoundUI={render,stop};
})();
