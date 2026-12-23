(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = "tebakWajahData_v1";
  const THEME_KEY = "tebakWajahTheme_v1";
  const SUPABASE_CONFIG = window.TEBAK_WAJAH_SUPABASE || {};
  const MAX_MEME_AUDIO_BYTES = 250 * 1024;
  const MAX_MEME_AUDIO_SECONDS = 8;
  const MAX_SHARED_MEME_BYTES = 5000000;
  const defaults = { roomCode: "MOCHI1", memes: [], memeScenes: {home:true, question:true, reveal:true}, showParticipantQuestionImage:false, questions: [] };
  let state = loadState();
  let pendingMemeAudioUploads = 0;
  let player = "", currentIndex = 0, score = 0, correct = 0, wrong = 0, streak = 0;
  let timerId = null, timeLeft = 0, totalTime = 15, timerEnd = 0, answered = false;
  let audioContext = null, memeAudioPlayer = null, memeAudioId = "", muted = false, manualTheme = false;
  let reactionFrame=0, reactionKey="";
  let localPerformance=0;
  let roundAssetKey="", roundImage="", roundPhaseKey="";
  let roundMeme=null;
  const CHARACTER_KEY="tebakWajahMemeCharacter_v1";
  const CHARACTERS=[
    {id:"titut",name:"Titut",img:"karakter/titut.png"},
    {id:"kekeyi",name:"Kekeyi",img:"karakter/kekeyi.png"},
    {id:"windah",name:"Windah Basudara",img:"karakter/windah.png"},
    {id:"kucing",name:"Kucing Onde Mande",img:"karakter/kucing.png"},
    {id:"spons",name:"Bro Rasakan",img:"karakter/spons.png"}
  ];
  let selectedCharacterId="";
  const remote = {role:"",roomCode:"",playerId:"",hostToken:"",memes:null,snapshot:null,clockOffset:0,pollId:null,timerId:null,busy:false,lastQuestion:-1,revealKey:"",soundRevealKey:"",submitting:false,submittedIndex:-1,minimized:false,chatKey:"",reactionKey:"",error:""};
  let sourceImage = null, sourceData = "", crop = {x:90,y:55,w:180,h:180}, dragging = false, resizing = false, dragOffset = {x:0,y:0}, uploadVersion = 0;
  const cropCanvas = $("cropCanvas"), cropCtx = cropCanvas.getContext("2d");
  const previewCanvas = $("previewCanvas"), previewCtx = previewCanvas.getContext("2d");

  function applyTheme(theme){
    const dark=theme==="dark",toggle=$("themeToggle");
    document.documentElement.dataset.theme=theme;
    toggle.querySelector(".toggle-icon").textContent=dark?"☀️":"🌙";
    toggle.querySelector(".toggle-label").textContent=dark?"Siang":"Malam";
    toggle.setAttribute("aria-label",dark?"Aktifkan tema siang":"Aktifkan tema malam");
    toggle.setAttribute("aria-pressed",String(dark));
    toggle.title=dark?"Ganti ke tema siang":"Ganti ke tema malam";
  }
  function initTheme(){
    let saved=null;
    try{
      const value=localStorage.getItem(THEME_KEY);
      if(value==="light"||value==="dark")saved=value;
    }catch(err){console.warn("Preferensi tema tidak dapat dibaca.",err);}
    manualTheme=Boolean(saved);
    const media=window.matchMedia?window.matchMedia("(prefers-color-scheme: dark)"):null;
    applyTheme(saved||(media&&media.matches?"dark":"light"));
    if(media){
      const update=e=>{if(!manualTheme)applyTheme(e.matches?"dark":"light");};
      if(typeof media.addEventListener==="function")media.addEventListener("change",update);
      else if(typeof media.addListener==="function")media.addListener(update);
    }
  }
  function toggleTheme(){
    const next=document.documentElement.dataset.theme==="dark"?"light":"dark";
    manualTheme=true;
    applyTheme(next);
    try{localStorage.setItem(THEME_KEY,next);}
    catch(err){console.warn("Preferensi tema tidak dapat disimpan.",err);}
  }
  function isQuestion(q){
    return q && typeof q.id === "string" && typeof q.question === "string" &&
      typeof q.part === "string" && typeof q.answer === "string" &&
      Array.isArray(q.wrong) && q.wrong.length === 3 && q.wrong.every(a=>typeof a === "string") &&
      Number.isFinite(Number(q.timer)) && Number(q.timer) > 0 &&
      typeof q.fullImage === "string" && q.fullImage.length > 0 &&
      typeof q.croppedImage === "string" && q.croppedImage.length > 0;
  }
  function isMeme(m){return m && typeof m.id === "string" && typeof m.data === "string";}
  function loadState(){
    try {
      const raw=localStorage.getItem(STORAGE_KEY);
      if(!raw)return {...defaults, questions: makeDefaultQuestions()};
      const saved=JSON.parse(raw);
      if(!saved || typeof saved !== "object" || Array.isArray(saved))throw new Error("Format data tersimpan tidak valid.");
      const questions=Array.isArray(saved.questions)?saved.questions.filter(isQuestion):[];
      const memes=Array.isArray(saved.memes)?saved.memes.filter(isMeme).map(m=>({
        ...m,
        category:["all","correct","wrong","timeout"].includes(m.category)?m.category:"all",
        audioData:typeof m.audioData==="string"&&/^data:audio\/[^;]+;base64,/.test(m.audioData)?m.audioData:"",
        audioName:typeof m.audioName==="string"?m.audioName.slice(0,100):""
      })):[];
      return {
        ...defaults,
        ...saved,
        roomCode:typeof saved.roomCode==="string"&&saved.roomCode.trim()?saved.roomCode.trim().slice(0,12).toUpperCase():defaults.roomCode,
        memes,
        showParticipantQuestionImage:typeof saved.showParticipantQuestionImage==="boolean"?saved.showParticipantQuestionImage:defaults.showParticipantQuestionImage,
        memeScenes:{
          home:saved.memeScenes&&typeof saved.memeScenes.home==="boolean"?saved.memeScenes.home:defaults.memeScenes.home,
          question:saved.memeScenes&&typeof saved.memeScenes.question==="boolean"?saved.memeScenes.question:defaults.memeScenes.question,
          reveal:saved.memeScenes&&typeof saved.memeScenes.reveal==="boolean"?saved.memeScenes.reveal:defaults.memeScenes.reveal
        },
        questions:questions.length?questions:makeDefaultQuestions()
      };
    } catch(e) {
      console.warn("Data tersimpan tidak dapat dibaca; memakai data awal.",e);
      return {...defaults, questions: makeDefaultQuestions()};
    }
  }
  function persist(messageTarget){
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); return true; }
    catch(err){
      const full=err && (err.name === "QuotaExceededError" || err.code === 22);
      const message=full
        ? "Penyimpanan browser penuh. Hapus beberapa gambar/meme atau unggah gambar yang lebih kecil."
        : "Perubahan gagal disimpan di browser. Periksa izin penyimpanan lalu coba lagi.";
      if(messageTarget)messageTarget.textContent=message;
      else console.error(message,err);
      return false;
    }
  }
  function hasSupabaseConfig(){
    return typeof SUPABASE_CONFIG.url==="string"&&/^https:\/\/[^/]+/i.test(SUPABASE_CONFIG.url)&&
      typeof SUPABASE_CONFIG.anonKey==="string"&&SUPABASE_CONFIG.anonKey.length>20;
  }
  async function supabaseRpc(name,params){
    if(!hasSupabaseConfig())throw new Error("Supabase belum dikonfigurasi. Isi URL project dan anon key di supabase-config.js.");
    const apiKey=SUPABASE_CONFIG.anonKey;
    const headers={
      "apikey":apiKey,
      "Content-Type":"application/json"
    };
    if(apiKey.split(".").length===3)headers.Authorization="Bearer "+apiKey;
    let response;
    try{
      response=await fetch(SUPABASE_CONFIG.url.replace(/\/+$/,"")+"/rest/v1/rpc/"+name,{
        method:"POST",
        headers,
        body:JSON.stringify(params)
      });
    }catch(err){throw new Error("Tidak dapat terhubung ke Supabase. Periksa jaringan dan URL project.");}
    let result=null;
    try{result=await response.json();}catch(err){}
    if(!response.ok)throw new Error(result&&(result.message||result.details)||"Supabase mengembalikan HTTP "+response.status+".");
    return result;
  }
  function showScreen(name,memeOutcome=null){
    if(!remote.role&&name!=="game")document.body.classList.remove("oral-mode");
    const target=$(name+"Screen");
    if(!target){console.error("Layar tidak ditemukan:",name);return;}
    if(name!=="reveal"){stopMemeAudio();stopCharacterReaction();}
    document.querySelectorAll(".screen").forEach(s=>s.classList.remove("active"));
    target.classList.add("active");
    const revealMemes=renderStickers(name,memeOutcome);
    if(name==="reveal"&&remote.role!=="player"&&revealMemes.length)playMemeAudio(revealMemes[0]);
    window.scrollTo(0,0);
  }
  function renderLiveLeaderboard(containerId, participants, ownId, ownName){
    const container=$(containerId);
    if(!container)return;
    container.innerHTML="";
    const list=Array.isArray(participants)?participants.filter(p=>p&&typeof p.name==="string").map(p=>({
      id:p.id||p.player_id||"",
      name:p.name,
      score:Number(p.score)||0,
      correct:Number(p.correct)||0,
      characterId:p.character_id||p.characterId||p.character||null
    })):[];
    if(!list.length)return;
    list.sort((a,b)=>b.score-a.score||b.correct-a.correct||a.name.localeCompare(b.name,"id"));

    const title=document.createElement("p");
    title.className="live-leaderboard-title";
    title.textContent="Peringkat sementara";
    container.append(title);

    const ownIndex=list.findIndex(participant=>
      ownId&&participant.id===ownId||!ownId&&ownName&&participant.name===ownName
    );
    const topList=list.slice(0,5);
    const appendRow=(participant,index)=>{
      const row=document.createElement("div");
      row.className="live-leaderboard-row";
      const isYou=ownId&&participant.id===ownId||!ownId&&ownName&&participant.name===ownName;
      if(isYou)row.classList.add("is-you");
      if(isYou)participant.characterId=selectedCharacterId;

      const rank=document.createElement("span");
      rank.className="live-leaderboard-rank";
      rank.textContent=String(index+1);
      const avatar=createCharacterAvatar(participant.characterId);
      const name=document.createElement("span");
      name.className="live-leaderboard-name";
      name.textContent=participant.name+(isYou?" (Anda)":"");
      const score=document.createElement("span");
      score.className="live-leaderboard-score";
      score.textContent=participant.score+" poin";

      row.append(rank,avatar,name,score);
      container.append(row);
    };
    topList.forEach((participant,index)=>appendRow(participant,index));

    if(ownIndex>=5){
      const divider=document.createElement("div");
      divider.className="live-leaderboard-own-divider";
      container.append(divider);
      appendRow(list[ownIndex],ownIndex);
    }
  }
  function makeDefaultQuestions(){
    return [
      {id:"demo1",question:"Kumis tebal ini milik siapa?",part:"BAGIAN MULUT",answer:"Budi Kumis",wrong:["Siti Gingsul","Ucup Kacamata","Mbak Rara"],timer:15,fullImage:cartoon("budi"),croppedImage:cartoonCrop("budi")},
      {id:"demo2",question:"Senyum dengan gingsul ini milik siapa?",part:"BAGIAN GIGI",answer:"Siti Gingsul",wrong:["Budi Kumis","Ucup Kacamata","Pak Darto"],timer:12,fullImage:cartoon("siti"),croppedImage:cartoonCrop("siti")},
      {id:"demo3",question:"Kacamata bulat ini milik siapa?",part:"BAGIAN MATA",answer:"Ucup Kacamata",wrong:["Budi Kumis","Siti Gingsul","Mbak Rara"],timer:20,fullImage:cartoon("ucup"),croppedImage:cartoonCrop("ucup")}
    ];
  }
  function drawCartoon(kind){
    const c=document.createElement("canvas");c.width=500;c.height=420;const x=c.getContext("2d");
    x.fillStyle="#f4d9c7";x.fillRect(0,0,500,420);x.fillStyle="#fff";x.beginPath();x.ellipse(250,220,145,165,0,0,Math.PI*2);x.fill();
    x.fillStyle="#302b35";x.beginPath();x.arc(250,125,135,Math.PI,Math.PI*2);x.fill();
    x.fillStyle="#272737";x.beginPath();x.arc(195,210,12,0,7);x.arc(305,210,12,0,7);x.fill();
    x.strokeStyle="#292331";x.lineWidth=9;x.lineCap="round";
    if(kind==="budi"){x.fillStyle="#30242a";x.beginPath();x.moveTo(170,275);x.quadraticCurveTo(250,235,330,275);x.quadraticCurveTo(250,355,170,275);x.fill();x.fillStyle="#fff";x.fillRect(205,273,90,12);x.fillStyle="#e8a0a0";x.fillRect(225,300,50,12);}
    else if(kind==="siti"){x.strokeStyle="#302331";x.lineWidth=8;x.beginPath();x.arc(250,265,50,.15,Math.PI-.15);x.stroke();x.fillStyle="#fff";x.fillRect(217,275,66,18);x.fillStyle="#e9a2a2";x.beginPath();x.arc(250,315,27,0,Math.PI);x.fill();x.fillStyle="#302331";x.beginPath();x.moveTo(280,274);x.lineTo(290,287);x.lineTo(280,290);x.fill();}
    else{x.strokeStyle="#252535";x.lineWidth=10;x.beginPath();x.arc(195,210,40,0,7);x.arc(305,210,40,0,7);x.moveTo(235,210);x.lineTo(265,210);x.stroke();x.beginPath();x.arc(250,280,48,.1,Math.PI-.1);x.stroke();}
    x.fillStyle="#e9a5a0";x.beginPath();x.arc(155,270,20,0,7);x.arc(345,270,20,0,7);x.fill();
    x.fillStyle="#6c7df5";x.fillRect(120,375,260,45);return c;
  }
  function cartoon(kind){return drawCartoon(kind).toDataURL("image/jpeg",.78);}
  function cartoonCrop(kind){const c=document.createElement("canvas");c.width=350;c.height=250;const x=c.getContext("2d");x.fillStyle="#f4d9c7";x.fillRect(0,0,350,250);x.drawImage(drawCartoon(kind),75,90,350,294,0,0,350,250);return c.toDataURL("image/jpeg",.78);}
  function randomCode(){return "ROOM"+Math.random().toString(36).slice(2,6).toUpperCase();}
  function createId(){return makeHostToken();}
  function shuffle(items){for(let i=items.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[items[i],items[j]]=[items[j],items[i]];}return items;}
  function getCharacter(characterId){
    return CHARACTERS.find(character=>character.id===characterId)||CHARACTERS.find(character=>character.id===selectedCharacterId)||null;
  }
  function createCharacterAvatar(characterId,large=false){
    const character=getCharacter(characterId);
    const avatar=document.createElement("div");
    avatar.className="meme-avatar"+(large?" large":"");
    if(character&&character.id==="spons")avatar.classList.add("spons");
    if(!character){
      avatar.classList.add("meme-avatar-fallback");
      avatar.textContent="?";
      return avatar;
    }
    avatar.setAttribute("aria-label",character.name);
    avatar.dataset.avatar = character.id;
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=256;
    canvas.className="avatar-model";
    canvas.setAttribute("role","img");
    canvas.setAttribute("aria-label",character.name+" versi 3D");
    if(window.TebakAvatars3D&&window.TebakAvatars3D.render(canvas,character.id,0,!large)){
      avatar.classList.add("has-model");
      avatar.append(canvas);
      return avatar;
    }
    const image=document.createElement("img");
    image.src=character.img;
    image.alt=character.name;
    image.addEventListener("error",()=>{
      avatar.replaceChildren();
      avatar.classList.add("meme-avatar-fallback");
      avatar.textContent=character.name.charAt(0).toUpperCase();
    });
    avatar.append(image);
    return avatar;
  }
  function renderCharacterGrid(){
    const grid=$("characterGrid");
    if(!grid)return;
    grid.innerHTML="";
    CHARACTERS.forEach(character=>{
      const card=document.createElement("button");
      card.type="button";
      card.className="character-card";
      card.dataset.characterId=character.id;
      card.setAttribute("aria-pressed","false");
      card.append(createCharacterAvatar(character.id,true));
      const name=document.createElement("span");
      name.className="character-card-name";
      name.textContent=character.name;
      card.append(name);
      let modelFrame=0, modelYaw=0, dragStart=null, dragged=false;
      const model=card.querySelector(".avatar-model");
      const rotateModel=yaw=>{
        if(!model||!window.TebakAvatars3D)return;
        modelYaw=Math.max(-1.25,Math.min(1.25,yaw));
        if(!modelFrame)modelFrame=requestAnimationFrame(()=>{
          modelFrame=0;
          window.TebakAvatars3D.render(model,character.id,modelYaw);
        });
      };
      card.onclick=()=>{
        if(dragged){dragged=false;return;}
        selectedCharacterId=character.id;
        try{localStorage.setItem(CHARACTER_KEY,selectedCharacterId);}catch(err){}
        grid.querySelectorAll(".character-card").forEach(item=>{
          const selected=item===card;
          item.style.transform="";
          item.classList.toggle("selected",selected);
          item.setAttribute("aria-pressed",String(selected));
        });
        $("joinCharacterGame").disabled=false;
        $("characterError").textContent="";
      };
      card.addEventListener("pointermove",event=>{
        if(window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
        if(event.pointerType!=="mouse"){
          if(dragStart===null)return;
          const distance=event.clientX-dragStart;
          if(Math.abs(distance)>8)dragged=true;
          if(dragged)rotateModel(distance/70);
          return;
        }
        const bounds=card.getBoundingClientRect();
        const x=(event.clientX-bounds.left)/bounds.width-.5;
        const y=(event.clientY-bounds.top)/bounds.height-.5;
        rotateModel(x*1.8);
        if(!card.classList.contains("selected"))
          card.style.transform="perspective(700px) rotateX("+(-y*12)+"deg) rotateY("+(x*14)+"deg) translateZ(12px)";
      });
      card.addEventListener("pointerleave",()=>{
        if(dragStart!==null)return;
        card.style.transform="";
        if(modelFrame)cancelAnimationFrame(modelFrame);
        modelFrame=0;
        if(model&&window.TebakAvatars3D)window.TebakAvatars3D.render(model,character.id);
      });
      card.addEventListener("pointerdown",event=>{
        dragged=false;
        if(event.pointerType==="mouse")return;
        dragStart=event.clientX;
        card.setPointerCapture(event.pointerId);
      });
      const finishDrag=()=>{
        if(dragStart===null)return;
        dragStart=null;
        if(dragged)setTimeout(()=>{dragged=false;},0);
        if(modelFrame)cancelAnimationFrame(modelFrame);
        modelFrame=0;
        if(model&&window.TebakAvatars3D)window.TebakAvatars3D.render(model,character.id);
      };
      card.addEventListener("pointerup",finishDrag);
      card.addEventListener("pointercancel",finishDrag);
      card.addEventListener("keydown",event=>{
        if(event.key!=="ArrowLeft"&&event.key!=="ArrowRight")return;
        event.preventDefault();
        rotateModel(modelYaw+(event.key==="ArrowLeft"?-.25:.25));
      });
      grid.append(card);
    });
    if(selectedCharacterId){
      const savedCard=grid.querySelector('[data-character-id="'+selectedCharacterId+'"]');
      if(savedCard){
        savedCard.classList.add("selected");
        savedCard.setAttribute("aria-pressed","true");
        $("joinCharacterGame").disabled=false;
      }
    }
  }
  function sound(type="click"){
    if(muted)return;
    try{audioContext ||= new (window.AudioContext||window.webkitAudioContext)();const osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.connect(gain);gain.connect(audioContext.destination);const now=audioContext.currentTime;const notes=type==="correct"?[660,880]:type==="wrong"?[220,165]:[480];osc.frequency.setValueAtTime(notes[0],now);if(notes[1])osc.frequency.setValueAtTime(notes[1],now+.1);gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(.12,now+.015);gain.gain.exponentialRampToValueAtTime(.0001,now+.2);osc.start(now);osc.stop(now+.22);}catch(e){}
  }
  function stopMemeAudio(){
    if(!memeAudioPlayer)return;
    memeAudioPlayer.pause();memeAudioPlayer.currentTime=0;
    memeAudioPlayer=null;memeAudioId="";
  }
  function playMemeAudio(meme){
    if(muted||!meme||!meme.audioData)return;
    stopMemeAudio();
    const audio=new Audio(meme.audioData);
    memeAudioPlayer=audio;memeAudioId=meme.id;
    audio.onended=()=>{if(memeAudioPlayer===audio){memeAudioPlayer=null;memeAudioId="";}};
    const playback=audio.play();
    if(playback&&typeof playback.catch==="function"){
      playback.catch(error=>{
        if(memeAudioPlayer===audio){memeAudioPlayer=null;memeAudioId="";}
        console.warn("Suara meme tidak dapat diputar oleh browser.",error);
      });
    }
  }
  function readAudioDuration(file){
    return new Promise((resolve,reject)=>{
      const audio=new Audio(),url=URL.createObjectURL(file);
      let settled=false;
      const finish=(error,duration)=>{
        if(settled)return;
        settled=true;clearTimeout(timeout);
        audio.onloadedmetadata=null;audio.onerror=null;audio.removeAttribute("src");audio.load();
        URL.revokeObjectURL(url);
        if(error){reject(error);return;}
        if(!Number.isFinite(duration)||duration<=0){reject(new Error("Durasi suara tidak dapat dibaca."));return;}
        resolve(duration);
      };
      const timeout=setTimeout(()=>finish(new Error("Pembacaan suara terlalu lama. Coba file audio lain.")),10000);
      audio.preload="metadata";
      audio.onloadedmetadata=()=>finish(null,audio.duration);
      audio.onerror=()=>finish(new Error("File audio tidak didukung atau rusak."));
      audio.src=url;
      audio.load();
    });
  }
  function readFileAsDataURL(file){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onerror=()=>reject(reader.error||new Error("File audio tidak dapat dibaca."));
      reader.onload=()=>typeof reader.result==="string"?resolve(reader.result):reject(new Error("Data audio tidak valid."));
      reader.readAsDataURL(file);
    });
  }
  async function attachMemeAudio(meme,file,input){
    if(!file)return;
    pendingMemeAudioUploads++;
    try{
      if(!file.type.startsWith("audio/"))throw new Error("Pilih file audio, misalnya MP3, WAV, OGG, atau M4A.");
      if(file.size>MAX_MEME_AUDIO_BYTES)throw new Error("Ukuran suara maksimal 250 KB.");
      $("memeMessage").textContent="Memeriksa suara meme...";
      const duration=await readAudioDuration(file);
      if(duration>MAX_MEME_AUDIO_SECONDS)throw new Error("Durasi suara maksimal 8 detik.");
      const audioData=await readFileAsDataURL(file);
      if(!state.memes.some(item=>item.id===meme.id)){
        $("memeMessage").textContent="Meme sudah dihapus; suara tidak disimpan.";
        return;
      }
      const oldAudioData=meme.audioData||"",oldAudioName=meme.audioName||"";
      meme.audioData=audioData;meme.audioName=file.name.slice(0,100);
      if(persist($("memeMessage")))$("memeMessage").textContent="Suara meme berhasil disimpan.";
      else{meme.audioData=oldAudioData;meme.audioName=oldAudioName;}
      renderMemes();
    }catch(error){$("memeMessage").textContent=error.message;}
    finally{pendingMemeAudioUploads--;input.value="";}
  }
  function removeMemeAudio(meme){
    const oldAudioData=meme.audioData,oldAudioName=meme.audioName;
    if(memeAudioId===meme.id)stopMemeAudio();
    delete meme.audioData;delete meme.audioName;
    if(persist($("memeMessage")))$("memeMessage").textContent="Suara meme dihapus.";
    else{meme.audioData=oldAudioData;meme.audioName=oldAudioName;}
    renderMemes();
  }
  function pickAudioMeme(memes){
    const available=memes.filter(m=>m.audioData);
    return available.length?available[Math.floor(Math.random()*available.length)]:null;
  }
  function memeScenes(){
    return remote.role && remote.snapshot && remote.snapshot.meme_scenes || state.memeScenes;
  }
  function renderStickers(scene,outcome=null){
    const left=$("stickerLeft"),right=$("stickerRight");left.innerHTML="";right.innerHTML="";
    if(remote.role==="player"&&scene==="reveal")return [];
    const memes=remote.role&&Array.isArray(remote.memes)?remote.memes:state.memes;
    if(!memeScenes()[scene]||!memes.length)return [];
    const available=getMemeCandidates(scene,outcome,memes);
    if(!available.length)return [];
    const compact=window.innerWidth<=1120;
    const count=Math.min(available.length,compact?1:Math.random()<.5?1:2);
    const picks=shuffle([...available]).slice(0,count);
    picks.forEach((m,i)=>{const side=Math.random()<.5?left:right;const img=document.createElement("img");img.className="sticker";img.src=m.data;img.alt="";img.style.top=(12+i*125+Math.random()*35)+"px";img.style[side===left?"left":"right"]="0";img.style.transform=`rotate(${Math.round(Math.random()*16-8)}deg)`;side.appendChild(img);});
    if(!compact&&count===2&&Math.random()<.45){const m=available[Math.floor(Math.random()*available.length)];const img=document.createElement("img");img.className="sticker";img.src=m.data;img.alt="";img.style.top="225px";img.style.right="0";img.style.transform=`rotate(${Math.round(Math.random()*16-8)}deg)`;left.appendChild(img);picks.push(m);}
    return picks;
  }
  function getMemeCandidates(scene,outcome,memes){
    const category=scene==="reveal"&&outcome?outcome:"all";
    const matching=memes.filter(m=>m.category===category);
    return matching.length||category==="all"?matching:memes.filter(m=>m.category==="all");
  }
  function pickOutcomeMeme(outcome){
    const memes=remote.role==="player"&&Array.isArray(remote.memes)?remote.memes:state.memes;
    const candidates=getMemeCandidates("reveal",outcome,memes);
    return candidates.length?candidates[Math.floor(Math.random()*candidates.length)]:null;
  }
  function compress(file,max=900,quality=.72){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onerror=()=>reject(reader.error||new Error("File tidak dapat dibaca."));
      reader.onload=()=>{
        const img=new Image();
        img.onerror=()=>reject(new Error("File bukan gambar yang dapat dibaca."));
        img.onload=()=>{
          const scale=Math.min(1,max/Math.max(img.width,img.height));
          const c=document.createElement("canvas");
          c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));
          const ctx=c.getContext("2d");
          if(!ctx){reject(new Error("Canvas tidak tersedia di browser."));return;}
          ctx.drawImage(img,0,0,c.width,c.height);
          try{resolve(c.toDataURL("image/jpeg",quality));}catch(err){reject(err);}
        };
        img.src=reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  function renderMemes(){
    const box=$("memeList");box.innerHTML="";
    if(!state.memes.length){box.innerHTML='<p class="helper">Belum ada meme. Unggah gambar untuk mulai.</p>';return;}
    const labels={all:"Umum",correct:"Benar",wrong:"Salah",timeout:"Waktu habis"};
    state.memes.forEach(m=>{
      const item=document.createElement("div");item.className="meme-item";
      const img=document.createElement("img");img.className="meme-thumbnail";img.src=m.data;img.alt="Meme";
      const tag=document.createElement("small");tag.className="meme-category-tag";tag.textContent=labels[m.category]||labels.all;
      const actions=document.createElement("div");actions.className="meme-actions";
      const input=document.createElement("input");input.type="file";input.accept="audio/*";input.className="visually-hidden";input.id="meme-audio-"+m.id;input.setAttribute("aria-label","Pilih suara untuk meme");
      const upload=document.createElement("label");upload.className="meme-audio-upload";upload.htmlFor=input.id;upload.tabIndex=0;upload.textContent=m.audioData?"♫ Ganti suara":"♫ Tambah suara";upload.title=m.audioName||"Tambah file audio untuk meme";
      upload.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();input.click();}});
      input.addEventListener("change",event=>attachMemeAudio(m,event.target.files[0],event.target));
      const preview=document.createElement("button");preview.type="button";preview.className="meme-audio-preview";preview.textContent="▶";preview.title=m.audioData?"Pratinjau suara "+(m.audioName||"meme"):"Belum ada suara";preview.setAttribute("aria-label",preview.title);preview.disabled=!m.audioData;preview.onclick=()=>playMemeAudio(m);
      const removeAudio=document.createElement("button");removeAudio.type="button";removeAudio.className="meme-audio-remove";removeAudio.textContent="Hapus suara";removeAudio.hidden=!m.audioData;removeAudio.onclick=()=>removeMemeAudio(m);
      actions.append(upload,input,preview,removeAudio);
      const del=document.createElement("button");del.type="button";del.className="meme-delete";del.textContent="×";del.title="Hapus meme";del.setAttribute("aria-label","Hapus meme");del.onclick=()=>{const previous=state.memes;if(memeAudioId===m.id)stopMemeAudio();state.memes=state.memes.filter(x=>x.id!==m.id);if(persist($("memeMessage"))) $("memeMessage").textContent="Meme dihapus.";else state.memes=previous;renderMemes();};
      item.append(img,tag,actions,del);box.append(item);
    });
  }
  function renderQuestionList(){
    $("questionCount").textContent=state.questions.length;const box=$("questionList");box.innerHTML="";
    state.questions.forEach((q,i)=>{const row=document.createElement("div");row.className="saved-question";const img=document.createElement("img");img.src=q.croppedImage;img.alt="";const info=document.createElement("div");const strong=document.createElement("strong");strong.textContent=q.question;const small=document.createElement("small");small.textContent=q.part+" • "+q.answer;info.append(strong,small);const del=document.createElement("button");del.type="button";del.textContent="Hapus";del.onclick=()=>{const message=$("questionListMessage");if(state.questions.length<=1){message.textContent="Minimal harus ada satu soal.";return;}const removed=state.questions.splice(i,1)[0];if(persist(message)){message.textContent="Soal berhasil dihapus.";}else state.questions.splice(i,0,removed);renderQuestionList();};row.append(img,info,del);box.append(row);});
  }
  function imageLayout(){
    if(!sourceImage)return null;
    const scale=Math.min(cropCanvas.width/sourceImage.width,cropCanvas.height/sourceImage.height);
    const w=sourceImage.width*scale,h=sourceImage.height*scale;
    return {scale,x:(cropCanvas.width-w)/2,y:(cropCanvas.height-h)/2,w,h};
  }
  function fitCrop(){
    const bounds=imageLayout();
    if(!bounds)return;
    const minW=Math.min(60,bounds.w),minH=Math.min(60,bounds.h);
    crop.w=Math.max(minW,Math.min(bounds.w,crop.w));
    crop.h=Math.max(minH,Math.min(bounds.h,crop.h));
    crop.x=Math.max(bounds.x,Math.min(bounds.x+bounds.w-crop.w,crop.x));
    crop.y=Math.max(bounds.y,Math.min(bounds.y+bounds.h-crop.h,crop.y));
  }
  function drawCrop(){
    cropCtx.clearRect(0,0,cropCanvas.width,cropCanvas.height);cropCtx.fillStyle="#e9edf5";cropCtx.fillRect(0,0,cropCanvas.width,cropCanvas.height);
    if(sourceImage){fitCrop();const bounds=imageLayout();cropCtx.drawImage(sourceImage,bounds.x,bounds.y,bounds.w,bounds.h);cropCtx.fillStyle="rgba(18,25,45,.42)";cropCtx.fillRect(0,0,cropCanvas.width,cropCanvas.height);cropCtx.clearRect(crop.x,crop.y,crop.w,crop.h);cropCtx.drawImage(sourceImage,(crop.x-bounds.x)/bounds.scale,(crop.y-bounds.y)/bounds.scale,crop.w/bounds.scale,crop.h/bounds.scale,crop.x,crop.y,crop.w,crop.h);cropCtx.strokeStyle="#fff";cropCtx.lineWidth=3;cropCtx.setLineDash([7,4]);cropCtx.strokeRect(crop.x,crop.y,crop.w,crop.h);cropCtx.setLineDash([]);cropCtx.fillStyle="#536dfe";cropCtx.fillRect(crop.x+crop.w-10,crop.y+crop.h-10,15,15);drawPreview(bounds);}
    else{cropCtx.fillStyle="#9299aa";cropCtx.font="16px Fredoka";cropCtx.textAlign="center";cropCtx.fillText("Upload foto untuk mulai crop",210,150);previewCtx.fillStyle="#e9edf5";previewCtx.fillRect(0,0,220,220);previewCtx.fillStyle="#9299aa";previewCtx.font="14px Fredoka";previewCtx.textAlign="center";previewCtx.fillText("Pratinjau",110,104);previewCtx.fillText("muncul di sini",110,126);}
  }
  function drawPreview(bounds){previewCtx.clearRect(0,0,220,220);if(!sourceImage)return;const sx=(crop.x-bounds.x)/bounds.scale,sy=(crop.y-bounds.y)/bounds.scale,sw=crop.w/bounds.scale,sh=crop.h/bounds.scale;previewCtx.drawImage(sourceImage,sx,sy,sw,sh,0,0,220,220);}
  function canvasPoint(e){const r=cropCanvas.getBoundingClientRect();return{x:(e.clientX-r.left)*cropCanvas.width/r.width,y:(e.clientY-r.top)*cropCanvas.height/r.height};}
  cropCanvas.addEventListener("pointerdown",e=>{if(!sourceImage)return;const p=canvasPoint(e);resizing=p.x>=crop.x+crop.w-24&&p.y>=crop.y+crop.h-24&&p.x<=crop.x+crop.w+8&&p.y<=crop.y+crop.h+8;dragging=!resizing&&p.x>=crop.x&&p.x<=crop.x+crop.w&&p.y>=crop.y&&p.y<=crop.y+crop.h;if(!dragging&&!resizing)return;dragOffset={x:p.x-crop.x,y:p.y-crop.y};cropCanvas.setPointerCapture(e.pointerId);});
  cropCanvas.addEventListener("pointermove",e=>{if(!sourceImage||(!dragging&&!resizing))return;const p=canvasPoint(e),bounds=imageLayout();if(resizing){crop.w=Math.max(Math.min(60,bounds.w),Math.min(bounds.x+bounds.w-crop.x,p.x-crop.x));crop.h=Math.max(Math.min(60,bounds.h),Math.min(bounds.y+bounds.h-crop.y,p.y-crop.y));}else{crop.x=Math.max(bounds.x,Math.min(bounds.x+bounds.w-crop.w,p.x-dragOffset.x));crop.y=Math.max(bounds.y,Math.min(bounds.y+bounds.h-crop.h,p.y-dragOffset.y));}drawCrop();});
  ["pointerup","pointercancel"].forEach(ev=>cropCanvas.addEventListener(ev,()=>{dragging=false;resizing=false;}));
  const questionUpload=$("questionUpload"),questionFileName=$("questionFileName");
  const questionUploadLabel=questionUpload.previousElementSibling;
  const saveQuestionButton=$("questionForm").querySelector('[type="submit"]');
  async function loadQuestionFile(f){
    if(!f)return;
    const version=++uploadVersion;
    sourceImage=null;sourceData="";drawCrop();
    saveQuestionButton.disabled=true;
    questionFileName.textContent=f.name+" • Memproses...";
    $("hostMessage").textContent="";
    if(!f.type.startsWith("image/")||f.size>15*1024*1024){questionFileName.textContent="File tidak valid atau lebih dari 15 MB."; $("hostMessage").textContent="Pilih file gambar berukuran maksimal 15 MB.";questionUpload.value="";return;}
    try{
      const data=await compress(f,1200,.8);
      const image=new Image();
      image.onerror=()=>{if(version===uploadVersion){questionFileName.textContent=f.name+" • gagal dibaca";$("hostMessage").textContent="Foto gagal dibaca. Coba file gambar lain.";questionUpload.value="";}};
      image.onload=()=>{if(version!==uploadVersion)return;sourceData=data;sourceImage=image;const bounds=imageLayout();crop={x:bounds.x+(bounds.w-Math.min(180,bounds.w))/2,y:bounds.y+(bounds.h-Math.min(180,bounds.h))/2,w:Math.min(180,bounds.w),h:Math.min(180,bounds.h)};drawCrop();questionFileName.textContent=f.name+" • siap";$("hostMessage").textContent="Foto siap di-crop.";saveQuestionButton.disabled=false;};
      image.src=data;
    }catch(err){if(version===uploadVersion){questionFileName.textContent=f.name+" • gagal dibaca";$("hostMessage").textContent="Foto gagal dibaca. Coba file gambar lain.";questionUpload.value="";}}
  }
  questionUpload.addEventListener("change",e=>loadQuestionFile(e.target.files[0]));
  questionUploadLabel.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();questionUpload.click();}});
  questionUploadLabel.addEventListener("dragover",e=>{e.preventDefault();questionUploadLabel.classList.add("drag-over");});
  questionUploadLabel.addEventListener("dragleave",()=>questionUploadLabel.classList.remove("drag-over"));
  questionUploadLabel.addEventListener("drop",e=>{e.preventDefault();questionUploadLabel.classList.remove("drag-over");loadQuestionFile(e.dataTransfer.files[0]);});

  $("memeUpload").addEventListener("change",async e=>{
    const files=[...e.target.files],added=[],category=$("memeCategory").value;let skipped=0;
    if(files.length)$("memeMessage").textContent="Sedang memproses gambar...";
    for(const f of files){
      if(!f.type.startsWith("image/")||f.size>15*1024*1024){skipped++;continue;}
      try{added.push({id:createId(),category,data:await compress(f,500,.58)});}
      catch(err){skipped++;}
    }
    if(added.length){state.memes.push(...added);if(persist($("memeMessage")))$("memeMessage").textContent=added.length+" meme disimpan."+ (skipped?" "+skipped+" file dilewati karena tidak valid atau terlalu besar.":"");else state.memes=state.memes.filter(m=>!added.some(a=>a.id===m.id));}
    else if(skipped)$("memeMessage").textContent=skipped+" file dilewati. Gunakan gambar maksimal 15 MB.";
    renderMemes();e.target.value="";
  });
  $("memeUpload").previousElementSibling.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();$("memeUpload").click();}});
  function setMemeScene(scene,checked,control){const previous=state.memeScenes[scene];state.memeScenes[scene]=checked;if(!persist($("memeMessage"))){state.memeScenes[scene]=previous;control.checked=previous;}}
  $("memeHome").onchange=e=>setMemeScene("home",e.target.checked,e.target);
  $("memeQuestion").onchange=e=>setMemeScene("question",e.target.checked,e.target);
  $("memeReveal").onchange=e=>setMemeScene("reveal",e.target.checked,e.target);

  function ensureScreen(name,memeOutcome=null){if(!$(name+"Screen").classList.contains("active"))showScreen(name,memeOutcome);}
  function makeHostToken(){
    if(!window.crypto||typeof window.crypto.getRandomValues!=="function")throw new Error("Browser membutuhkan koneksi aman untuk membuat token Host.");
    const bytes=new Uint8Array(32);window.crypto.getRandomValues(bytes);
    return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
  }
  function setRemoteStatus(message){
    remote.error=message;
    if(document.querySelector("#challengeScreen.active")){
      if($("roundError"))$("roundError").textContent=message;
      return;
    }
    const target=document.querySelector("#lobbyScreen.active")?$("lobbyStatus"):
      document.querySelector("#projectorScreen.active")?$("projectorStatus"):
      document.querySelector("#answerWaitScreen.active")?$("answerWaitStatus"):
      document.querySelector("#gameScreen.active")?$("playerGameStatus"):$("lobbyStatus");
    target.textContent=message;
  }
  function renderLobby(snapshot){
    ensureScreen("lobby");
    $("lobbyRoomCode").textContent=remote.roomCode;
    $("lobbyHeading").textContent=snapshot.status==="waiting"?"Menunggu Host memulai...":"Permainan sedang berjalan";
    $("participantCount").textContent=snapshot.participants.length;
    const list=$("participantList");list.innerHTML="";
    if(!snapshot.participants.length){const empty=document.createElement("p");empty.className="helper";empty.textContent="Belum ada peserta. Bagikan kode room untuk mengundang pemain.";list.append(empty);}
    snapshot.participants.forEach(p=>{
      const row=document.createElement("div");row.className="participant-row";
      const person=document.createElement("div");person.className="participant-person";
      const isYou=remote.role==="player"&&snapshot.you&&p.name===snapshot.you.name;
      person.append(createCharacterAvatar(isYou?selectedCharacterId:(p.character_id||p.characterId||p.character)));
      const name=document.createElement("strong");name.textContent=p.name+(remote.role==="player"&&snapshot.you&&p.name===snapshot.you.name?" (Kamu)":"");
      person.append(name);
      const status=document.createElement("small");status.textContent=snapshot.status==="waiting"?"Bergabung":p.answered?"Sudah menjawab":"Menunggu jawaban";
      row.append(person,status);list.append(row);
    });
    const chat=$("chatMessages"),messages=JSON.stringify(snapshot.messages);
    if(remote.chatKey!==messages){
      const nearBottom=chat.scrollHeight-chat.scrollTop-chat.clientHeight<45;
      chat.innerHTML="";
      snapshot.messages.forEach(m=>{
        const row=document.createElement("div");row.className="chat-message";
        const author=document.createElement("strong");author.textContent=m.name;
        const body=document.createElement("span");body.textContent=m.message;
        row.append(author,body);chat.append(row);
      });
      if(nearBottom)chat.scrollTop=chat.scrollHeight;
      remote.chatKey=messages;
    }
    const reactions=$("lobbyReactions");
    if(reactions){
      const key=JSON.stringify(snapshot.reactions);
      if(remote.reactionKey!==key){
        reactions.innerHTML="";
        snapshot.reactions.forEach(r=>{const item=document.createElement("span");item.className="lobby-reaction";item.textContent=r.reaction+" "+r.name;reactions.append(item);});
        remote.reactionKey=key;
      }
    }
    const isHost=remote.role==="host";
    $("hostLobbyControls").hidden=!isHost;
    if(isHost){
      const link=new URL(window.location.href);
      link.searchParams.set("room",remote.roomCode);
      $("lobbyShareLink").value=link.protocol==="file:"?"":link.href;
      $("copyLobbyLink").disabled=link.protocol==="file:";
    }
    $("chatForm").hidden=isHost;
    document.querySelector(".reaction-row").hidden=isHost;
    if(isHost){
      $("startSharedGame").hidden=snapshot.status!=="waiting";
      $("startSharedGame").disabled=snapshot.participants.length===0;
      $("hostOpenProjector").hidden=snapshot.status==="waiting";
    }
    if(remote.error)$("lobbyStatus").textContent=remote.error;
    else if(snapshot.status==="closed")$("lobbyStatus").textContent="Room ini telah ditutup oleh Host.";
    else if(snapshot.status==="waiting"&&isHost)$("lobbyStatus").textContent="Bagikan kode "+remote.roomCode+" kepada peserta.";
    else $("lobbyStatus").textContent="";
  }
  async function handAction(action,extra={}){
    return supabaseRpc("quiz_hand_action",{
      p_room_code:remote.roomCode,p_action:action,
      p_player_id:remote.role==="player"?remote.playerId:null,
      p_host_token:remote.role==="host"?remote.hostToken:null,...extra
    });
  }
  async function runHandAction(action,extra={}){
    try{
      await handAction(action,extra);
      await refreshRemote();
    }catch(err){setRemoteStatus(err.message);}
  }
  let handQueueKey="", selectedHand=null;
  function renderHandHost(snapshot){
    const panel=$("handHostPanel");
    panel.hidden=snapshot.status!=="playing";
    if(panel.hidden)return;
    $("handAnswer").textContent=snapshot.question.answer||"";
    const queue=snapshot.handQueue||[];
    const selected=queue.find(h=>h.state==="selected");
    if(selectedHand!==selected?.id){
      selectedHand=selected?.id;
      $("performanceScore").value="0";
    }
    $("handJudging").hidden=!selected;
    $("handSelected").textContent=selected?"Sedang menebak: "+selected.name:"";
    const key=JSON.stringify(queue);
    if(key===handQueueKey)return;
    handQueueKey=key;
    const list=$("handQueue");
    list.replaceChildren();
    if(!queue.length){
      const p=document.createElement("p");p.textContent="Menunggu peserta mengacungkan jari.";list.append(p);
    }
    queue.forEach((hand,i)=>{
      const row=document.createElement("div");row.className="hand-row";
      const name=document.createElement("span");
      name.textContent=(i+1)+". "+hand.name+" · "+({queued:"Antrean",selected:"Sedang tampil",judged:"Dinilai"}[hand.state]);
      row.append(name);
      if(hand.state==="queued"){
        const pick=document.createElement("button");pick.type="button";pick.className="btn secondary";
        pick.textContent="Panggil";pick.disabled=Boolean(selected);
        pick.onclick=()=>runHandAction("select",{p_hand_id:hand.id});
        row.append(pick);
      }
      list.append(row);
    });
  }
  function renderHandPlayer(snapshot){
    ensureScreen("game");
    const key=remote.roomCode+":"+snapshot.question_index;
    if(remote.lastQuestion!==key){
      remote.lastQuestion=key;
      renderStickers("question");
      $("questionNumber").textContent="SOAL "+(snapshot.question_index+1)+" / "+snapshot.question_count;
      $("playerNameDisplay").textContent=snapshot.you?snapshot.you.name:player;
      $("playerAvatar").replaceChildren(createCharacterAvatar(snapshot.you&&snapshot.you.character_id));
      $("facePartDisplay").textContent=snapshot.question.part||"";
      $("questionDisplay").textContent="Lihat potongan foto di layar Host";
      $("croppedFace").parentElement.hidden=true;
      $("participantImageNotice").hidden=false;
      $("participantImageNotice").textContent="Tebak secara lisan saat dipanggil Host.";
      const grid=$("answerGrid");grid.replaceChildren();
      const button=document.createElement("button");
      button.type="button";button.className="btn primary full";button.id="raiseHand";
      button.textContent="Acungkan Jari";
      button.onclick=async()=>{
        button.disabled=true;
        try{await handAction("raise");await refreshRemote();}
        catch(err){$("handPlayerStatus").textContent=err.message;button.disabled=false;}
      };
      grid.append(button);
    }
    const own=(snapshot.handQueue||[]).find(h=>h.is_you);
    const button=$("raiseHand");
    if(button){
      button.disabled=Boolean(own);
      button.textContent=own?"Jari sudah diacungkan":"Acungkan Jari";
    }
    $("handPlayerStatus").textContent=own?
      ({queued:"Kamu masuk antrean.",selected:"Giliranmu! Jawab secara lisan dan bersiap menirukan gaya.",judged:"Nilai sudah dicatat Host."}[own.state]):
      "Tekan tombol untuk meminta giliran.";
    $("scoreDisplay").textContent=snapshot.you?snapshot.you.score:0;
    renderLiveLeaderboard("gameLeaderboard",snapshot.participants,null,snapshot.you&&snapshot.you.name||player);
  }
  $("judgeCorrect").onclick=()=>{
    const input=$("performanceScore"), value=Number(input.value);
    if(!input.reportValidity()||!Number.isInteger(value)||value<0||value>100)return;
    runHandAction("judge",{p_hand_id:selectedHand,p_correct:true,p_performance:value});
  };
  $("judgeWrong").onclick=()=>runHandAction("judge",{p_hand_id:selectedHand,p_correct:false,p_performance:0});
  function renderProjector(snapshot){
    document.body.classList.add("oral-mode");
    ensureScreen("projector");
    const question=snapshot.question;
    $("projectorRoomCode").textContent="ROOM "+remote.roomCode;
    $("projectorQuestionNumber").textContent=question?"SOAL "+(snapshot.question_index+1)+" / "+snapshot.question_count:"";
    $("projectorQuestion").textContent=snapshot.status==="finished"?"Permainan selesai!":
      question?question.question:"Menunggu peserta...";
    const projectorImage=snapshot.status==="revealed"&&question?question.fullImage:question&&question.croppedImage;
    $("projectorFace").hidden=!projectorImage;
    if(projectorImage){
      $("projectorFace").src=projectorImage;
      $("projectorFace").alt=snapshot.status==="revealed"?"Foto wajah jawaban benar":"Potongan wajah soal";
    }
    $("projectorAnswer").hidden=snapshot.status!=="revealed";
    $("projectorAnswer").textContent=snapshot.status==="revealed"&&question?"Jawaban benar: "+question.answer:"";
    $("projectorProgress").textContent=snapshot.participants.length+" peserta";
    renderHandHost(snapshot);
    $("revealSharedAnswer").hidden=snapshot.status!=="playing";
    $("nextSharedQuestion").hidden=snapshot.status!=="revealed";
    if(snapshot.status==="playing"||snapshot.status==="revealed"||snapshot.status==="finished"){
      renderLiveLeaderboard("projectorLeaderboard",snapshot.participants,"","");
    }else{
      $("projectorLeaderboard").innerHTML="";
    }
    if(snapshot.status==="revealed"){
      const revealKey=remote.roomCode+":"+snapshot.question_index;
      if(remote.soundRevealKey!==revealKey){
        remote.soundRevealKey=revealKey;
      if(memeScenes().reveal)playMemeAudio(pickAudioMeme(remote.memes||state.memes));
      }
    }else if(snapshot.status==="playing")remote.soundRevealKey="";
    $("projectorStatus").textContent=remote.error;
    updateRemoteTimer();
  }
  function renderPlayer(snapshot){
    document.body.classList.add("oral-mode");
    if(snapshot.status==="waiting"||snapshot.status==="closed"){
      renderLobby(snapshot);
      if(snapshot.status==="closed")$("lobbyHeading").textContent="Room sudah ditutup";
      return;
    }
    const question=snapshot.question;
    if(snapshot.status==="playing"){
      renderHandPlayer(snapshot);
      return;
      const hasAnswered=Boolean(snapshot.own_answer)||remote.submittedIndex===snapshot.question_index;
      if(hasAnswered){
        ensureScreen("answerWait");
        $("waitingPlayerName").textContent=snapshot.you?snapshot.you.name:player;
        $("waitingPlayerScore").textContent=snapshot.you?snapshot.you.score:score;
        renderLiveLeaderboard("answerWaitLeaderboard",snapshot.participants,null,snapshot.you&&snapshot.you.name||player);
        $("answerWaitStatus").textContent=remote.error;
      }else{
        ensureScreen("game");
        const key=remote.roomCode+":"+snapshot.question_index;
        if(remote.lastQuestion!==key){
          remote.lastQuestion=key;
          renderStickers("question");
          $("questionNumber").textContent="SOAL "+(snapshot.question_index+1)+" / "+snapshot.question_count;
          $("playerNameDisplay").textContent=snapshot.you?snapshot.you.name:player;
          $("playerAvatar").replaceChildren(createCharacterAvatar(snapshot.you&&snapshot.you.character_id));
          $("facePartDisplay").textContent=question.part||"";
          $("questionDisplay").textContent=question.question;
          const questionImage=question.croppedImage||"";
          $("croppedFace").parentElement.hidden=!questionImage;
          $("participantImageNotice").hidden=Boolean(questionImage);
          $("croppedFace").src=questionImage;
          $("playerGameStatus").textContent="";
          const grid=$("answerGrid");grid.innerHTML="";
          (question.choices||[]).forEach((choice,i)=>{
            const button=document.createElement("button");button.className="answer-btn";button.type="button";
            button.textContent=["A. ","B. ","C. ","D. "][i]+choice;
            button.onclick=()=>submitRemoteAnswer(choice,snapshot.question_index);
            grid.append(button);
          });
        }
        $("scoreDisplay").textContent=snapshot.you?snapshot.you.score:0;
        renderLiveLeaderboard("gameLeaderboard",snapshot.participants,null,snapshot.you&&snapshot.you.name||player);
        $("timerText").textContent=question.timer+" detik";
        $("playerGameStatus").textContent=remote.error;
      }
      updateRemoteTimer();
      return;
    }
    if(snapshot.status==="revealed"){
      const own=snapshot.own_answer;
      const isCorrect=Boolean(own&&own.correct);
      const outcome=!own?"timeout":isCorrect?"correct":"wrong";
      ensureScreen("reveal",outcome);
      const revealKey=remote.roomCode+":"+snapshot.question_index;
      if(remote.revealKey!==revealKey){
        remote.revealKey=revealKey;
        const meme=memeScenes().reveal?pickOutcomeMeme(outcome):null;
        if(meme)playMemeAudio(meme);
        $("correctAnswerLine").hidden=true;
        $("correctAnswerDisplay").textContent="";
        $("fullFace").hidden=Boolean(!meme);
        $("fullFace").alt=meme?"Meme untuk hasil jawaban pemain":"";
        if(meme)$("fullFace").src=meme.data;
        $("playerMemeFallback").hidden=Boolean(meme);
        $("playerMemeFallbackText").textContent="Host belum mengunggah meme untuk "+(outcome==="correct"?"jawaban benar":outcome==="wrong"?"jawaban salah":"waktu habis")+".";
      }
      $("resultStatus").textContent=!own?"TANPA GILIRAN":isCorrect?"BENAR!":"KURANG TEPAT";
      $("resultStatus").classList.toggle("bad",!isCorrect);
      $("revealTitle").textContent=!own?"Soal selesai.":isCorrect?"Jawaban kamu tepat!":"Belum tepat, tetap semangat!";
      $("earnedScore").textContent=own?own.points:0;
      $("scoreDisplay").textContent=snapshot.you?snapshot.you.score:0;
      renderLiveLeaderboard("revealLeaderboard",snapshot.participants,null,snapshot.you&&snapshot.you.name||player);
      showAnswerCharacterReaction(isCorrect,remote.roomCode+":"+snapshot.question_index,
        snapshot.you&&snapshot.you.character_id||selectedCharacterId);
      $("nextQuestion").hidden=true;
      $("nextQuestion").disabled=true;
      return;
    }
    if(snapshot.status==="finished"){
      ensureScreen("result");
      const you=snapshot.you||{score:0,correct:0,wrong:0,name:player};
      $("resultPlayer").textContent=you.name;
      $("finalScore").textContent=you.score;
      $("correctCount").textContent=you.correct;
      $("wrongCount").textContent=you.wrong;
      $("accuracy").textContent=Math.round(you.correct/Math.max(1,snapshot.question_count)*100)+"%";
      $("playAgain").hidden=true;
      $("backHome").textContent="Keluar Room";
    }
  }
  function renderRemote(snapshot){
    if(remote.role==="host"){
      if(snapshot.status==="waiting"||(remote.minimized&&snapshot.status!=="finished")){
        renderLobby(snapshot);
      }else renderProjector(snapshot);
    }else renderPlayer(snapshot);
  }
  async function refreshRemote(){
    if(!remote.role||remote.busy)return;
    remote.busy=true;
    try{
      const previous=remote.snapshot;
      let snapshot=await supabaseRpc("quiz_room_snapshot",{
        p_room_code:remote.roomCode,
        p_client_id:remote.role==="player"?remote.playerId:null,
        p_host_token:remote.role==="host"?remote.hostToken:null,
        p_cached_question_index:previous?previous.question_index:null,
        p_cached_status:previous?previous.status:null
      });
      function restoreImages(next,prior){
        if(!next.question||!prior||!prior.question||next.question_index!==prior.question_index)return;
        if(!("croppedImage" in next.question)&&prior.question.croppedImage)
          next.question.croppedImage=prior.question.croppedImage;
        if(remote.role==="host"&&next.status==="revealed"&&prior.status==="revealed"&&
          !("fullImage" in next.question)&&prior.question.fullImage)
          next.question.fullImage=prior.question.fullImage;
      }
      restoreImages(snapshot,previous);
      if(snapshot.server_now)remote.clockOffset=Date.parse(snapshot.server_now)-Date.now();
      if(snapshot.status==="playing"||snapshot.status==="revealed"||snapshot.status==="finished"){
        const round=await roundRpc("state",{},roundAssetKey);
        if(round.phase==="LOBBY")throw new Error("Room memakai versi lama. Buat lobby baru.");
        if(round.image){roundImage=round.image;roundAssetKey=round.imageKey;}
        else if(round.imageKey!==roundAssetKey)roundImage="";
        const wrongCount=round.queue.filter(h=>h.status==="wrong").length;
        const effectKey=round.round+":"+round.phase+":"+wrongCount;
        if(effectKey!==roundPhaseKey){
          roundPhaseKey=effectKey;
          const outcome=round.phase==="IMPERSONATE"?"correct":wrongCount&&["GUESSING","BUZZ_OPEN"].includes(round.phase)?"wrong":null;
          roundMeme=outcome&&memeScenes().reveal?pickOutcomeMeme(outcome):null;
          if(roundMeme){
            playMemeAudio(roundMeme);
          }
        }
        ensureScreen("challenge");
        window.FrogsRoundUI.render(round,{
          image:roundImage,avatar:id=>createCharacterAvatar(id,true),act:async(action,args={})=>{
            try{await roundRpc(action,args);window.FrogsRealtime.notify();await refreshRemote();}
            catch(err){$("roundError").textContent=err.message;}
          },leave:leaveRemoteRoom,
          meme:roundMeme
        });
        remote.snapshot=snapshot;
        return;
      }
      remote.snapshot=snapshot;
      remote.error="";
      renderRemote(snapshot);
    }catch(err){setRemoteStatus(err.message);}
    finally{remote.busy=false;}
  }
  function roundRpc(action,args={},assetKey=null){
    return supabaseRpc("frogs_round_action",{
      p_room_code:remote.roomCode,p_action:action,
      p_player_id:remote.role==="player"?remote.playerId:null,
      p_host_token:remote.role==="host"?remote.hostToken:null,
      p_args:args,p_asset_key:assetKey||null
    });
  }
  function startRemotePolling(){
    stopRemotePolling();
    window.FrogsRealtime.start({
      url:SUPABASE_CONFIG.url,key:SUPABASE_CONFIG.anonKey,room:remote.roomCode,
      refresh:()=>refreshRemote(),
      status:connected=>{
        const el=$("roundConnection");
        if(el)el.textContent=connected?"Terhubung":"Menyambung ulang · sinkronisasi berkala aktif";
      }
    });
    remote.pollId=setInterval(refreshRemote,2000);
    remote.timerId=setInterval(updateRemoteTimer,100);
    refreshRemote();
  }
  function stopRemotePolling(){
    window.FrogsRealtime.stop();
    if(remote.pollId!==null)clearInterval(remote.pollId);
    if(remote.timerId!==null)clearInterval(remote.timerId);
    remote.pollId=null;remote.timerId=null;remote.busy=false;
  }
  function updateRemoteTimer(){
    // Oral rounds are controlled by the Host without a countdown.
    if(remote.role)return;
    const snapshot=remote.snapshot;
    if(!snapshot||snapshot.status!=="playing"||!snapshot.deadline)return;
    const question=snapshot.question;
    const total=Math.max(1,Number(question&&question.timer)||15);
    const remaining=Math.max(0,(Date.parse(snapshot.deadline)-(Date.now()+remote.clockOffset))/1000);
    const percent=Math.max(0,Math.min(100,remaining/total*100));
    if(remote.role==="host")$("projectorTimerBar").style.width=percent+"%";
    else if(document.querySelector("#gameScreen.active")){
      $("timerText").textContent=Math.ceil(remaining)+" detik";
      $("timerBar").style.width=percent+"%";
      if(remaining===0&&remote.submittedIndex!==snapshot.question_index)submitRemoteAnswer(null,snapshot.question_index);
    }
  }
  async function submitRemoteAnswer(choice,index){
    if(remote.submitting||remote.submittedIndex===index)return;
    remote.submitting=true;remote.submittedIndex=index;
    $("answerGrid").querySelectorAll("button").forEach(button=>button.disabled=true);
    ensureScreen("answerWait");
    $("waitingPlayerName").textContent=player;
    try{
      await supabaseRpc("submit_quiz_answer",{
        p_room_code:remote.roomCode,p_player_id:remote.playerId,
        p_question_index:index,p_choice:choice
      });
      sound("correct");
      await refreshRemote();
    }catch(err){
      remote.submittedIndex=-1;
      $("answerWaitStatus").textContent=err.message;
      if(remote.snapshot&&remote.snapshot.status==="playing"&&Date.parse(remote.snapshot.deadline)>Date.now()+remote.clockOffset){
        remote.submitting=false;
        renderPlayer(remote.snapshot);
        $("answerGrid").querySelectorAll("button").forEach(button=>button.disabled=false);
      }
    }finally{remote.submitting=false;}
  }
  async function createSharedRoom(){
    if(!hasSupabaseConfig()){$("sharedRoomMessage").textContent="Isi URL dan anon key Supabase di supabase-config.js, lalu jalankan supabase-setup.sql.";return;}
    if(pendingMemeAudioUploads){$("sharedRoomMessage").textContent="Tunggu sampai unggahan suara meme selesai sebelum membuat lobby.";return;}
    const code=$("hostRoomInput").value.trim().toUpperCase();
    if(!/^[A-Z0-9]{4,12}$/.test(code)){$("sharedRoomMessage").textContent="Kode room harus 4-12 karakter huruf atau angka.";return;}
    if(!state.questions.length){$("sharedRoomMessage").textContent="Tambahkan minimal satu soal sebelum membuat lobby.";return;}
    if(state.memes.length&&new Blob([JSON.stringify(state.memes)]).size>MAX_SHARED_MEME_BYTES){
      $("sharedRoomMessage").textContent="Koleksi meme dan audio melebihi batas room 5 MB. Hapus beberapa suara/meme atau gunakan file audio lebih kecil.";
      return;
    }
    const button=$("createSharedRoom");button.disabled=true;
    let token="",roomCreated=false;
    try{
      token=makeHostToken();
      await supabaseRpc("create_quiz_room",{
        p_room_code:code,p_host_token:token,p_questions:state.questions,
        p_show_question_image:$("showParticipantQuestionImage").checked
      });
      roomCreated=true;
      await supabaseRpc("set_quiz_room_scenes",{p_room_code:code,p_host_token:token,p_scenes:state.memeScenes});
      if(state.memes.length)await supabaseRpc("set_quiz_room_memes",{
        p_room_code:code,p_host_token:token,p_memes:state.memes
      });
      sessionStorage.setItem("tebakWajahHost:"+code,token);
      sessionStorage.setItem("tebakWajahActiveHost",code);
      remote.role="host";remote.roomCode=code;remote.playerId="";remote.hostToken=token;
        remote.memes=state.memes;remote.lastQuestion=-1;remote.revealKey="";remote.soundRevealKey="";remote.minimized=false;remote.chatKey="";remote.reactionKey="";remote.error="";
      state.roomCode=code;persist($("roomMessage"));
      $("sharedRoomCode").textContent=code;
      const share=new URL(window.location.href);share.searchParams.set("room",code);
      $("sharedRoomLink").value=share.protocol==="file:"?"Buka dengan Live Server untuk membuat tautan yang bisa dibagikan.":share.href;
      $("sharedRoomInfo").hidden=false;
      $("sharedRoomMessage").textContent="Lobby dibuat. Bagikan kode atau tautan kepada peserta.";
      showScreen("lobby");startRemotePolling();
    }catch(err){
      let message=err.message;
      if(roomCreated){
        try{await supabaseRpc("close_quiz_room",{p_room_code:code,p_host_token:token});}
        catch(cleanupError){
          try{sessionStorage.setItem("tebakWajahHost:"+code,token);}
          catch(storageError){console.error("Token Host tidak dapat disimpan setelah pembersihan room gagal.",storageError);}
          message+=" Room juga gagal dibersihkan: "+cleanupError.message;
        }
      }
      $("sharedRoomMessage").textContent=message;
    }
    finally{button.disabled=false;}
  }
  async function joinRemoteRoom(code,name,characterId){
    const idKey="tebakWajahPlayer:"+code;
    let id="";
    try{id=sessionStorage.getItem(idKey)||localStorage.getItem(idKey)||"";}catch(err){}
    if(!id)id=createId();
    try{sessionStorage.setItem(idKey,id);localStorage.setItem(idKey,id);}catch(err){}
    try{
      await supabaseRpc("join_quiz_room",{p_room_code:code,p_player_id:id,p_player_name:name,p_character_id:characterId});
    }catch(joinError){
      try{
        await supabaseRpc("join_quiz_room",{p_room_code:code,p_player_id:id,p_player_name:name});
      }catch(oldJoinError){
      let snapshot;
        try{snapshot=await supabaseRpc("quiz_room_snapshot",{p_room_code:code,p_client_id:id,p_host_token:null});}
        catch(err){throw joinError;}
      if(!snapshot.you)throw joinError;
      }
    }
    const sharedMemes=await supabaseRpc("quiz_room_memes",{
      p_room_code:code,p_client_id:id,p_host_token:null
    });
    if(!Array.isArray(sharedMemes))throw new Error("Data meme room tidak valid.");
    remote.role="player";remote.roomCode=code;remote.playerId=id;remote.hostToken="";
    remote.memes=sharedMemes;remote.lastQuestion=-1;remote.revealKey="";remote.submittedIndex=-1;remote.minimized=false;remote.chatKey="";remote.reactionKey="";remote.error="";
    try{localStorage.setItem("frogsActivePlayer",JSON.stringify({code,name,characterId}));}catch(err){}
    showScreen("lobby");startRemotePolling();
  }
  async function leaveRemoteRoom(){
    const role=remote.role,code=remote.roomCode,token=remote.hostToken,id=remote.playerId;
    stopRemotePolling();
    window.FrogsRoundUI.stop();
    roundAssetKey="";roundImage="";roundPhaseKey="";
    let exitError="";
    try{
      if(role==="host")await supabaseRpc("close_quiz_room",{p_room_code:code,p_host_token:token});
      else if(role==="player")await supabaseRpc("leave_quiz_room",{p_room_code:code,p_player_id:id});
    }catch(err){exitError=err.message;console.warn("Room tidak dapat ditutup atau ditinggalkan di server.",err);}
    if(role==="host")try{sessionStorage.removeItem("tebakWajahHost:"+code);sessionStorage.removeItem("tebakWajahActiveHost");}catch(err){}
    if(role==="player")try{
      localStorage.removeItem("frogsActivePlayer");
      localStorage.removeItem("tebakWajahPlayer:"+code);
      sessionStorage.removeItem("tebakWajahPlayer:"+code);
    }catch(err){}
    remote.role="";remote.roomCode="";remote.playerId="";remote.hostToken="";remote.memes=null;
    remote.snapshot=null;remote.lastQuestion=-1;remote.revealKey="";remote.submittedIndex=-1;remote.minimized=false;remote.chatKey="";remote.reactionKey="";remote.error="";
    showScreen("home");
    if(exitError)$("joinError").textContent="Koneksi room terputus; server belum menerima permintaan keluar: "+exitError;
  }
  async function hostAction(name){
    const buttons=[$("startSharedGame"),$("revealSharedAnswer"),$("nextSharedQuestion"),$("closeSharedRoom")];
    buttons.forEach(button=>button.disabled=true);
    try{
      if(name==="start"){
        if(!$("roundDuration").reportValidity()||!$("tieQuestion").reportValidity())return;
        await roundRpc("start",{mode:$("roundMode").value,cooldown:$("roundCooldown").checked,
          rebuzz:$("roundRebuzz").checked,
          auto:$("roundAuto").checked,duration:Number($("roundDuration").value),
          ...($("tieQuestion").value?{tieIndex:Number($("tieQuestion").value)-1}:{})});
      }
      else if(name==="reveal")await handAction("finish");
      else if(name==="next")await roundRpc("next");
      else await leaveRemoteRoom();
      if(remote.role){window.FrogsRealtime.notify();await refreshRemote();}
    }catch(err){setRemoteStatus(err.message);}
    finally{buttons.forEach(button=>button.disabled=false);}
  }

  $("joinForm").addEventListener("submit",e=>{
    e.preventDefault();
    const code=$("roomInput").value.trim().toUpperCase();player=$("playerInput").value.trim();
    if(!player){$("joinError").textContent="Masukkan nama pemain terlebih dahulu.";return;}
    $("joinError").textContent="";
    if(hasSupabaseConfig()){renderCharacterGrid();showScreen("character");return;}
    if(code!==state.roomCode.toUpperCase()){$("joinError").textContent="Kode room tidak cocok. Periksa kode dari Host.";sound("wrong");return;}
    if(!state.questions.length){$("joinError").textContent="Belum ada soal yang tersedia.";return;}
    renderCharacterGrid();showScreen("character");
  });
  $("characterBack").onclick=()=>showScreen("home");
  $("joinCharacterGame").onclick=async()=>{
    if(!selectedCharacterId){$("characterError").textContent="Pilih satu karakter terlebih dahulu.";return;}
    const code=$("roomInput").value.trim().toUpperCase();
    $("joinCharacterGame").disabled=true;
    if(hasSupabaseConfig()){
      try{await joinRemoteRoom(code,player,selectedCharacterId);}
      catch(err){$("characterError").textContent=err.message;}
      finally{$("joinCharacterGame").disabled=false;}
      return;
    }
    $("joinCharacterGame").disabled=false;
    startGame();
  };
  function startGame(){currentIndex=0;score=0;correct=0;wrong=0;streak=0;$("nextQuestion").hidden=false;$("nextQuestion").disabled=false;$("playAgain").hidden=false;$("backHome").textContent="Kembali ke Home";$("playerNameDisplay").textContent=player;showQuestion();}
  function showQuestion(){
    clearTimer();if(currentIndex>=state.questions.length){showResults();return;}
    showScreen("game");
    document.body.classList.add("oral-mode");
    answered=false;const q=state.questions[currentIndex];
    $("questionNumber").textContent=`SOAL ${currentIndex+1}/${state.questions.length}`;$("scoreDisplay").textContent=score;$("facePartDisplay").textContent=q.part;$("questionDisplay").textContent=q.question;$("croppedFace").src=q.croppedImage;
    $("playerAvatar").replaceChildren(createCharacterAvatar(selectedCharacterId));
    const grid=$("answerGrid");grid.replaceChildren();
    $("croppedFace").parentElement.hidden=false;
    $("participantImageNotice").hidden=true;
    $("handPlayerStatus").textContent="Mode latihan lokal: jawab secara lisan, lalu buka jawaban untuk menilai.";
    const reveal=document.createElement("button");reveal.type="button";reveal.className="btn primary full";
    reveal.textContent="Buka Jawaban";
    reveal.onclick=()=>{
      grid.replaceChildren();
      const answer=document.createElement("p");answer.textContent="Jawaban: "+q.answer;grid.append(answer);
      const scoreInput=document.createElement("input");scoreInput.type="number";scoreInput.min="0";scoreInput.max="100";scoreInput.value="0";
      scoreInput.setAttribute("aria-label","Nilai impersonasi 0 sampai 100");
      const label=document.createElement("label");label.textContent="Nilai impersonasi (0–100)";label.append(scoreInput);grid.append(label);
      for(const correctAnswer of [true,false]){
        const b=document.createElement("button");b.type="button";b.className="btn secondary";
        b.textContent=correctAnswer?"Benar":"Salah";
        b.onclick=()=>{
          if(correctAnswer&&(!scoreInput.reportValidity()||!Number.isInteger(Number(scoreInput.value))))return;
          localPerformance=correctAnswer?Number(scoreInput.value):0;
          submitAnswer(correctAnswer?q.answer:"__incorrect__");
        };
        grid.append(b);
      }
    };
    grid.append(reveal);
    renderLiveLeaderboard("gameLeaderboard",[ {id:"local",name:player,score,correct,character_id:selectedCharacterId}],"local",player);
    renderStickers("question");
  }
  function startTimer(seconds){
    clearTimer();totalTime=Number(seconds);
    if(!Number.isFinite(totalTime)||totalTime<=0)totalTime=15;
    timeLeft=totalTime;timerEnd=Date.now()+totalTime*1000;
    $("timerText").textContent=Math.ceil(timeLeft)+" detik";$("timerBar").style.width="100%";
    timerId=setInterval(()=>{timeLeft=Math.max(0,(timerEnd-Date.now())/1000);$("timerText").textContent=Math.ceil(timeLeft)+" detik";$("timerBar").style.width=(timeLeft/totalTime*100)+"%";if(timeLeft<=0){clearTimer();submitAnswer(null);}},100);
  }
  function clearTimer(){if(timerId!==null){clearInterval(timerId);timerId=null;}}
  function stopCharacterReaction(){
    if(reactionFrame)cancelAnimationFrame(reactionFrame);
    reactionFrame=0;
    reactionKey="";
  }
  function showAnswerCharacterReaction(isCorrect,key="local:"+currentIndex,characterId=selectedCharacterId){
    const reaction=$("answerCharacterReaction");
    if(!reaction||reactionKey===key)return;
    stopCharacterReaction();
    reactionKey=key;
    reaction.innerHTML="";
    reaction.className="answer-character-reaction "+(isCorrect?"correct":"wrong");
    const avatar=createCharacterAvatar(characterId,true);
    reaction.append(avatar);
    const message=document.createElement("strong");
    message.className="reaction-message";
    message.textContent=isCorrect?"Mantap!":"Coba lagi!";
    reaction.append(message);
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if(isCorrect&&!reduced){
      const colors=["#536dfe","#f2a94b","#25b99a","#e8799a","#ffd166"];
      for(let i=0;i<18;i++){
        const confetti=document.createElement("span");
        confetti.className="confetti";
        confetti.style.left=(10+Math.random()*80)+"%";
        confetti.style.top=(Math.random()*20)+"%";
        confetti.style.background=colors[i%colors.length];
        confetti.style.animationDelay=(Math.random()*0.25)+"s";
        reaction.append(confetti);
      }
    }
    const canvas=avatar.querySelector(".avatar-model");
    if(!canvas||!window.TebakAvatars3D||reduced)return;
    const duration=isCorrect?1550:1250;
    let start=null, lastDraw=-Infinity;
    const animate=now=>{
      if(!canvas.isConnected||reactionKey!==key){reactionFrame=0;return;}
      if(start===null)start=now;
      const t=Math.min(1,(now-start)/duration);
      if(now-lastDraw>=40||t===1){
        const envelope=Math.sin(Math.PI*t);
        const blink=Math.max(0,1-Math.abs(t-.78)/.045);
        const bounce=Math.abs(Math.sin(t*Math.PI*2.5));
        const pose=isCorrect?{
          mood:"correct",lift:.10*bounce*envelope,arms:.92*envelope,
          headRoll:.24*Math.sin(t*Math.PI*4)*envelope,
          headYaw:.18*Math.sin(t*Math.PI*3)*envelope,
          headPitch:-.10*envelope,eyeOpen:1-.90*blink
        }:{
          mood:"wrong",lift:0,arms:-.18*envelope,
          headYaw:.72*Math.sin(t*Math.PI*6)*(1-t),
          headRoll:.18*Math.sin(t*Math.PI*4)*envelope,
          headPitch:.18*envelope,eyeOpen:1-.90*blink
        };
        window.TebakAvatars3D.render(canvas,characterId,0,false,pose);
        lastDraw=now;
      }
      if(t<1)reactionFrame=requestAnimationFrame(animate);
      else reactionFrame=0;
    };
    reactionFrame=requestAnimationFrame(animate);
  }
  function submitAnswer(answer){if(answered)return;answered=true;clearTimer();$("answerGrid").querySelectorAll("button").forEach(button=>button.disabled=true);const q=state.questions[currentIndex];const isCorrect=answer===q.answer;let earned=0;if(isCorrect){correct++;streak++;earned=100+localPerformance;score+=earned;sound("correct");}else{wrong++;streak=0;sound("wrong");}
    $("correctAnswerLine").hidden=false;$("correctAnswerDisplay").textContent=q.answer;$("fullFace").hidden=false;$("fullFace").alt="Foto wajah asli";$("fullFace").src=q.fullImage;$("playerMemeFallback").hidden=true;$("resultStatus").textContent=answer===null?"WAKTU HABIS":isCorrect?"BENAR!":"KURANG TEPAT";$("resultStatus").classList.toggle("bad",!isCorrect);$("revealTitle").textContent=answer===null?"Waktu kamu sudah habis!":isCorrect?"Jawaban kamu tepat!":"Belum tepat, tetap semangat!";$("earnedScore").textContent=earned;$("scoreDisplay").textContent=score;
    renderLiveLeaderboard("revealLeaderboard",[ {id:"local",name:player,score,correct,character_id:selectedCharacterId}],"local",player);
    showAnswerCharacterReaction(isCorrect);
    showScreen("reveal",answer===null?"timeout":isCorrect?"correct":"wrong");
  }
  function showResults(){clearTimer();$("resultPlayer").textContent=player;$("finalScore").textContent=score;$("correctCount").textContent=correct;$("wrongCount").textContent=wrong;$("accuracy").textContent=Math.round(correct/Math.max(1,state.questions.length)*100)+"%";showScreen("result");}
  $("nextQuestion").onclick=()=>{currentIndex++;showQuestion();};$("exitGame").onclick=()=>{if(remote.role){leaveRemoteRoom();return;}clearTimer();showScreen("home");$("roomInput").value=state.roomCode;};$("playAgain").onclick=()=>startGame();$("backHome").onclick=()=>{if(remote.role){leaveRemoteRoom();return;}showScreen("home");$("roomInput").value=state.roomCode;};
  $("openHost").onclick=()=>{ $("hostRoomInput").value=state.roomCode;$("showParticipantQuestionImage").checked=state.showParticipantQuestionImage;renderMemes();renderQuestionList();$("memeHome").checked=state.memeScenes.home;$("memeQuestion").checked=state.memeScenes.question;$("memeReveal").checked=state.memeScenes.reveal;showScreen("host");};
  $("showParticipantQuestionImage").onchange=e=>{
    const previous=state.showParticipantQuestionImage;
    state.showParticipantQuestionImage=e.target.checked;
    if(!persist($("sharedRoomMessage"))){state.showParticipantQuestionImage=previous;e.target.checked=previous;}
    else $("sharedRoomMessage").textContent="Pengaturan tampilan foto peserta disimpan.";
  };
  $("hostBack").onclick=()=>{showScreen("home");$("roomInput").value=state.roomCode;};
  $("randomRoom").onclick=()=>{$("hostRoomInput").value=randomCode();$("roomMessage").textContent="Kode acak dibuat. Klik Simpan Kode untuk mengaktifkannya.";sound("click");};
  $("saveRoom").onclick=()=>{const v=$("hostRoomInput").value.trim().toUpperCase();if(!v){$("roomMessage").textContent="Kode room tidak boleh kosong.";return;}const previous=state.roomCode;state.roomCode=v;if(persist($("roomMessage"))){$("roomInput").value=v;$("roomMessage").textContent="Kode room berhasil disimpan: "+v;sound("correct");}else{state.roomCode=previous;$("hostRoomInput").value=previous;}};
  $("questionForm").addEventListener("submit",e=>{
    e.preventDefault();
    if(!sourceImage||!sourceData){$("hostMessage").textContent="Upload foto wajah terlebih dahulu.";return;}
    const q={id:createId(),question:$("questionText").value.trim(),part:$("facePart").value.trim().toUpperCase(),answer:$("correctAnswer").value.trim(),division:$("targetDivision").value.trim(),wrong:["","",""],timer:15,fullImage:sourceData,croppedImage:previewCanvas.toDataURL("image/jpeg",.78)};
    const choices=[q.answer,...q.wrong].map(a=>a.toLocaleLowerCase());
    if(!q.answer){$("hostMessage").textContent="Isi nama target terlebih dahulu.";return;}
    state.questions.push(q);
    if(persist($("hostMessage"))){$("hostMessage").textContent="Soal berhasil disimpan!";$("questionForm").reset();sourceImage=null;sourceData="";questionUpload.value="";questionFileName.textContent="Belum ada foto dipilih";saveQuestionButton.disabled=true;drawCrop();renderQuestionList();sound("correct");}
    else state.questions.pop();
  });
  $("createSharedRoom").onclick=createSharedRoom;
  $("startSharedGame").onclick=()=>hostAction("start");
  $("revealSharedAnswer").onclick=()=>hostAction("reveal");
  $("nextSharedQuestion").onclick=()=>hostAction("next");
  $("closeSharedRoom").onclick=()=>hostAction("close");
  $("projectorBack").onclick=()=>{remote.minimized=true;if(remote.snapshot)renderLobby(remote.snapshot);};
  $("hostOpenProjector").onclick=()=>{remote.minimized=false;if(remote.snapshot)renderProjector(remote.snapshot);};
  $("leaveRoom").onclick=leaveRemoteRoom;
  $("chatForm").addEventListener("submit",async e=>{
    e.preventDefault();const input=$("chatInput"),message=input.value.trim();
    if(!message)return;
    try{await supabaseRpc("send_quiz_chat",{p_room_code:remote.roomCode,p_player_id:remote.playerId,p_message:message});input.value="";$("lobbyStatus").textContent="";}
    catch(err){setRemoteStatus(err.message);}
  });
  document.querySelectorAll(".reaction-btn").forEach(button=>button.onclick=async()=>{
    try{await supabaseRpc("send_quiz_reaction",{p_room_code:remote.roomCode,p_player_id:remote.playerId,p_reaction:button.dataset.reaction});}
    catch(err){setRemoteStatus(err.message);}
  });
  async function copyRoomLink(link, messageTarget){
    if(!link.value)return;
    try{await navigator.clipboard.writeText(link.value);messageTarget.textContent="Tautan room berhasil disalin.";}
    catch(err){link.focus();link.select();messageTarget.textContent="Tautan dipilih. Salin dengan Ctrl+C.";}
  }
  $("copyRoomLink").onclick=()=>copyRoomLink($("sharedRoomLink"),$("sharedRoomMessage"));
  $("copyLobbyLink").onclick=()=>copyRoomLink($("lobbyShareLink"),$("lobbyStatus"));
  $("themeToggle").onclick=toggleTheme;
  $("soundToggle").onclick=()=>{muted=!muted;if(muted)stopMemeAudio();$("soundToggle").querySelector(".toggle-icon").textContent=muted?"🔇":"🔊";$("soundToggle").querySelector(".toggle-label").textContent=muted?"Suara OFF":"Suara ON";$("soundToggle").setAttribute("aria-label",muted?"Nyalakan suara":"Matikan suara");if(!muted)sound("click");};
  $("toggleGameLeaderboard").onclick=()=>{
    const board=$("gameLeaderboard");
    const open=!board.classList.contains("is-open");
    board.classList.toggle("is-open",open);
    $("toggleGameLeaderboard").setAttribute("aria-expanded",String(open));
  };
  try{
    const savedCharacterId=localStorage.getItem(CHARACTER_KEY);
    if(CHARACTERS.some(character=>character.id===savedCharacterId))selectedCharacterId=savedCharacterId;
  }catch(err){}
  initTheme();
  const requestedRoom=new URLSearchParams(window.location.search).get("room");
  $("roomInput").value=requestedRoom?requestedRoom.toUpperCase():state.roomCode;
  $("backendNotice").textContent=hasSupabaseConfig()?"Multiplayer siap. Masukkan kode room dari Host.":"Mode multiplayer memerlukan URL dan anon key Supabase; demo lokal tetap bisa dimainkan.";
  if(!hasSupabaseConfig())$("sharedRoomMessage").textContent="Konfigurasikan URL dan anon key Supabase untuk membuat lobby lintas perangkat.";
  renderStickers("home");renderQuestionList();renderMemes();drawCrop();
  async function restoreHostSession(){
    if(!hasSupabaseConfig())return;
    let code,token;
    try{
      code=sessionStorage.getItem("tebakWajahActiveHost");
      token=code&&sessionStorage.getItem("tebakWajahHost:"+code);
    }catch(err){return;}
    if(!code||!token)return;
    try{
      const snapshot=await supabaseRpc("quiz_room_snapshot",{p_room_code:code,p_client_id:null,p_host_token:token});
      if(snapshot.status==="closed"){
        sessionStorage.removeItem("tebakWajahActiveHost");
        sessionStorage.removeItem("tebakWajahHost:"+code);
        return;
      }
      const memes=await supabaseRpc("quiz_room_memes",{p_room_code:code,p_client_id:null,p_host_token:token});
      remote.role="host";remote.roomCode=code;remote.hostToken=token;remote.memes=memes;
      remote.snapshot=snapshot;remote.clockOffset=Date.parse(snapshot.server_now)-Date.now();
      showScreen(snapshot.status==="waiting"?"lobby":"projector");
      startRemotePolling();
    }catch(err){
      // Keep the token on network failure so a later refresh can retry.
      $("joinError").textContent="Sesi Host belum dapat dipulihkan: "+err.message;
    }
  }
  restoreHostSession();
  async function restorePlayerSession(){
    if(!hasSupabaseConfig())return;
    try{
      if(sessionStorage.getItem("tebakWajahActiveHost"))return;
      const saved=JSON.parse(localStorage.getItem("frogsActivePlayer")||"null");
      if(!saved||!saved.code||!saved.name||requestedRoom&&requestedRoom.toUpperCase()!==saved.code)return;
      player=saved.name;selectedCharacterId=saved.characterId||selectedCharacterId;
      await joinRemoteRoom(saved.code,player,selectedCharacterId);
    }catch(err){console.warn("Sesi peserta belum dapat dipulihkan.",err);}
  }
  restorePlayerSession();
})();
