(() => {
  "use strict";
  let signature = "", timer = null, deadline = null, offset = 0, remaining = 0;
  let busy = false, lastPhase = "", lastMeme = "";
  let seenReaction = 0;
  let projectorOnly = false;
  const missions = [
    "Peragakan gaya khas rekan ini, lalu tebak namanya.",
    "Tirukan jargon kerja yang sering diucapkan dengan ramah.",
    "Peragakan cara membuka rapat dengan gaya target.",
    "Tirukan ekspresi saat menerima kabar proyek berhasil.",
    "Peragakan gaya menjelaskan ide kepada tim.",
    "Tirukan versi paling heboh dari sapaan target."
  ];
  function performanceInstruction(s){
    if(!s.prompt && typeof s.question==="string" && s.question.startsWith("Peragakan gaya "))
      return s.question;
    return missions[s.prompt]||missions[0];
  }
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function render(s, api) {
    const root = document.getElementById("challengeContent");
    if (!root) return;
    for(const reaction of s.reactions||[]){
      if(reaction.id<=seenReaction)continue;
      seenReaction=reaction.id;
      if(document.querySelectorAll(".round-float").length>=12)continue;
      const el=node("span",reaction.emoji,"round-float");
      el.style.left=(8+Math.random()*84)+"%";
      el.setAttribute("aria-hidden","true");
      document.body.append(el);
      setTimeout(()=>el.remove(),1600);
    }
    offset = s.serverMs - Date.now();
    deadline = s.deadline;
    remaining = s.remaining;
    const key = JSON.stringify([s.phase,s.round,s.stage,s.focus,s.tiles,s.queue,s.active,
      s.prompt,s.question,s.winner,s.board,s.you,s.canUndo,s.tie,s.tieWinner,s.config,s.imageKey,Boolean(api.image)]);
    if (key === signature && root.childElementCount) { tick(); return; }
    signature = key;
    const focused = document.activeElement;
    const focusKey = focused && root.contains?.(focused) ? focused.dataset?.focusKey : null;
    const secretOpen = root.querySelector?.(".round-secret")?.open;
    const rankingScroll = root.querySelector?.(".round-ranking-list")?.scrollTop || 0;
    root.replaceChildren();
    root.classList.toggle("projector-only",projectorOnly && s.host);
    const phaseNames = {
      CLUE_READY:"Siapkan petunjuk",BUZZ_OPEN:"Buzzer terbuka",GUESSING:"Menebak",
      IMPERSONATE:"Peragakan gaya",SCORING:"Penilaian",ROUND_END:"Ronde selesai",FINISHED:"Hasil akhir"
    };
    const guidance = {
      CLUE_READY:s.host?"Periksa potongan foto, lalu buka buzzer.":"Siapkan diri. Host akan membuka petunjuk.",
      BUZZ_OPEN:s.host?"Bagikan layar petunjuk dan tunggu peserta mengacungkan jari.":"Lihat petunjuk. Acungkan jari jika sudah tahu.",
      GUESSING:s.host?"Setelah peserta memperagakan, dengarkan tebakannya dan tentukan hasilnya.":"Peserta yang mendapat giliran menyebutkan nama target.",
      IMPERSONATE:s.host?"Minta peserta yang mendapat giliran memperagakan gaya target terlebih dahulu.":"Peserta yang mendapat giliran memperagakan gaya target sebelum menebak.",
      SCORING:"Berikan nilai untuk penampilan peserta.",
      ROUND_END:"Lihat hasil ronde sebelum melanjutkan.",
      FINISHED:"Terima kasih sudah bermain bersama."
    };
    const top = node("div", undefined, "round-top");
    top.append(node("span", s.tie ? "Tie-breaker" : "Ronde " + (s.round + 1) + " / " + s.total, "round-chip"),
      node("span", phaseNames[s.phase] || s.phase, "round-chip"));
    root.append(top);
    const guide=node("p",guidance[s.phase]||"","round-guide");
    root.append(guide);
    if(s.host){
      const view=node("button",projectorOnly?"Tampilkan kontrol Host":"Mode proyektor","btn secondary");
      view.type="button";
      view.dataset.focusKey="projector";
      view.setAttribute("aria-pressed",String(projectorOnly));
      view.onclick=()=>{
        projectorOnly=!projectorOnly;
        root.classList.toggle("projector-only",projectorOnly);
        view.setAttribute("aria-pressed",String(projectorOnly));
        view.textContent=projectorOnly?"Tampilkan kontrol Host":"Mode proyektor";
      };
      top.append(view);
    }
    const error = node("p", "", "error-message");
    error.id = "roundError";
    error.setAttribute("role","alert");
    function action(label, command, args = {}, cls = "secondary") {
      const b = node("button", label, "btn " + cls);
      b.type = "button";
      b.dataset.focusKey=command + ":" + JSON.stringify(args);
      b.onclick = async () => {
        if (busy) return;
        busy = true; b.disabled = true; error.textContent = "";
        try { await api.act(command, args); }
        finally { busy = false; b.disabled = false; }
      };
      return b;
    }
    const layout = node("div", undefined, "round-layout");
    const main = node("div", undefined, "round-main");
    const side = node("div", undefined, "round-side");
    layout.append(main,side); root.append(layout);
    if (s.phase === "FINISHED") {
      main.append(node("h2","Permainan selesai"));
      const winner = s.tieWinner || s.board[0]?.name;
      main.append(node("h3", "Juara umum: " + (winner || "Belum ada")));
      const awards = [
        ["Jari tercepat","fastest"],["King / Queen of Impersonation","impersonation"]
      ];
      awards.forEach(([title,field]) => {
        const max = Math.max(0,...s.board.map(p => p[field] || 0));
        if (max) main.append(node("p",title + ": " + s.board.filter(p=>p[field]===max).map(p=>p.name).join(", ")));
      });
    } else if (s.host) {
      if (["CLUE_READY","BUZZ_OPEN","IMPERSONATE","GUESSING"].includes(s.phase)) {
        main.append(node("p","PANEL PETUNJUK","round-section-label"),node("h2","Tebak Wajah"));
        const frame = node("div",undefined,"round-image");
        if (api.image) {
          const img = node("img"); img.src = api.image; img.alt = "Petunjuk foto";
          if (s.stage === "mid") {
            img.style.transform = "scale(2.5)";
            img.style.transformOrigin = ((s.focus%3)*50) + "% " + (Math.floor(s.focus/3)*50) + "%";
          }
          frame.append(img);
          if (s.stage === "grid") {
            const tiles=node("div",undefined,"round-tiles");
            for(let i=0;i<9;i++){
              const tile=node("span");
              if(s.tiles.includes(i)) tile.className="open";
              tiles.append(tile);
            }
            frame.append(tiles);
          }
        } else frame.append(node("p","Foto tidak tersedia."));
        main.append(frame);
        main.append(node("p","Kontrol petunjuk","round-section-label"));
        const controls=node("div",undefined,"round-actions round-clue-controls");
        for(const [label,stage] of [["Potongan awal","tight"],["Lebih luas","mid"],["Tirai 3×3","grid"]]){
          const button=action(label,"clue",{stage,focus:s.focus});
          button.setAttribute("aria-pressed",String(s.stage===stage));
          controls.append(button);
        }
        const focus=node("select");
        focus.dataset.focusKey="clue-focus";
        focus.setAttribute("aria-label","Fokus potongan");
        for(let i=0;i<9;i++){const opt=node("option","Fokus "+(i+1));opt.value=i;opt.selected=i===s.focus;focus.append(opt);}
        focus.onchange=()=>api.act("clue",{stage:s.stage,focus:Number(focus.value)});
        controls.append(focus);
        if(s.stage==="grid") for(let i=0;i<9;i++) if(!s.tiles.includes(i))
          controls.append(action("Buka kotak "+(i+1),"clue",{stage:"grid",tile:i,focus:s.focus}));
        main.append(controls);
        if(s.phase==="CLUE_READY") main.append(action("Buka Buzzer","open",{},"primary"));
        if(s.phase==="IMPERSONATE"){
          main.append(node("h3","Peragakan: "+(s.queue[s.active]?.name||"")),
            node("p",performanceInstruction(s)),node("p","Peragakan dengan sopan."));
          const clock=node("strong","","round-clock");clock.id="roundClock";main.append(clock);
          const controls=node("div",undefined,"round-actions");
          for(const [label,command] of [["Mulai timer","start"],["Jeda","pause"],["Ulang timer","reset"]])
            controls.append(action(label,"timer",{command}));
          controls.append(action("Ganti arahan","reroll"),action("Selesai memperagakan · lanjut menebak","guess",{},"primary"));
          main.append(controls);
        }
        if(s.phase==="GUESSING"){
          main.append(node("h3","Giliran: " + (s.queue[s.active]?.name || "")));
          const judge=node("div",undefined,"round-actions");
          judge.append(action("Benar","correct",{},"primary"),action("Salah","wrong"),action("Lewati","skip"));
          main.append(judge);
        }
        if(s.phase!=="CLUE_READY") main.append(action("Reset antrean","reset"));
        main.append(action("Akhiri tanpa pemenang","abandon"));
      } else {
        main.append(node("h2",s.answer || "Hasil ronde"),node("p",s.division||""),
          node("p",s.winner ? "Pemenang tebakan: "+s.winner : "Ronde tanpa pemenang"));
        if(api.image){const img=node("img");img.src=api.image;img.alt="Foto target";img.className="round-full-image";main.append(img);}
        if(s.phase==="SCORING"){
          main.append(node("h3","Nilai penampilan tadi"));
          const controls=node("div",undefined,"round-actions");
          const boss=s.config.mode==="boss";
          for(const p of boss?[50,100,150,200]:[20,40,60,80,100])
            controls.append(action(boss?({50:"Lumayan",100:"Mirip",150:"Pecah",200:"Legend"}[p]+" · "+p):p/20+" bintang · "+p,
              "award",{points:p},"primary"));
          main.append(controls);
        }
        if(s.phase==="ROUND_END") main.append(action("Ronde Berikut","next",{},"primary"));
      }
      const secret=node("details",undefined,"round-secret"); secret.open=Boolean(secretOpen);
      secret.append(node("summary","Jawaban khusus Host"),node("p",s.answer||""));main.append(secret);
    } else {
      main.append(node("p","LAYAR PESERTA","round-section-label"),node("h2",phaseNames[s.phase] || "Tebak Wajah"));
      const own=s.you||{}, hand=s.queue.findLast(h=>h.isYou);
      const canRebuzz=Boolean(s.config.rebuzz && s.phase==="BUZZ_OPEN" && hand?.status==="wrong");
      let status="Tunggu aba-aba Host.";
      if(own.cooldown)status="Istirahat 1 ronde, beri kesempatan teman lain!";
      else if(!own.eligible)status="Khusus peserta yang seri.";
      else if(own.blocked)status="Terkunci setelah jawaban salah.";
      else if(canRebuzz)status="Antrean habis. Kamu boleh mencoba lagi.";
      else if(hand)status=({active:s.phase==="IMPERSONATE"?"Giliranmu! Peragakan gaya target dahulu.":"Giliranmu! Sebutkan nama target.",pending:"Menunggu giliran.",wrong:"Jawaban salah.",skipped:"Giliran dilewati.",won:"Kamu memenangkan tebakan.",}[hand.status]||"Antrean tercatat.");
      else if(["BUZZ_OPEN","GUESSING"].includes(s.phase))status="Buzzer terbuka.";
      main.append(node("p",status,"round-notice"));
      const buzz=action("Acungkan Jari!","buzz",{},"primary full");
      buzz.className+=" round-buzzer";
      buzz.disabled=Boolean(own.cooldown||!own.eligible||own.blocked||(hand&&!canRebuzz)||!["BUZZ_OPEN","IMPERSONATE","GUESSING"].includes(s.phase));
      main.append(buzz);
      if(hand)main.append(node("p","Posisi antrean #"+(s.queue.indexOf(hand)+1)));
      if(["SCORING","ROUND_END"].includes(s.phase)){
        main.append(node("h3","Jawaban: "+(s.answer||"")),node("p","Pemenang: "+(s.winner||"Tidak ada")));
        if(api.image && s.stage==="full"){const img=node("img");img.src=api.image;img.alt="Foto target";img.className="round-full-image";main.append(img);}
      }
      if(s.phase==="IMPERSONATE")main.append(node("p",performanceInstruction(s)));
      main.append(node("p","Skor: "+(own.score||0)));
    }
    function appendRanking() {
      const heading=node("div",undefined,"round-ranking-heading");
      heading.append(node("h3",s.host?"Ranking Live Admin":"Ranking Live"),
        node("span","LIVE","round-live-badge"));
      side.append(heading);
      if(!s.board.length)side.append(node("p","Belum ada peserta di room.","round-empty"));
      const board=node("ol",undefined,"round-list round-ranking-list");
      let rank=0, previousScore=null;
      s.board.forEach((p,i)=>{
        if(i===0 || p.score!==previousScore)rank=i+1;
        previousScore=p.score;
        const row=node("li",undefined,"round-list-row round-ranking-row"+(rank===1?" is-leading":""));
        row.append(node("span",String(rank),"round-rank"),
          node("strong",p.name),node("span",p.score+" poin","round-points"));
        board.append(row);
      });
      side.append(board);
    }
    if(s.host)appendRanking();
    side.append(node("p","LIVE ROOM","round-section-label"),node("h3","Antrean"));
    if(!s.queue.length)side.append(node("p","Belum ada peserta yang mengacungkan jari.","round-empty"));
    const queue=node("ol",undefined,"round-list");
    const statuses={active:"Sedang menjawab",pending:"Menunggu",wrong:"Salah",skipped:"Dilewati",won:"Benar"};
    s.queue.forEach((h,i)=>{
      const row=node("li",undefined,"round-list-row"+(h.status==="active"?" round-active":""));
      const info=node("div");
      info.append(node("strong",h.name),node("small",(statuses[h.status]||h.status)+" · +"+h.deltaMs+" ms"));
      row.append(node("span",String(i+1),"round-rank"),info);queue.append(row);
    });
    side.append(queue);
    if(!s.host)appendRanking();
    if(s.host && s.canUndo)side.append(action("Undo aksi terakhir","undo"));
    if(s.host){
      const sync=node("button","Sinkronkan ulang","btn secondary");sync.type="button";
      sync.onclick=()=>api.act("state");side.append(sync);
    }
    if(!s.host && ["GUESSING","IMPERSONATE","SCORING"].includes(s.phase)){
      const reactions=node("div",undefined,"round-actions");
      for(const emoji of ["👍","❤️","😂","🔥","👏"])
        reactions.append(action(emoji,"react",{emoji}));
      side.append(reactions);
    }
    if(api.meme){
      const meme=node("img");meme.src=api.meme.data;meme.alt="Meme ronde";meme.className="round-meme";
      main.append(meme);
    }
    const exit=node("button",s.host?"Tutup room":"Keluar room","btn ghost");
    exit.type="button";exit.onclick=()=>{if(confirm(s.host?"Menutup room akan mengakhiri permainan untuk semua peserta. Lanjutkan?":"Keluar dari room ini?"))api.leave();};
    side.append(exit);root.append(error);
    const rankingList=root.querySelector?.(".round-ranking-list");
    if(rankingList)rankingList.scrollTop=rankingScroll;
    if(focusKey && root.querySelectorAll){
      const replacement=Array.from(root.querySelectorAll("[data-focus-key]")).find(el=>el.dataset.focusKey===focusKey);
      if(replacement && !replacement.disabled)replacement.focus({preventScroll:true});
    }
    lastPhase=s.phase;
    tick();
    if(!timer)timer=setInterval(tick,200);
  }
  function tick(){
    const clock=document.getElementById("roundClock");
    if(clock)clock.textContent=Math.ceil(Math.max(0,deadline?deadline-(Date.now()+offset):remaining)/1000)+" detik";
  }
  function stop(){
    clearInterval(timer);timer=null;signature="";lastPhase="";seenReaction=0;projectorOnly=false;
  }
  window.FrogsRoundUI={render,stop};
})();
