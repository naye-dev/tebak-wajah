(() => {
  "use strict";
  let signature = "", timer = null, deadline = null, offset = 0, remaining = 0;
  let busy = false, lastPhase = "", lastMeme = "";
  let seenReaction = 0;
  let projectorOnly = false;
  let feedbackElement = null, feedbackTimer = null;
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
  function feedback(api,command,args,s){
    if(!s.host||command==="state")return;
    const kind=command==="correct"||command==="award"?"correct":command==="wrong"?"wrong":"click";
    api.sound?.(kind);
    const messages={
      correct:s.config.mode==="boss"?"Jawaban benar":"Jawaban benar · +100 poin",
      wrong:"Jawaban salah",
      award:"Nilai tersimpan · +"+args.points+" poin",
      skip:"Giliran dilewati",
      undo:"Aksi terakhir dibatalkan"
    };
    if(!messages[command])return;
    feedbackElement?.remove?.();
    if(feedbackTimer!==null)clearTimeout(feedbackTimer);
    const el=node("div",messages[command],"round-feedback "+kind);
    el.setAttribute("role","status");el.setAttribute("aria-live","polite");
    document.body.append(el);feedbackElement=el;
    feedbackTimer=setTimeout(()=>{el.remove?.();if(feedbackElement===el)feedbackElement=null;},2200);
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
      s.prompt,s.question,s.winner,s.board,s.you,s.canUndo,s.tie,s.tieWinner,s.config,s.imageKey,
      Boolean(s.deadline),s.remaining,Boolean(api.image)]);
    if (key === signature && root.childElementCount) { tick(); return; }
    signature = key;
    const focused = document.activeElement;
    const focusKey = focused && root.contains?.(focused) ? focused.dataset?.focusKey : null;
    const secretOpen = root.querySelector?.(".round-secret")?.open;
    const optionsOpen = root.querySelector?.(".round-host-options")?.open;
    const rankingScroll = root.querySelector?.(".round-ranking-list")?.scrollTop || 0;
    root.replaceChildren();
    root.classList.toggle("projector-only",projectorOnly && s.host);
    root.classList.toggle("round-host",Boolean(s.host));
    const phaseNames = {
      CLUE_READY:"Siapkan foto",BUZZ_OPEN:"Acungan jari dibuka",GUESSING:"Menebak",
      IMPERSONATE:"Peragakan gaya",SCORING:"Penilaian",ROUND_END:"Ronde selesai",FINISHED:"Hasil akhir"
    };
    const guidance = {
      CLUE_READY:s.host?"Periksa potongan foto, lalu buka acungan jari.":"Siapkan diri. Host akan membuka petunjuk.",
      BUZZ_OPEN:s.host?"Bagikan layar foto dan tunggu peserta mengacungkan jari.":"Lihat foto. Tekan Acungkan Jari jika sudah tahu.",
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
    if(s.host){
      const steps=node("ol",undefined,"round-steps");
      steps.setAttribute("aria-label","Tahap permainan");
      const current={CLUE_READY:0,BUZZ_OPEN:1,IMPERSONATE:2,GUESSING:3,SCORING:4,ROUND_END:4,FINISHED:4}[s.phase];
      ["Petunjuk","Acung","Peragaan","Tebak","Hasil"].forEach((label,i)=>{
        const step=node("li",label,i===current?"is-current":i<current?"is-done":"");
        if(i===current)step.setAttribute("aria-current","step");
        steps.append(step);
      });
      root.append(steps);
    }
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
      const sync=node("button","Sinkronkan ulang","btn secondary round-sync");sync.type="button";
      sync.onclick=()=>api.act("state");top.append(sync);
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
        try { const ok=await api.act(command, args);if(ok!==false)feedback(api,command,args,s); }
        finally { busy = false; b.disabled = false; }
      };
      return b;
    }
    const layout = node("div", undefined, "round-layout");
    const main = node("div", undefined, "round-main");
    const side = node("div", undefined, "round-side");
    layout.append(main,side); root.append(layout);
    if(s.host){
      const turn=node("section",undefined,"round-host-turn");
      turn.append(node("p","KONTROL GILIRAN","round-section-label"));
      const activeName=s.queue[s.active]?.name||"";
      const titles={CLUE_READY:"Buka acungan jari",BUZZ_OPEN:"Menunggu acungan jari",
        IMPERSONATE:"Peragaan · "+activeName,GUESSING:"Tebakan · "+activeName,
        SCORING:"Nilai peragaan · "+(s.winner||""),ROUND_END:"Ronde selesai",FINISHED:"Hasil akhir"};
      turn.append(node("h2",titles[s.phase]||"Kontrol ronde"));
      const controls=node("div",undefined,"round-actions round-turn-actions");
      if(s.phase==="CLUE_READY")controls.append(action("Buka Acungan Jari","open",{},"primary"));
      if(s.phase==="BUZZ_OPEN")turn.append(node("p","Peserta yang menekan Acungkan Jari akan masuk antrean."));
      if(s.phase==="IMPERSONATE"){
        turn.append(node("p",performanceInstruction(s)));
        const clock=node("strong","","round-clock");clock.id="roundClock";turn.append(clock);
        const running=Boolean(s.deadline);
        if(running)controls.append(action("Jeda timer","timer",{command:"pause"}));
        else controls.append(action(s.remaining<(s.config.duration||15)*1000?"Lanjut timer":"Mulai timer",
          "timer",{command:"start"},"primary"));
        if(running||s.remaining<(s.config.duration||15)*1000)controls.append(action("Ulang timer","timer",{command:"reset"}));
        controls.append(action("Ganti arahan","reroll"),
          action("Selesai memperagakan · lanjut menebak","guess",{},running?"primary":"secondary"));
      }
      if(s.phase==="GUESSING"){
        turn.append(node("p","Dengarkan nama yang disebutkan, lalu pilih hasil tebakan."));
        controls.append(action("Benar","correct",{},"decision-correct"),
          action("Salah","wrong",{},"decision-wrong"),action("Lewati","skip",{},"decision-neutral"));
      }
      if(s.phase==="SCORING"){
        const boss=s.config.mode==="boss";
        for(const p of boss?[50,100,150,200]:[20,40,60,80,100])
          controls.append(action(boss?({50:"Lumayan",100:"Mirip",150:"Pecah",200:"Legend"}[p]+" · "+p):p/20+" bintang · "+p,
            "award",{points:p},"score-choice"));
      }
      if(s.phase==="ROUND_END")controls.append(action("Ronde Berikut","next",{},"primary"));
      if(s.canUndo)controls.append(action("Undo aksi terakhir","undo",{},"help-action"));
      if(controls.childElementCount)turn.append(controls);
      const secret=node("details",undefined,"round-secret");secret.open=Boolean(secretOpen);
      secret.append(node("summary","Jawaban khusus Host"),node("p",s.answer||""));turn.append(secret);
      main.append(turn);
    }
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
        if(["CLUE_READY","BUZZ_OPEN"].includes(s.phase)){
        main.append(node("p","Atur tampilan foto","round-section-label"));
        const controls=node("div",undefined,"round-actions round-clue-controls");
        for(const [label,stage] of [["Potongan awal","tight"],["Lebih luas","mid"],["Tirai 3×3","grid"]]){
          const button=action(label,"clue",{stage,focus:s.focus});
          button.setAttribute("aria-pressed",String(s.stage===stage));
          controls.append(button);
        }
        const focus=node("select");
        focus.dataset.focusKey="clue-focus";
        focus.setAttribute("aria-label","Arah foto saat diperbesar");
        focus.disabled=s.stage!=="mid";
        const positions=["Kiri atas","Tengah atas","Kanan atas","Kiri tengah","Tengah","Kanan tengah","Kiri bawah","Tengah bawah","Kanan bawah"];
        for(let i=0;i<9;i++){const opt=node("option",positions[i]);opt.value=i;opt.selected=i===s.focus;focus.append(opt);}
        focus.onchange=()=>api.act("clue",{stage:s.stage,focus:Number(focus.value)});
        const direction=node("label",undefined,"round-direction");
        direction.append(node("span","Arah foto saat diperbesar"),focus);controls.append(direction);
        if(s.stage==="grid") for(let i=0;i<9;i++) if(!s.tiles.includes(i))
          controls.append(action("Buka kotak "+(i+1),"clue",{stage:"grid",tile:i,focus:s.focus}));
        const cluePanel=node("div",undefined,"round-clue-panel");
        cluePanel.append(controls);main.append(cluePanel);
        }
        const options=node("details",undefined,"round-host-options");
        options.open=Boolean(optionsOpen);
        options.append(node("summary","Kontrol ronde lainnya"));
        function risky(label,command,question){
          const button=action(label,command,{},"risk-action");
          const run=button.onclick;
          button.onclick=()=>{if(confirm(question))return run();};
          return button;
        }
        if(s.phase!=="CLUE_READY")options.append(risky("Reset antrean","reset","Reset antrean ronde ini?"));
        options.append(risky("Akhiri tanpa pemenang","abandon","Akhiri ronde tanpa pemenang?"));main.append(options);
      } else {
        main.append(node("h2",s.answer || "Hasil ronde"),node("p",s.division||""),
          node("p",s.winner ? "Pemenang tebakan: "+s.winner : "Ronde tanpa pemenang"));
        if(api.image){const img=node("img");img.src=api.image;img.alt="Foto target";img.className="round-full-image";main.append(img);}
      }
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
      else if(["BUZZ_OPEN","IMPERSONATE","GUESSING"].includes(s.phase))status="Acungan Jari dibuka.";
      main.append(node("p",status,"round-notice"));
      const buzz=action("Acungkan Jari","buzz",{},"primary full");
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
    side.append(node("p","URUTAN PESERTA","round-section-label"),node("h3","Antrean"));
    if(!s.queue.length)side.append(node("p","Belum ada peserta yang mengacungkan jari.","round-empty"));
    const queue=node("ol",undefined,"round-list");
    const statuses={active:s.phase==="IMPERSONATE"?"Sedang memperagakan":"Sedang menjawab",pending:"Menunggu",wrong:"Salah",skipped:"Dilewati",won:"Benar"};
    s.queue.forEach((h,i)=>{
      const row=node("li",undefined,"round-list-row"+(h.status==="active"?" round-active":""));
      const info=node("div");
      info.append(node("strong",h.name),node("small",statuses[h.status]||h.status));
      row.append(node("span",String(i+1),"round-rank"),info);queue.append(row);
    });
    side.append(queue);
    if(!s.host)appendRanking();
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
    const exitArea=node("div",undefined,"round-exit-area");
    exitArea.append(exit);root.append(exitArea,error);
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
    feedbackElement?.remove?.();feedbackElement=null;
    if(feedbackTimer!==null)clearTimeout(feedbackTimer);feedbackTimer=null;
  }
  window.FrogsRoundUI={render,stop};
})();
