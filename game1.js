(()=>{"use strict";
const $=id=>document.getElementById(id), screens=[...document.querySelectorAll(".g1-screen")];
const config=window.TEBAK_WAJAH_SUPABASE||{};let questions=[],session=null,snapshot=null,poll=null,busy=false,transition=false,lastError="",lastPaintStatus="",lastPaintRoom="",previousParticipantNames=new Set(),finalPodiumPlayed=false,snapshotServerMs=0,snapshotReceivedAt=0;
const key="frogsInsideSession";
const demoQuestions=[
{category:"FROGS",question:"Menurut profil dummy, FROGS mulai beroperasi pada tahun berapa?",explanation:"Tahun 2020 adalah fakta rekaan untuk menguji alur kuis.",choices:["2018","2020","2022","2024"],answer:"2020",timer:15},
{category:"FROGS",question:"Di contoh data dummy, kegiatan berbagi kabar tim dilakukan setiap kapan?",explanation:"Jadwal Rabu siang ini hanya contoh rekaan.",choices:["Senin pagi","Rabu siang","Jumat sore","Sabtu pagi"],answer:"Rabu siang",timer:15},
{category:"VALUES",question:"Nilai yang membantu tim mencari solusi bersama adalah…",explanation:"Kolaborasi membantu tim menyatukan ide.",choices:["Kolaborasi","Menunda","Bekerja sendiri","Menyalahkan"],answer:"Kolaborasi",timer:15},
{category:"VALUES",question:"Menyampaikan progres dan kendala dengan jujur mencerminkan…",explanation:"Informasi yang jujur membantu tim mengambil keputusan.",choices:["Integritas","Persaingan","Kerahasiaan","Kecepatan"],answer:"Integritas",timer:15},
{category:"FROGS PEOPLE",question:"Di profil dummy, minuman favorit Rani adalah…",explanation:"Nama dan fakta ini sepenuhnya fiktif.",choices:["Teh melati","Kopi susu","Cokelat panas","Air lemon"],answer:"Kopi susu",timer:15},
{category:"FROGS PEOPLE",question:"Hobi Dimas dalam data dummy adalah…",explanation:"Nama dan fakta ini sepenuhnya fiktif.",choices:["Merakit keyboard","Berkebun","Memasak","Bersepeda"],answer:"Bersepeda",timer:15},
{category:"FROGS PEOPLE",question:"Menurut daftar dummy, tim desain biasanya bekerja paling dekat dengan tim…",explanation:"Contoh pasangan kerja di data dummy adalah desain dan produk.",choices:["Produk","Keuangan","Legal","Fasilitas"],answer:"Produk",timer:15},
{category:"VALUES",question:"Saat menerima masukan dari rekan, respons yang baik adalah…",explanation:"Mendengarkan masukan membantu diskusi tetap terbuka.",choices:["Mendengarkan dan mempertimbangkan","Langsung mengabaikan","Membalas dengan kritik","Menghentikan diskusi"],answer:"Mendengarkan dan mempertimbangkan",timer:15}
];
let demoQuestionsLoaded=false;
function show(id){if(id!=="room")syncHostLobby(false);try{sessionStorage.setItem("frogsInsideScreen",id)}catch{}screens.forEach(s=>s.classList.toggle("active",s.id===id));window.scrollTo(0,0)}
function code(){return String(100000+Math.floor(Math.random()*900000))}
function token(){return crypto.randomUUID?crypto.randomUUID().replaceAll("-",""):Array.from(crypto.getRandomValues(new Uint8Array(24)),x=>x.toString(16).padStart(2,"0")).join("")}
function shuffle(items){for(let i=items.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[items[i],items[j]]=[items[j],items[i]]}return items}
async function rpc(name,args){if(!(config.url||"").startsWith("https://")||!config.anonKey)throw Error("Supabase belum dikonfigurasi.");const h={"apikey":config.anonKey,"Content-Type":"application/json"};if(config.anonKey.split(".").length===3)h.Authorization="Bearer "+config.anonKey;const r=await fetch(config.url.replace(/\/+$/,"")+"/rest/v1/rpc/"+name,{method:"POST",headers:h,body:JSON.stringify(args)});let d;try{d=await r.json()}catch{}if(!r.ok)throw Error(d?.message||d?.details||"Koneksi room gagal.");return d}
function saveSession(){try{sessionStorage.setItem(key,JSON.stringify(session))}catch{}}
function setError(id,msg){$(id).textContent=msg||""}
const roomField=$("joinCode"),nameField=$("joinName"),joinButton=$("joinSubmit"),joinHint=$("joinHint");
function updateJoinReady(){const ready=Boolean(roomField.value.trim()&&nameField.value.trim());joinButton.disabled=!ready;joinHint.hidden=ready;}
roomField.addEventListener("input",()=>{const start=roomField.selectionStart,end=roomField.selectionEnd;roomField.value=roomField.value.toUpperCase();try{roomField.setSelectionRange(start,end)}catch{}updateJoinReady()});
nameField.addEventListener("input",updateJoinReady);updateJoinReady();
function renderQuestions(){try{sessionStorage.setItem("frogsInsideDraft",JSON.stringify({questions,demoQuestionsLoaded,code:$("hostCode").value}))}catch{}const list=$("questionList");list.replaceChildren();$("questionCount").textContent=questions.length;$("setupQuestionSummary").textContent=questions.length+" soal siap";$("setupQuestionError").textContent="";questions.forEach((q,i)=>{const li=document.createElement("li");li.innerHTML="<b>"+String(i+1).padStart(2,"0")+"</b>";const text=document.createElement("span");text.textContent=q.question;const del=document.createElement("button");del.type="button";del.textContent="Hapus";del.onclick=()=>{questions.splice(i,1);renderQuestions()};li.append(text,del);list.append(li)})}
$("addDemoQuestions").onclick=()=>{if(demoQuestionsLoaded)return;questions.push(...demoQuestions.map(q=>({...q,choices:[...q.choices]})));demoQuestionsLoaded=true;$("addDemoQuestions").disabled=true;$("addDemoQuestions").textContent="8 soal dummy ditambahkan";renderQuestions();setError("setupQuestionError","");setError("setupError","")};
$("randomHostCode").onclick=()=>{$("hostCode").value=code();try{sessionStorage.setItem("frogsInsideDraft",JSON.stringify({questions,demoQuestionsLoaded,code:$("hostCode").value}))}catch{}setError("setupError","")};
$("hostCreate").onclick=()=>{$("hostCode").value=code();setError("setupError","");show("setup");renderQuestions()};
$("questionForm").addEventListener("submit",e=>{e.preventDefault();const opts=[...["choiceA","choiceB","choiceC","choiceD"].map(id=>$(id).value.trim())];if(new Set(opts.map(x=>x.toLowerCase())).size!==4){setError("choicesError","Isi pilihan A–D dengan jawaban yang berbeda.");return}questions.push({category:"FROGS INSIDE",question:$("qText").value.trim(),explanation:$("explanation").value.trim(),choices:opts,answer:opts[Number($("correctChoice").value)],timer:Number($("timer").value)});e.target.reset();$("timer").value="15";renderQuestions();setError("choicesError","");setError("setupError","")});
$("createRoom").onclick=async()=>{const code=$("hostCode").value.trim().toUpperCase();if(!/^[A-Z0-9]{4,12}$/.test(code)){setError("setupError","Kode room harus 4–12 huruf atau angka.");return}if(!questions.length){setError("setupQuestionError","Tambahkan minimal satu soal sebelum membuat lobby.");return}const b=$("createRoom");b.disabled=true;setError("setupError","Membuat lobby…");try{const hostToken=token();await rpc("create_quiz_room",{p_room_code:code,p_host_token:hostToken,p_questions:shuffle([...questions]),p_show_question_image:false});session={role:"host",room:code,hostToken};saveSession();await enterRoom()}catch(err){setError("setupError",err.message)}finally{b.disabled=false}};
$("joinForm").addEventListener("submit",async e=>{e.preventDefault();const room=$("joinCode").value.trim().toUpperCase(),name=$("joinName").value.trim();if(!/^[A-Z0-9]{4,12}$/.test(room)){setError("entryError","Kode room tidak valid.");return}const b=e.submitter||e.currentTarget.querySelector("button[type=submit]");b.disabled=true;try{const playerId=token();await rpc("join_quiz_room",{p_room_code:room,p_player_id:playerId,p_player_name:name,p_character_id:""});session={role:"player",room,playerId,name};saveSession();await enterRoom()}catch(err){const message=err.message||"";setError("entryError",/room tidak ditemukan|room tidak tersedia|room not found/i.test(message)?"Kode room tidak ditemukan. Cek layar host.":message)}finally{b.disabled=false;updateJoinReady()}});
async function enterRoom(){show("room");$("roomCode").textContent=session.room;setError("gameError","");await refresh();clearInterval(poll);poll=setInterval(()=>{if(!busy)refresh()},1200)}
let refreshChain=Promise.resolve();function refresh(){const job=refreshChain.catch(()=>{}).then(refreshNow);refreshChain=job;return job}async function refreshNow(){if(!session)return;try{const requestStarted=performance.now();const next=await rpc("frogs_inside_snapshot",{p_room_code:session.room,p_client_id:session.role==="player"?session.playerId:null,p_host_token:session.role==="host"?session.hostToken:null});const requestEnded=performance.now();const serverTime=Date.parse(next?.server_now);if(Number.isFinite(serverTime)){snapshotServerMs=serverTime+(requestEnded-requestStarted)/2;snapshotReceivedAt=requestEnded}snapshot=next;paint();if(session.role==="host"&&snapshot.status==="playing"&&snapshot.deadline&&currentServerMs()>=Date.parse(snapshot.deadline)&&!transition)reveal()}catch(err){setError("gameError",err.message)}}function currentServerMs(){return snapshotServerMs? snapshotServerMs+(performance.now()-snapshotReceivedAt):Date.now()}function remainingSeconds(){const deadline=Date.parse(snapshot?.deadline||"");return Number.isFinite(deadline)?Math.max(0,Math.ceil((deadline-currentServerMs())/1000)):0}
function sorted(){return [...(snapshot?.participants||[])].sort((a,b)=>(b.score-a.score)||(b.correct-a.correct)||a.name.localeCompare(b.name))}
function paintBoard(){const all=sorted();$("playerCount").textContent=snapshot?.status==="waiting"?"—":all.length;const list=$("leaderboard");list.replaceChildren();if(snapshot?.status==="waiting"){const empty=document.createElement("li");empty.className="g1-board-empty";empty.textContent="Ranking muncul setelah kuis dimulai.";list.append(empty);return}all.slice(0,snapshot?.status==="finished"?40:5).forEach((p,i)=>{const li=document.createElement("li");li.innerHTML="<b>"+(i+1)+"</b>";const n=document.createElement("span");n.textContent=p.name;const sc=document.createElement("strong");sc.textContent=p.score;li.append(n,sc);list.append(li)})}
function paint(){if(!snapshot)return;const host=session.role==="host";syncHostLobby(host&&snapshot.status==="waiting",!host&&snapshot.status==="waiting",host&&["playing","revealed"].includes(snapshot.status));if(session?.room!==lastPaintRoom){lastPaintRoom=session?.room||"";previousParticipantNames=new Set();finalPodiumPlayed=false}const paintKey=(session?.room||"")+":"+snapshot.status;if(paintKey!==lastPaintStatus){$("room").classList.add("screen-transition");setTimeout(()=>$("room").classList.remove("screen-transition"),420);lastPaintStatus=paintKey;if(snapshot.status!=="finished")finalPodiumPlayed=false}$("room").classList.toggle("participant-answered",host||Boolean(snapshot.own_answer)||snapshot.status==="finished");$("room").classList.toggle("final-results",snapshot.status==="finished");paintBoard();const area=$("playArea");if(snapshot.status!=="waiting")area.replaceChildren();const status=snapshot.status,ix=snapshot.question_index,total=snapshot.question_count,q=snapshot.question||{};$("roomPhase").textContent=status==="waiting"?"LOBBY":status==="finished"?"HASIL AKHIR":"SOAL "+(ix+1)+" / "+total;
if(status==="waiting"&&host){renderHostLobby(area,snapshot.participants||[]);return}
if(status==="waiting"&&!host){renderPlayerWaiting(area,snapshot.participants||[]);return}
if(status==="waiting"){const players=snapshot.participants||[];const welcome=document.createElement("div");welcome.className="g1-lobby-welcome";const h=document.createElement("h2");h.textContent=host?"Lobby siap dibuka":"Menunggu Host memulai";welcome.append(h);welcome.append(note(host?"Bagikan kode ini kepada peserta agar mereka bisa bergabung.":"Kamu sudah masuk. Host akan segera memulai kuis."));if(host){const codeCard=document.createElement("div");codeCard.className="g1-lobby-code";const codeLabel=document.createElement("span");codeLabel.textContent="KODE ROOM";const codeValue=document.createElement("strong");codeValue.textContent=session.room;codeCard.append(codeLabel,codeValue);welcome.append(codeCard);welcome.append(makeInviteCard(session.room))}area.append(welcome);const roster=document.createElement("section");roster.className="g1-lobby-roster";const rosterHead=document.createElement("div");rosterHead.className="g1-lobby-roster-head";const rosterTitle=document.createElement("h3");rosterTitle.textContent=host?"Pemain bergabung":"Peserta di room";const rosterCount=document.createElement("span");rosterHead.append(rosterTitle);roster.append(rosterHead);const names=document.createElement("div");names.className="g1-player-chips";const currentNames=new Set();players.forEach(p=>{const span=document.createElement("span");span.textContent=p.name;if(!previousParticipantNames.has(p.name))span.classList.add("g1-player-chip-enter");currentNames.add(p.name);names.append(span)});previousParticipantNames=currentNames;if(!players.length){const empty=document.createElement("p");empty.className="g1-lobby-empty";empty.textContent=host?"Belum ada pemain. Daftar nama akan muncul di sini.":"Kamu yang pertama bergabung.";roster.append(empty)}roster.append(names);area.append(roster);const actions=document.createElement("div");actions.className="g1-lobby-actions";if(host){const actionCount=document.createElement("div");actionCount.className="g1-lobby-action-count";actionCount.innerHTML="<strong>"+players.length+"</strong><span>"+(players.length===1?"peserta bergabung":"peserta bergabung")+"</span>";actions.append(actionCount);const b=button("Mulai kuis",async()=>{await rpc("start_quiz_room",{p_room_code:session.room,p_host_token:session.hostToken});await refresh()});b.className="g1-primary";b.disabled=!players.length;actions.append(b);const help=document.createElement("p");help.className="g1-lobby-help";help.textContent=players.length?"Semua siap? Mulai kuis saat peserta sudah bergabung.":"Tombol aktif setelah minimal satu pemain bergabung.";actions.append(help)}else actions.append(note("Siap-siap menjawab di HP kamu."));area.append(actions);return}
if(host&&["playing","revealed"].includes(status)){renderHostGame(area,status,q,ix,total);return}
if(status==="finished"){const h=document.createElement("h2");h.textContent="Juara FROGS Inside";area.append(h);const podium=document.createElement("div");podium.className="g1-live-podium";const players=sorted();[1,0,2].forEach((rank,i)=>{const p=players[rank];if(!p)return;const card=document.createElement("div");card.className="g1-podium-place p"+rank;if(!finalPodiumPlayed)card.classList.add("g1-podium-enter");card.innerHTML="<small>JUARA "+(rank+1)+"</small>";const name=document.createElement("b");name.textContent=p.name;const score=document.createElement("span");score.textContent=p.score+" poin";const block=document.createElement("strong");block.textContent=rank+1;card.append(name,score,block);podium.append(card)});finalPodiumPlayed=true;area.append(podium);const all=document.createElement("ol");all.className="g1-final-list";players.forEach((p,i)=>{const li=document.createElement("li");li.textContent=(i+1)+". "+p.name+" — "+p.score+" poin";all.append(li)});area.append(all);return}
const meta=document.createElement("div");meta.className="g1-live-meta";meta.innerHTML="<b>"+(ix+1)+" / "+total+"</b>";area.append(meta);const title=document.createElement("h2");const preparingQuestion=status==="playing"&&remainingSeconds()>Math.max(1,Number(q.timer)||15);title.textContent=preparingQuestion?"Bersiap untuk soal berikutnya":q.question||"Memuat soal…";area.append(title);
if(status==="playing"){const timer=document.createElement("div");timer.className="g1-live-timer";const duration=Math.max(1,Number(q.timer)||15);timer.dataset.duration=String(duration);updateTimerElement(timer,duration);area.append(timer);const prepRemaining=Math.max(0,remainingSeconds()-duration);if(host){const b=button("Tampilkan jawaban",reveal);b.className="g1-primary g1-host-reveal";b.disabled=prepRemaining>0;area.append(b)}else if(prepRemaining===0){const opts=document.createElement("div");opts.className="g1-live-options";(q.choices||[]).forEach((choice,i)=>{const b=button("",()=>answer(choice));b.className="g1-live-option";b.disabled=Boolean(snapshot.own_answer)||prepRemaining>0;const letter=document.createElement("b");letter.textContent=String.fromCharCode(65+i);const label=document.createElement("span");label.textContent=choice;b.append(letter,label);opts.append(b)});area.append(opts);if(snapshot.own_answer)area.append(note("Jawaban terkirim. Tunggu hasilnya."))}}
if(status==="revealed"){const ans=document.createElement("div");ans.className="g1-reveal is-correct";ans.textContent="✓ Jawaban benar: "+q.answer;area.append(ans);if(q.explanation){const fact=document.createElement("p");fact.className="g1-note";fact.textContent=q.explanation;area.append(fact)}if(!host&&snapshot.own_answer){const feedback=note(snapshot.own_answer.correct?"Benar! +"+snapshot.own_answer.points+" poin":"Belum tepat");feedback.classList.add("g1-result-feedback",snapshot.own_answer.correct?"is-correct":"is-wrong");area.append(feedback)}if(host){const b=button(ix+1>=total?"Lihat hasil akhir":"Soal berikutnya",async()=>{await rpc("advance_quiz_question",{p_room_code:session.room,p_host_token:session.hostToken});await refresh()});b.className="g1-primary";area.append(b)}}}
function updateTimerElement(timer,duration){const remaining=remainingSeconds(),prep=Math.max(0,remaining-duration);timer.classList.toggle("is-preparing",prep>0);timer.classList.toggle("is-urgent",prep===0&&remaining<=5);timer.textContent=timer.classList.contains("g1-host-prep-count")?String(prep):prep>0?"Bersiap "+prep:remaining+" dtk";const deadline=Date.parse(snapshot?.deadline||"");const fraction=Number.isFinite(deadline)?(deadline-currentServerMs())/1000/duration:0;timer.style.setProperty("--g1-timer-progress",(prep>0?100:Math.max(0,Math.min(100,fraction*100)))+"%");return prep>0}let wasPreparing=null;setInterval(()=>{const timer=document.querySelector(".g1-live-timer");if(!timer||snapshot?.status!=="playing"){wasPreparing=null;return}const preparing=updateTimerElement(timer,Number(timer.dataset.duration)||15);if(wasPreparing===true&&!preparing)paint();wasPreparing=preparing},100);
function renderHostGame(area,status,q,ix,total){
  const stage=document.createElement("section");stage.className="g1-host-stage";
  const preparing=status==="playing"&&remainingSeconds()>Math.max(1,Number(q.timer)||15);
  if(preparing){
    stage.classList.add("g1-host-prep");
    const art=document.createElement("img");art.src="frogs-mascot.svg";art.alt="";
    const title=document.createElement("h2");title.textContent="Bersiap untuk soal "+(ix+1);
    const count=document.createElement("div");count.className="g1-live-timer g1-host-prep-count";count.dataset.duration=String(Math.max(1,Number(q.timer)||15));updateTimerElement(count,Number(count.dataset.duration));
    stage.append(art,title,count);area.replaceChildren(stage);return;
  }
  const main=document.createElement("div");main.className="g1-host-question";
  const title=document.createElement("h2");title.textContent=q.question||"Memuat soal…";main.append(title);
  if(status==="playing"){
    const timer=document.createElement("div");timer.className="g1-live-timer g1-host-clock";timer.dataset.duration=String(Math.max(1,Number(q.timer)||15));updateTimerElement(timer,Number(timer.dataset.duration));main.append(timer);
  }
  stage.append(main);
  const choices=document.createElement("div");choices.className="g1-host-choices";
  (q.choices||[]).forEach((choice,i)=>{
    const item=document.createElement("div");item.className="g1-host-choice";
    if(status==="revealed"&&typeof q.answer==="string")item.classList.add(choice===q.answer?"is-correct":"is-muted");
    const letter=document.createElement("b");letter.textContent=String.fromCharCode(65+i);
    const text=document.createElement("span");text.textContent=choice;item.append(letter,text);
    if(item.classList.contains("is-correct")){const mark=document.createElement("b");mark.textContent="✓";mark.setAttribute("aria-label","Jawaban benar");item.append(mark)}
    choices.append(item);
  });stage.append(choices);
  const players=snapshot.participants;
  if(status==="playing"&&Array.isArray(players)&&players.every(p=>typeof p.answered==="boolean")){
    const n=players.filter(p=>p.answered).length, progress=document.createElement("div");progress.className="g1-host-progress";
    const label=document.createElement("span");label.textContent=n+" / "+players.length+" sudah menjawab";
    const track=document.createElement("div");track.className="g1-host-progress-track";const fill=document.createElement("i");fill.style.width=(players.length?n/players.length*100:0)+"%";track.append(fill);progress.append(label,track);stage.append(progress);
  }
  if(status==="revealed"&&q.explanation){const fact=document.createElement("p");fact.className="g1-host-explanation";fact.textContent=q.explanation;stage.append(fact)}
  const action=status==="playing"?button("Tampilkan jawaban",reveal):button(ix+1>=total?"Lihat hasil akhir":"Soal berikutnya",async()=>{await rpc("advance_quiz_question",{p_room_code:session.room,p_host_token:session.hostToken});await refresh()});
  action.className="g1-primary g1-host-game-action";stage.append(action);area.replaceChildren(stage);
}
function syncHostLobby(active,participant=false,game=false){
  const body=document.body,leave=$("leaveGame"),header=document.querySelector(".frogs-header"),head=document.querySelector(".g1-room-head");
  body.classList.toggle("g1-host-lobby",active);
  body.classList.toggle("g1-player-waiting",participant);
  body.classList.toggle("g1-host-playing",game);
  let phase=header?.querySelector(".g1-host-phase");
  if(game&&header){if(!phase){phase=document.createElement("span");phase.className="g1-host-phase";header.insertBefore(phase,header.querySelector(".frogs-header-controls"))}phase.textContent="Soal "+((snapshot?.question_index??0)+1)+" / "+(snapshot?.question_count??"—")}else if(phase)phase.remove();
  if((active||participant||game)&&header&&leave.parentElement!==header)header.append(leave);
  if(!active&&!participant&&!game&&head&&leave.parentElement!==head)head.append(leave);
}
function renderPlayerWaiting(area,players){
  let panel=area.querySelector(".g1-player-wait-content");
  const playerName=snapshot?.you?.name||session?.name||"Pemain";
  if(!panel||panel.dataset.room!==session.room){
    panel=document.createElement("div");panel.className="g1-player-wait-content";panel.dataset.room=session.room;
    const hero=document.createElement("section");hero.className="g1-player-wait-hero";
    const art=document.createElement("img");art.src="frogs-mascot.svg";art.alt="";
    const initial=document.createElement("b");initial.className="g1-player-avatar";
    const heading=document.createElement("h2");heading.className="g1-player-welcome";
    const room=document.createElement("p");room.className="g1-player-room";
    hero.append(art,initial,heading,room);panel.append(hero);
    const details=document.createElement("div");details.className="g1-player-wait-details";
    const status=document.createElement("p");status.className="g1-player-wait-status";status.append("Menunggu host memulai kuis");
    const dots=document.createElement("span");dots.className="g1-wait-dots";dots.setAttribute("aria-hidden","true");status.append(dots);details.append(status);
    const roster=document.createElement("section");roster.className="g1-player-roster";
    const title=document.createElement("h3");title.className="g1-player-roster-title";
    const list=document.createElement("div");list.className="g1-player-wait-list";roster.append(title,list);details.append(roster);
    const guide=document.createElement("section");guide.className="g1-player-guide";
    const text=document.createElement("p");text.textContent="Pilih A, B, C, atau D. Makin cepat benar, makin banyak poin.";
    const letters=document.createElement("div");letters.className="g1-player-guide-letters";letters.setAttribute("aria-hidden","true");
    for(const letter of ["A","B","C","D"]){const tile=document.createElement("span");tile.textContent=letter;letters.append(tile)}
    guide.append(text,letters);details.append(guide);panel.append(details);area.replaceChildren(panel);
  }
  panel.querySelector(".g1-player-avatar").textContent=Array.from(playerName.trim())[0]?.toUpperCase()||"P";
  panel.querySelector(".g1-player-welcome").textContent="Kamu sudah masuk, "+playerName+"!";
  panel.querySelector(".g1-player-room").textContent="Room "+session.room;
  panel.querySelector(".g1-player-roster-title").textContent=players.length+" orang di room";
  const list=panel.querySelector(".g1-player-wait-list");
  const ordered=[...players];const own=ordered.findIndex(p=>p.name===playerName);if(own>0)ordered.unshift(...ordered.splice(own,1));
  ordered.forEach((p,i)=>{
    let chip=list.children[i];if(!chip){chip=document.createElement("div");chip.className="g1-player-wait-chip";chip.append(document.createElement("b"),document.createElement("span"));list.append(chip)}
    const me=own>=0&&i===0;chip.classList.toggle("is-you",me);
    const initial=Array.from((p.name||"").trim())[0]?.toUpperCase()||"";
    chip.querySelector("b").textContent=initial;chip.querySelector("span").textContent=p.name+(me?" (kamu)":"");chip.title=p.name+(me?" (kamu)":"");
  });
  while(list.children.length>ordered.length)list.lastElementChild.remove();
}
function renderHostLobby(area,players){
  let panel=area.querySelector(".g1-host-lobby-content");
  if(!panel||panel.dataset.room!==session.room){
    panel=document.createElement("div");panel.className="g1-host-lobby-content";panel.dataset.room=session.room;
    const invite=makeInviteCard(session.room);invite.className="g1-host-invite";
    const canvas=invite.querySelector("canvas");if(canvas)canvas.className="g1-host-qr";
    const info=invite.querySelector("div"),copy=invite.querySelector("button");
    const center=document.createElement("div");center.className="g1-host-address";
    const label=document.createElement("p");label.textContent="Pindai QR atau masukkan kode";
    const code=document.createElement("strong");code.className="g1-host-code";code.textContent=session.room;
    const address=document.createElement("span");const url=new URL(location.href);url.search="";url.hash="";url.searchParams.set("room",session.room);address.textContent=url.href;
    center.append(label,code,address);
    const art=document.createElement("div");art.className="g1-host-art";const img=document.createElement("img");img.src="frogs-mascot.svg";img.alt="";art.append(img);if(copy){copy.className="g1-host-copy";art.append(copy)}
    if(info)info.remove();invite.append(center,art);panel.append(invite);
    const roster=document.createElement("section");roster.className="g1-host-roster";const h=document.createElement("h2");h.textContent="Siapa saja yang sudah masuk?";
    const grid=document.createElement("div");grid.className="g1-host-grid";
    for(let i=0;i<40;i++){const slot=document.createElement("div");slot.className="g1-host-slot";const initial=document.createElement("b");const name=document.createElement("span");slot.append(initial,name);grid.append(slot)}
    roster.append(h,grid);panel.append(roster);
    const footer=document.createElement("div");footer.className="g1-host-footer";
    const count=document.createElement("div");count.className="g1-host-count";const number=document.createElement("strong");const text=document.createElement("span");text.textContent="pemain siap";count.append(number,text);
    const start=button("Mulai kuis",async()=>{await rpc("start_quiz_room",{p_room_code:session.room,p_host_token:session.hostToken});await refresh()});start.className="g1-primary g1-host-start";footer.append(count,start);panel.append(footer);area.replaceChildren(panel);
  }
  panel.querySelector(".g1-host-count strong").textContent=players.length;
  panel.querySelector(".g1-host-start").disabled=!players.length;
  panel.querySelectorAll(".g1-host-slot").forEach((slot,i)=>{
    const name=players[i]?.name||"";if(slot.dataset.name===name)return;slot.dataset.name=name;
    slot.classList.toggle("is-filled",Boolean(name));slot.querySelector("b").textContent=name?Array.from(name.trim())[0]?.toUpperCase()||"":"";
    slot.querySelector("span").textContent=name;slot.title=name;
  });
}
function makeInviteCard(room){const box=document.createElement("div");box.className="g1-invite";const url=new URL(location.href);url.search="";url.hash="";url.searchParams.set("room",room);const canvas=document.createElement("canvas");canvas.setAttribute("aria-label","QR undangan peserta");canvas.setAttribute("role","img");try{const qr=qrcode(0,"M");qr.addData(url.href);qr.make();const n=qr.getModuleCount(),scale=Math.floor(200/(n+8));canvas.width=canvas.height=(n+8)*scale;const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle="#111";for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect((x+4)*scale,(y+4)*scale,scale,scale);box.append(canvas)}catch{}const info=document.createElement("div");const title=document.createElement("strong");title.textContent="Undang peserta";info.append(title,note("Pindai QR atau salin tautan."));const copy=button("Salin tautan",async()=>{try{await navigator.clipboard.writeText(url.href);copy.textContent="Tautan disalin"}catch{const input=document.createElement("input");input.value=url.href;input.readOnly=true;info.append(input);input.select()}finally{copy.disabled=false}});copy.className="g1-secondary";info.append(copy);box.append(info);return box}
function note(text){const p=document.createElement("p");p.className="g1-note";p.textContent=text;return p}
function button(text,fn){const b=document.createElement("button");b.type="button";b.textContent=text;b.onclick=async()=>{if(busy)return;busy=true;b.disabled=true;try{await fn()}catch(err){setError("gameError",err.message)}finally{busy=false}};return b}
async function answer(choice){await rpc("submit_quiz_answer",{p_room_code:session.room,p_player_id:session.playerId,p_question_index:snapshot.question_index,p_choice:choice});await refresh()}
async function reveal(){if(transition||session?.role!=="host"||snapshot?.status!=="playing")return;transition=true;try{await rpc("reveal_quiz_question",{p_room_code:session.room,p_host_token:session.hostToken});await refresh()}catch(err){setError("gameError",err.message)}finally{transition=false}}
$("leaveGame").onclick=async()=>{if(!session)return;if(session.role==="host"){const dialog=$("closeRoomDialog");dialog.returnValue="";dialog.showModal();const choice=await new Promise(resolve=>dialog.addEventListener("close",()=>resolve(dialog.returnValue),{once:true}));if(choice!=="confirm")return}try{if(session.role==="host")await rpc("close_quiz_room",{p_room_code:session.room,p_host_token:session.hostToken});else await rpc("leave_quiz_room",{p_room_code:session.room,p_player_id:session.playerId})}catch{}clearInterval(poll);sessionStorage.removeItem(key);session=null;snapshot=null;show("entry")};
for(const btn of document.querySelectorAll("[data-go]"))btn.onclick=()=>show(btn.dataset.go);
try{const saved=JSON.parse(sessionStorage.getItem(key)||"null");const requested=new URLSearchParams(location.search).get("room");if(saved?.room&&saved.role&&(!requested||requested.toUpperCase()===saved.room)){session=saved;enterRoom().catch(err=>setError("gameError",err.message)).finally(()=>document.documentElement.classList.remove("g1-restoring"))}else{document.documentElement.classList.remove("g1-restoring");const room=new URLSearchParams(location.search).get("room");if(room)$("joinCode").value=room.toUpperCase();else if(sessionStorage.getItem("frogsInsideScreen")==="setup"){const draft=JSON.parse(sessionStorage.getItem("frogsInsideDraft")||"null");if(draft){questions=Array.isArray(draft.questions)?draft.questions:[];demoQuestionsLoaded=Boolean(draft.demoQuestionsLoaded);$("hostCode").value=draft.code||code();if(demoQuestionsLoaded){$("addDemoQuestions").disabled=true;$("addDemoQuestions").textContent="8 soal dummy ditambahkan"}show("setup");renderQuestions()}}}}catch{}
})();