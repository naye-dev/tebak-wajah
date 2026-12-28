(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = "tebakWajahData_v1";
  const THEME_KEY = "tebakWajahTheme_v1";
  const SUPABASE_CONFIG = window.TEBAK_WAJAH_SUPABASE || {};
  const MAX_MEME_AUDIO_BYTES = 250 * 1024;
  const MAX_MEME_AUDIO_SECONDS = 8;
  const MAX_SHARED_MEME_BYTES = 5000000;
  const performancePrompts = {
    bebas:"Peragakan gaya khas rekan ini, lalu tebak namanya.",
    sapaan:"Peragakan gaya rekan ini saat menyapa, lalu tebak namanya.",
    briefing:"Peragakan gaya rekan ini saat membuka briefing, lalu tebak namanya.",
    ide:"Peragakan gaya rekan ini saat menjelaskan ide, lalu tebak namanya.",
    ekspresi:"Peragakan gaya rekan ini saat menerima kabar gembira, lalu tebak namanya.",
    jargon:"Peragakan gaya rekan ini saat mengucapkan ucapan khasnya, lalu tebak namanya."
  };
  function performanceTypeFor(question){
    return Object.keys(performancePrompts).find(key=>performancePrompts[key]===question)||"bebas";
  }
  const defaults = { roomCode: "MOCHI1", memes: [], memeScenes: {home:true, question:true, reveal:true}, questions: [] };
  let state = loadState();
  let pendingMemeAudioUploads = 0;
  let player = "", currentIndex = 0, score = 0, correct = 0, wrong = 0, streak = 0;
  let answered = false;
  let audioContext = null, memeAudioPlayer = null, memeAudioId = "", muted = false, manualTheme = false;
  let localPerformance=0;
  let roundAssetKey="", roundImage="", roundPhaseKey="";
  let roundMeme=null;
  let startingGame=false, leavingRoom=false, lobbySettingsRoom="", remoteEpoch=0, refreshQueued=false;
  const remote = {role:"",roomCode:"",playerId:"",hostToken:"",memes:null,snapshot:null,pollId:null,busy:false,chatKey:"",reactionKey:"",error:""};
  let sourceImage = null, sourceData = "", crop = {x:90,y:55,w:180,h:180}, dragging = false, resizing = false, dragOffset = {x:0,y:0}, uploadVersion = 0;
  let editingQuestionId=null, editingCropChanged=false;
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
    drawCrop();
    try{localStorage.setItem(THEME_KEY,next);}
    catch(err){console.warn("Preferensi tema tidak dapat disimpan.",err);}
  }
  function isQuestion(q){
    return q && typeof q.id === "string" && typeof q.question === "string" &&
      typeof q.part === "string" && typeof q.answer === "string" &&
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
        memeScenes:{
          home:saved.memeScenes&&typeof saved.memeScenes.home==="boolean"?saved.memeScenes.home:defaults.memeScenes.home,
          question:saved.memeScenes&&typeof saved.memeScenes.question==="boolean"?saved.memeScenes.question:defaults.memeScenes.question,
          reveal:saved.memeScenes&&typeof saved.memeScenes.reveal==="boolean"?saved.memeScenes.reveal:defaults.memeScenes.reveal
        },
        questions:Array.isArray(saved.questions)?questions:makeDefaultQuestions()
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
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
    try{
      response=await fetch(SUPABASE_CONFIG.url.replace(/\/+$/,"")+"/rest/v1/rpc/"+name,{
        method:"POST",
        headers,
        signal:controller.signal,
        body:JSON.stringify(params)
      });
    }catch(err){throw new Error(err.name==="AbortError"?"Koneksi melewati batas waktu. Periksa jaringan lalu coba lagi.":"Tidak dapat terhubung ke Supabase. Periksa jaringan dan URL project.");}
    finally{clearTimeout(timeout);}
    let result=null;
    try{result=await response.json();}catch(err){}
    if(!response.ok)throw new Error(result&&(result.message||result.details)||"Supabase mengembalikan HTTP "+response.status+".");
    return result;
  }
  function showScreen(name,memeOutcome=null){
    if(!remote.role&&name!=="game")document.body.classList.remove("oral-mode");
    const target=$(name+"Screen");
    if(!target){console.error("Layar tidak ditemukan:",name);return;}
    if(name!=="reveal"){stopMemeAudio();}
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

      const rank=document.createElement("span");
      rank.className="live-leaderboard-rank";
      rank.textContent=String(index+1);
      const name=document.createElement("span");
      name.className="live-leaderboard-name";
      name.textContent=participant.name+(isYou?" (Anda)":"");
      const score=document.createElement("span");
      score.className="live-leaderboard-score";
      score.textContent=participant.score+" poin";

      row.append(rank,name,score);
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
      {id:"demo1",question:performancePrompts.bebas,part:"PERAGAAN",answer:"Budi Kumis",fullImage:cartoon("budi"),croppedImage:cartoonCrop("budi")},
      {id:"demo2",question:performancePrompts.sapaan,part:"PERAGAAN",answer:"Siti Gingsul",fullImage:cartoon("siti"),croppedImage:cartoonCrop("siti")},
      {id:"demo3",question:performancePrompts.ide,part:"PERAGAAN",answer:"Ucup Kacamata",fullImage:cartoon("ucup"),croppedImage:cartoonCrop("ucup")}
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
    const labels={all:"Umum",correct:"Benar",wrong:"Salah",timeout:"Arsip waktu habis"};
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
  function updateHostReady(){
    const count=state.questions.length;
    $("readyRoundCount").textContent=count+" ronde siap dimainkan"+(count?"":". Tambahkan minimal satu foto.");
    $("createSharedRoom").disabled=count===0;
  }
  function resetQuestionEditor(){
    editingQuestionId=null;editingCropChanged=false;uploadVersion++;
    $("questionForm").reset();sourceImage=null;sourceData="";questionUpload.value="";
    questionFileName.textContent="Belum ada foto dipilih";
    saveQuestionButton.textContent="Simpan Foto Ronde";saveQuestionButton.disabled=true;
    $("cancelQuestionEdit").hidden=true;drawCrop();
  }
  function beginQuestionEdit(q){
    resetQuestionEditor();editingQuestionId=q.id;
    $("performanceType").value=performanceTypeFor(q.question);
    $("correctAnswer").value=q.answer;$("targetDivision").value=q.division||"";
    $("cancelQuestionEdit").hidden=false;saveQuestionButton.textContent="Simpan Perubahan";
    $("hostMessage").textContent="Mengedit foto ronde. Geser crop atau pilih foto pengganti.";
    const image=new Image(), version=++uploadVersion;
    image.onload=()=>{
      if(version!==uploadVersion)return;
      sourceImage=image;sourceData=q.fullImage;
      const b=imageLayout(),c=q.crop;
      crop=c?{x:b.x+c.x*b.w,y:b.y+c.y*b.h,w:c.w*b.w,h:c.h*b.h}:
        {x:b.x+(b.w-Math.min(180,b.w))/2,y:b.y+(b.h-Math.min(180,b.h))/2,w:Math.min(180,b.w),h:Math.min(180,b.h)};
      drawCrop();questionFileName.textContent="Foto ronde tersimpan";saveQuestionButton.disabled=false;
    };
    image.onerror=()=>{$("hostMessage").textContent="Foto tersimpan tidak dapat dibaca.";};
    image.src=q.fullImage;$("questionForm").scrollIntoView({behavior:"smooth",block:"nearest"});
  }
  function renderQuestionList(){
    $("questionCount").textContent=state.questions.length;
    updateHostReady();
    const box=$("questionList");
    box.replaceChildren();
    state.questions.forEach((q,i)=>{
      const row=document.createElement("div");row.className="saved-question";
      const img=document.createElement("img");img.src=q.croppedImage;img.alt="";
      const info=document.createElement("div");
      const strong=document.createElement("strong");strong.textContent=q.answer;
      const small=document.createElement("small");small.textContent=performancePrompts[performanceTypeFor(q.question)];
      info.append(strong,small);
      const actions=document.createElement("div");actions.className="question-actions";
      const action=(label,handler,disabled=false)=>{const b=document.createElement("button");b.type="button";b.className="btn secondary";b.textContent=label;b.disabled=disabled;b.onclick=handler;actions.append(b);return b;};
      const move=to=>{
        const previous=[...state.questions];
        state.questions.splice(i,1);state.questions.splice(to,0,q);
        if(persist($("questionListMessage")))$("questionListMessage").textContent="Urutan ronde diperbarui.";
        else state.questions=previous;
        renderQuestionList();
      };
      action("Edit",()=>beginQuestionEdit(q));
      action("Naik",()=>move(i-1),i===0);
      action("Turun",()=>move(i+1),i===state.questions.length-1);
      const del=action("Hapus",()=>{
        const message=$("questionListMessage");
        if(!window.confirm("Hapus foto ronde "+(i+1)+"?"))return;
        const removed=state.questions.splice(i,1)[0];
        if(persist(message))message.textContent="Foto ronde berhasil dihapus.";
        else state.questions.splice(i,0,removed);
        if(editingQuestionId===q.id&& !state.questions.includes(q))resetQuestionEditor();
        renderQuestionList();
      });
      del.classList.add("danger-action");
      row.append(img,info,actions);box.append(row);
    });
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
    const dark=document.documentElement.dataset.theme==="dark", canvasBg=dark?"#172b3c":"#e9edf5", canvasText=dark?"#aac6d8":"#657487";
    cropCtx.clearRect(0,0,cropCanvas.width,cropCanvas.height);cropCtx.fillStyle=canvasBg;cropCtx.fillRect(0,0,cropCanvas.width,cropCanvas.height);
    if(sourceImage){fitCrop();const bounds=imageLayout();cropCtx.drawImage(sourceImage,bounds.x,bounds.y,bounds.w,bounds.h);cropCtx.fillStyle="rgba(18,25,45,.42)";cropCtx.fillRect(0,0,cropCanvas.width,cropCanvas.height);cropCtx.clearRect(crop.x,crop.y,crop.w,crop.h);cropCtx.drawImage(sourceImage,(crop.x-bounds.x)/bounds.scale,(crop.y-bounds.y)/bounds.scale,crop.w/bounds.scale,crop.h/bounds.scale,crop.x,crop.y,crop.w,crop.h);cropCtx.strokeStyle="#fff";cropCtx.lineWidth=3;cropCtx.setLineDash([7,4]);cropCtx.strokeRect(crop.x,crop.y,crop.w,crop.h);cropCtx.setLineDash([]);cropCtx.fillStyle="#536dfe";cropCtx.fillRect(crop.x+crop.w-10,crop.y+crop.h-10,15,15);drawPreview(bounds);}
    else{cropCtx.fillStyle=canvasText;cropCtx.font="16px sans-serif";cropCtx.textAlign="center";cropCtx.fillText("Unggah foto untuk mulai crop",210,150);previewCtx.fillStyle=canvasBg;previewCtx.fillRect(0,0,220,220);previewCtx.fillStyle=canvasText;previewCtx.font="14px sans-serif";previewCtx.textAlign="center";previewCtx.fillText("Pratinjau",110,104);previewCtx.fillText("muncul di sini",110,126);}
  }
  function drawPreview(bounds){previewCtx.clearRect(0,0,220,220);if(!sourceImage)return;const sx=(crop.x-bounds.x)/bounds.scale,sy=(crop.y-bounds.y)/bounds.scale,sw=crop.w/bounds.scale,sh=crop.h/bounds.scale;previewCtx.drawImage(sourceImage,sx,sy,sw,sh,0,0,220,220);}
  function canvasPoint(e){const r=cropCanvas.getBoundingClientRect();return{x:(e.clientX-r.left)*cropCanvas.width/r.width,y:(e.clientY-r.top)*cropCanvas.height/r.height};}
  cropCanvas.addEventListener("pointerdown",e=>{if(!sourceImage)return;const p=canvasPoint(e);resizing=p.x>=crop.x+crop.w-24&&p.y>=crop.y+crop.h-24&&p.x<=crop.x+crop.w+8&&p.y<=crop.y+crop.h+8;dragging=!resizing&&p.x>=crop.x&&p.x<=crop.x+crop.w&&p.y>=crop.y&&p.y<=crop.y+crop.h;if(!dragging&&!resizing)return;dragOffset={x:p.x-crop.x,y:p.y-crop.y};cropCanvas.setPointerCapture(e.pointerId);});
  cropCanvas.addEventListener("pointermove",e=>{if(!sourceImage||(!dragging&&!resizing))return;editingCropChanged=true;const p=canvasPoint(e),bounds=imageLayout();if(resizing){crop.w=Math.max(Math.min(60,bounds.w),Math.min(bounds.x+bounds.w-crop.x,p.x-crop.x));crop.h=Math.max(Math.min(60,bounds.h),Math.min(bounds.y+bounds.h-crop.y,p.y-crop.y));}else{crop.x=Math.max(bounds.x,Math.min(bounds.x+bounds.w-crop.w,p.x-dragOffset.x));crop.y=Math.max(bounds.y,Math.min(bounds.y+bounds.h-crop.h,p.y-dragOffset.y));}drawCrop();});
  ["pointerup","pointercancel"].forEach(ev=>cropCanvas.addEventListener(ev,()=>{dragging=false;resizing=false;}));
  const questionUpload=$("questionUpload"),questionFileName=$("questionFileName");
  const questionUploadLabel=questionUpload.previousElementSibling;
  const saveQuestionButton=$("questionForm").querySelector('[type="submit"]');
  async function loadQuestionFile(f){
    if(!f)return;
    editingCropChanged=true;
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
      document.querySelector("#gameScreen.active")?$("playerGameStatus"):$("lobbyStatus");
    target.textContent=message;
  }
  function renderLobby(snapshot){
    ensureScreen("lobby");
    const isHost=remote.role==="host";
    const lobby=$("lobbyScreen"),chatPanel=$("lobbyChatPanel");
    if(lobby.dataset.role!==remote.role){
      lobby.dataset.role=remote.role;
      chatPanel.open=!isHost;
    }
    lobby.classList.toggle("is-host-lobby",isHost);
    $("hostLobbyHero").hidden=!isHost||snapshot.status!=="waiting";
    $("lobbyStartBar").hidden=!isHost||snapshot.status!=="waiting";
    $("lobbyRoomCode").textContent=remote.roomCode;
    $("lobbyHeading").textContent=snapshot.status==="waiting"?(isHost?(snapshot.participants.length?"Lobby siap dimulai":"Menunggu peserta bergabung..."):"Menunggu Host memulai..."):"Permainan sedang berjalan";
    $("participantCount").textContent=snapshot.participants.length;
    const list=$("participantList");list.innerHTML="";
    if(!snapshot.participants.length){const empty=document.createElement("p");empty.className="helper";empty.textContent="Belum ada peserta. Bagikan kode room untuk mengundang pemain.";list.append(empty);}
    snapshot.participants.forEach(p=>{
      const row=document.createElement("div");row.className="participant-row";
      const person=document.createElement("div");person.className="participant-person";
      const isYou=remote.role==="player"&&snapshot.you&&p.name===snapshot.you.name;
      const badge=document.createElement("span");badge.className="participant-initial";badge.textContent=(p.name.trim().charAt(0)||"?").toUpperCase();person.append(badge);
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
    $("hostLobbyControls").hidden=!isHost||snapshot.status!=="waiting";
    if(isHost){
      restoreLobbySettings(remote.roomCode);
      $("tieQuestion").max=String(snapshot.question_count||1);
      const link=new URL(window.location.href);
      link.search="";link.hash="";
      link.searchParams.set("room",remote.roomCode);
      $("lobbyShareLink").value=link.protocol==="file:"?"":link.href;
      $("hostLobbyCode").textContent=remote.roomCode;
      $("copyLobbyLink").disabled=link.protocol==="file:";
      renderLobbyQr($("lobbyShareLink").value);
      $("lobbyStartHint").textContent=snapshot.participants.length?`${snapshot.participants.length} peserta siap bermain.`:"Butuh minimal 1 peserta.";
    }
    $("chatForm").hidden=isHost||snapshot.status!=="waiting";
    document.querySelector(".reaction-row").hidden=isHost||snapshot.status!=="waiting";
    if(isHost){
      $("startSharedGame").hidden=snapshot.status!=="waiting";
      $("startSharedGame").disabled=startingGame||snapshot.participants.length===0;
    }
    if(remote.error)$("lobbyStatus").textContent=remote.error;
    else if(snapshot.status==="closed")$("lobbyStatus").textContent="Room ini telah ditutup oleh Host.";
    else if(snapshot.status==="waiting"&&isHost)$("lobbyStatus").textContent="Bagikan kode "+remote.roomCode+" kepada peserta.";
    else $("lobbyStatus").textContent="";
  }
  const lobbySettingIds=["roundMode","roundCooldown","roundRebuzz","roundAuto","roundDuration","tieQuestion"];
  function restoreLobbySettings(code){
    if(lobbySettingsRoom===code)return;
    lobbySettingsRoom=code;
    let saved=null;
    try{saved=JSON.parse(sessionStorage.getItem("frogsLobbySettings:"+code)||"null");}catch(err){}
    const defaults={roundMode:"hybrid",roundCooldown:true,roundRebuzz:false,roundAuto:false,roundDuration:"15",tieQuestion:""};
    for(const id of lobbySettingIds){
      const el=$(id),value=saved&&Object.prototype.hasOwnProperty.call(saved,id)?saved[id]:defaults[id];
      if(el.type==="checkbox")el.checked=Boolean(value);
      else el.value=String(value);
    }
  }
  function saveLobbySettings(){
    if(remote.role!=="host"||!remote.roomCode)return;
    const values={};
    for(const id of lobbySettingIds){const el=$(id);values[id]=el.type==="checkbox"?el.checked:el.value;}
    try{sessionStorage.setItem("frogsLobbySettings:"+remote.roomCode,JSON.stringify(values));}catch(err){}
  }
  lobbySettingIds.forEach(id=>$(id).addEventListener("change",saveLobbySettings));
  let lobbyQrUrl=null;
  function renderLobbyQr(url){
    if(url===lobbyQrUrl)return;
    lobbyQrUrl=url;
    const canvas=$("lobbyQr"),status=$("lobbyQrStatus"),ctx=canvas.getContext("2d");
    try{
      if(!url||typeof qrcode!=="function"||!ctx)throw new Error("QR tidak tersedia");
      const code=qrcode(0,"M");code.addData(url);code.make();
      const count=code.getModuleCount(),quiet=4,scale=Math.floor(200/(count+quiet*2));
      if(scale<1)throw new Error("Tautan terlalu panjang");
      canvas.width=canvas.height=(count+quiet*2)*scale;
      ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle="#111";
      for(let r=0;r<count;r++)for(let c=0;c<count;c++)if(code.isDark(r,c))
        ctx.fillRect((c+quiet)*scale,(r+quiet)*scale,scale,scale);
      canvas.hidden=false;status.textContent="Pindai untuk bergabung";
    }catch(err){canvas.hidden=true;status.textContent="Gunakan kode atau tautan room.";}
  }
  function renderRemote(snapshot){
    renderLobby(snapshot);
    if(snapshot.status==="closed"){
      $("lobbyHeading").textContent="Room sudah ditutup";
      $("leaveRoom").textContent="Kembali";
      stopRemotePolling();
    }else $("leaveRoom").textContent="Keluar Room";
  }
  function renderRound(round){
    if(round.image){roundImage=round.image;roundAssetKey=round.imageKey;}
    else if(round.imageKey!==roundAssetKey){roundImage="";roundAssetKey="";}
    const wrongCount=round.queue.filter(h=>h.status==="wrong").length;
    const effectKey=round.round+":"+round.phase+":"+wrongCount;
    if(effectKey!==roundPhaseKey){
      roundPhaseKey=effectKey;
      const outcome=round.winner&&["SCORING","ROUND_END"].includes(round.phase)?"correct":wrongCount&&["IMPERSONATE","GUESSING","BUZZ_OPEN"].includes(round.phase)?"wrong":null;
      roundMeme=outcome&&memeScenes().reveal?pickOutcomeMeme(outcome):null;
      if(roundMeme)playMemeAudio(roundMeme);
    }
    ensureScreen("challenge");
    window.FrogsRoundUI.render(round,{
      image:roundImage,act:async(action,args={})=>{
        try{await roundRpc(action,args);window.FrogsRealtime.notify();await refreshRemote();return true;}
        catch(err){if($("roundError"))$("roundError").textContent=err.message;return false;}
      },sound,leave:leaveRemoteRoom,meme:roundMeme
    });
  }
  async function refreshRemote(){
    if(!remote.role)return;
    if(remote.busy){refreshQueued=true;return;}
    const epoch=remoteEpoch;
    remote.busy=true;
    try{
      const previous=remote.snapshot;
      // A round snapshot also refreshes the participant heartbeat.
      if(previous&&["playing","revealed","finished"].includes(previous.status)){
        const round=await roundRpc("state",{},roundAssetKey);
        if(epoch!==remoteEpoch)return;
        if(round.roomStatus&&round.roomStatus!=="closed"&&round.phase!=="LOBBY"){
          renderRound(round);remote.error="";return;
        }
      }
      let snapshot=await supabaseRpc("quiz_room_snapshot",{
        p_room_code:remote.roomCode,
        p_client_id:remote.role==="player"?remote.playerId:null,
        p_host_token:remote.role==="host"?remote.hostToken:null,
        p_cached_question_index:previous?previous.question_index:null,
        p_cached_status:previous?previous.status:null
      });
      if(epoch!==remoteEpoch)return;
      function restoreImages(next,prior){
        if(!next.question||!prior||!prior.question||next.question_index!==prior.question_index)return;
        if(!("croppedImage" in next.question)&&prior.question.croppedImage)
          next.question.croppedImage=prior.question.croppedImage;
        if(remote.role==="host"&&next.status==="revealed"&&prior.status==="revealed"&&
          !("fullImage" in next.question)&&prior.question.fullImage)
          next.question.fullImage=prior.question.fullImage;
      }
      restoreImages(snapshot,previous);
      if(snapshot.status==="playing"||snapshot.status==="revealed"||snapshot.status==="finished"){
        const round=await roundRpc("state",{},roundAssetKey);
        if(epoch!==remoteEpoch)return;
        if(round.phase==="LOBBY")throw new Error("Room memakai versi lama. Buat lobby baru.");
        if(snapshot.status==="closed"){renderRemote(snapshot);remote.snapshot=snapshot;return;}
        renderRound(round);
        remote.snapshot=snapshot;
        return;
      }
      remote.snapshot=snapshot;
      remote.error="";
      renderRemote(snapshot);
    }catch(err){if(epoch===remoteEpoch)setRemoteStatus(err.message);}
    finally{
      if(epoch===remoteEpoch){
        remote.busy=false;
        if(refreshQueued){refreshQueued=false;queueMicrotask(refreshRemote);}
      }
    }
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

    refreshRemote();
  }
  function stopRemotePolling(){
    remoteEpoch++;refreshQueued=false;
    window.FrogsRealtime.stop();
    if(remote.pollId!==null)clearInterval(remote.pollId);

    remote.pollId=null;remote.busy=false;
  }
  async function createSharedRoom(){
    if(!hasSupabaseConfig()){$("sharedRoomMessage").textContent="Isi URL dan anon key Supabase di supabase-config.js, lalu jalankan supabase-setup.sql.";return;}
    if(pendingMemeAudioUploads){$("sharedRoomMessage").textContent="Tunggu sampai unggahan suara meme selesai sebelum membuat lobby.";return;}
    const code=$("hostRoomInput").value.trim().toUpperCase();
    if(!/^[A-Z0-9]{4,12}$/.test(code)){$("sharedRoomMessage").textContent="Kode room harus 4-12 karakter huruf atau angka.";return;}
    if(!state.questions.length){$("sharedRoomMessage").textContent="Tambahkan minimal satu foto ronde sebelum membuat lobby.";return;}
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
        p_show_question_image:false
      });
      roomCreated=true;
      await supabaseRpc("set_quiz_room_scenes",{p_room_code:code,p_host_token:token,p_scenes:state.memeScenes});
      if(state.memes.length)await supabaseRpc("set_quiz_room_memes",{
        p_room_code:code,p_host_token:token,p_memes:state.memes
      });
      sessionStorage.setItem("tebakWajahHost:"+code,token);
      sessionStorage.setItem("tebakWajahActiveHost",code);
      remote.role="host";remote.roomCode=code;remote.playerId="";remote.hostToken=token;
        remote.memes=state.memes;remote.chatKey="";remote.reactionKey="";remote.error="";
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
    finally{updateHostReady();}
  }
  async function joinRemoteRoom(code,name){
    const idKey="tebakWajahPlayer:"+code;
    let id="";
    try{id=sessionStorage.getItem(idKey)||"";}catch(err){}
    if(!id)id=createId();
    try{sessionStorage.setItem(idKey,id);}catch(err){}
    try{
      await supabaseRpc("join_quiz_room",{p_room_code:code,p_player_id:id,p_player_name:name});
    }catch(joinError){
      // A response may have been interrupted after the join completed.
      let snapshot;
      try{snapshot=await supabaseRpc("quiz_room_snapshot",{p_room_code:code,p_client_id:id,p_host_token:null});}
      catch(err){throw joinError;}
      if(!snapshot.you)throw joinError;
    }
    const sharedMemes=await supabaseRpc("quiz_room_memes",{
      p_room_code:code,p_client_id:id,p_host_token:null
    });
    if(!Array.isArray(sharedMemes))throw new Error("Data meme room tidak valid.");
    remote.role="player";remote.roomCode=code;remote.playerId=id;remote.hostToken="";
    remote.memes=sharedMemes;remote.chatKey="";remote.reactionKey="";remote.error="";
    try{sessionStorage.setItem("frogsActivePlayer",JSON.stringify({code,name}));}catch(err){}
    showScreen("lobby");startRemotePolling();
  }
  async function leaveRemoteRoom(){
    if(leavingRoom)return;
    leavingRoom=true;
    const role=remote.role,code=remote.roomCode,token=remote.hostToken,id=remote.playerId;
    stopRemotePolling();
    window.FrogsRoundUI.stop();
    roundAssetKey="";roundImage="";roundPhaseKey="";
    try{
      if(remote.snapshot?.status!=="closed"){
        if(role==="host")await supabaseRpc("close_quiz_room",{p_room_code:code,p_host_token:token});
        else if(role==="player")await supabaseRpc("leave_quiz_room",{p_room_code:code,p_player_id:id});
      }
    }catch(err){
      leavingRoom=false;startRemotePolling();
      setRemoteStatus("Room belum berhasil ditutup atau ditinggalkan. Coba lagi. "+err.message);return;
    }
    if(role==="host")try{sessionStorage.removeItem("tebakWajahHost:"+code);sessionStorage.removeItem("tebakWajahActiveHost");}catch(err){}
    if(role==="player")try{
      sessionStorage.removeItem("frogsActivePlayer");
      sessionStorage.removeItem("tebakWajahPlayer:"+code);
    }catch(err){}
    remote.role="";remote.roomCode="";remote.playerId="";remote.hostToken="";remote.memes=null;
    remote.snapshot=null;remote.chatKey="";remote.reactionKey="";remote.error="";
    leavingRoom=false;
    showScreen("home");
  }
  async function hostAction(name){
    if(startingGame)return;
    const buttons=[$("startSharedGame")];
    startingGame=true;buttons.forEach(button=>{button.disabled=true;button.textContent="Memulai…";});
    try{
      if(name==="start"){
        saveLobbySettings();
        if(!$("roundDuration").validity.valid||!$("tieQuestion").validity.valid){
          $("hostLobbyControls").open=true;
          if(!$("roundDuration").reportValidity())return;
          $("tieQuestion").reportValidity();return;
        }
        await roundRpc("start",{mode:$("roundMode").value,cooldown:$("roundCooldown").checked,
          rebuzz:$("roundRebuzz").checked,
          auto:$("roundAuto").checked,duration:Number($("roundDuration").value),
          ...($("tieQuestion").value?{tieIndex:Number($("tieQuestion").value)-1}:{})});
      }

      if(remote.role){window.FrogsRealtime.notify();await refreshRemote();}
    }catch(err){setRemoteStatus(err.message);}
    finally{
      startingGame=false;
      buttons.forEach(button=>{button.textContent="Mulai Permainan";button.disabled=!(remote.snapshot?.participants?.length);});
    }
  }

  const joinSubmit=$("joinSubmit"), entryArt=document.querySelector(".entry-art");
  let joiningRoom=false, inspectTimer=0;
  function updateJoinButton(){
    joinSubmit.disabled=joiningRoom||!$("roomInput").value.trim()||!$("playerInput").value.trim();
  }
  function respondToTyping(){
    updateJoinButton();
    $("joinError").textContent="";
    if(!entryArt||window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    entryArt.classList.add("is-engaged");
    clearTimeout(inspectTimer);
    inspectTimer=setTimeout(()=>entryArt.classList.remove("is-engaged"),700);
  }
  $("playerInput").addEventListener("input",respondToTyping);
  $("roomInput").addEventListener("input",()=>{$("joinError").textContent="";updateJoinButton();});
  window.addEventListener("pageshow",updateJoinButton);
  $("openHost").addEventListener("click",()=>sound("click"));
  updateJoinButton();
  $("joinForm").addEventListener("submit",async e=>{
    e.preventDefault();
    if(joiningRoom)return;
    const code=$("roomInput").value.trim().toUpperCase();
    player=$("playerInput").value.trim();
    if(!player){$("joinError").textContent="Masukkan nama pemain terlebih dahulu.";return;}
    $("joinError").textContent="";
    sound("click");
    joiningRoom=true;
    joinSubmit.textContent="Menghubungkan…";
    $("joinForm").setAttribute("aria-busy","true");
    updateJoinButton();
    try{
      if(hasSupabaseConfig()){
        await joinRemoteRoom(code,player);
        return;
      }
      if(code!==state.roomCode.toUpperCase()){
        $("joinError").textContent="Kode room tidak cocok. Periksa kode dari Host.";
        sound("wrong");return;
      }
      if(!state.questions.length){$("joinError").textContent="Belum ada foto ronde yang tersedia.";return;}
      startGame();
    }catch(err){
      const message=err.message||"";
      $("joinError").textContent=/room.*(not found|does not exist|invalid)|kode.*(salah|tidak ditemukan|tidak cocok)/i.test(message)
        ?"Kode room tidak ditemukan. Periksa kode dari Host.":message||"Gagal menghubungkan. Coba lagi.";
      sound("wrong");
    }finally{
      joiningRoom=false;
      joinSubmit.textContent="Gabung ke Room";
      $("joinForm").removeAttribute("aria-busy");
      updateJoinButton();
    }
  });
  function startGame(){currentIndex=0;score=0;correct=0;wrong=0;streak=0;$("nextQuestion").hidden=false;$("nextQuestion").disabled=false;$("playAgain").hidden=false;$("backHome").textContent="Kembali ke Home";$("playerNameDisplay").textContent=player;showQuestion();}
  function showQuestion(){
    if(currentIndex>=state.questions.length){showResults();return;}
    showScreen("game");
    document.body.classList.add("oral-mode");
    answered=false;const q=state.questions[currentIndex];
    $("questionNumber").textContent=`RONDE ${currentIndex+1}/${state.questions.length}`;$("scoreDisplay").textContent=score;$("facePartDisplay").textContent="PERAGAAN";$("questionDisplay").textContent=performancePrompts[performanceTypeFor(q.question)];$("croppedFace").src=q.croppedImage;
    const grid=$("answerGrid");grid.replaceChildren();
    $("croppedFace").parentElement.hidden=false;
    $("participantImageNotice").hidden=true;
    $("handPlayerStatus").textContent="Mode latihan lokal: peragakan gaya target, lalu sebutkan namanya secara lisan.";
    const reveal=document.createElement("button");reveal.type="button";reveal.className="btn primary full";
    reveal.textContent="Selesai memperagakan dan menebak";
    reveal.onclick=()=>{
      grid.replaceChildren();
      const instruction=document.createElement("p");instruction.textContent="Host, tentukan hasil tebakan.";grid.append(instruction);
      for(const correctAnswer of [true,false]){
        const b=document.createElement("button");b.type="button";b.className="btn secondary";
        b.textContent=correctAnswer?"Benar":"Salah";
        b.onclick=()=>{
          if(!correctAnswer){localPerformance=0;submitAnswer("__incorrect__");return;}
          grid.replaceChildren();
          const scoreInput=document.createElement("input");scoreInput.type="number";scoreInput.min="0";scoreInput.max="100";scoreInput.value="0";
          scoreInput.setAttribute("aria-label","Nilai impersonasi 0 sampai 100");
          const label=document.createElement("label");label.textContent="Nilai penampilan (0–100)";label.append(scoreInput);
          const save=document.createElement("button");save.type="button";save.className="btn primary";save.textContent="Simpan nilai dan buka foto";
          save.onclick=()=>{if(!scoreInput.reportValidity()||!Number.isInteger(Number(scoreInput.value)))return;
            localPerformance=Number(scoreInput.value);submitAnswer(q.answer);};
          grid.append(label,save);
        };
        grid.append(b);
      }
    };
    grid.append(reveal);
    renderLiveLeaderboard("gameLeaderboard",[ {id:"local",name:player,score,correct}],"local",player);
    renderStickers("question");
  }
  function submitAnswer(answer){if(answered)return;answered=true;$("answerGrid").querySelectorAll("button").forEach(button=>button.disabled=true);const q=state.questions[currentIndex];const isCorrect=answer===q.answer;let earned=0;if(isCorrect){correct++;streak++;earned=100+localPerformance;score+=earned;sound("correct");}else{wrong++;streak=0;sound("wrong");}
    $("correctAnswerLine").hidden=!isCorrect;$("correctAnswerDisplay").textContent=isCorrect?q.answer:"";$("fullFace").hidden=!isCorrect;$("fullFace").alt="Foto wajah asli";if(isCorrect)$("fullFace").src=q.fullImage;$("resultStatus").textContent=isCorrect?"BENAR!":"KURANG TEPAT";$("resultStatus").classList.toggle("bad",!isCorrect);$("revealTitle").textContent=isCorrect?"Jawaban kamu tepat!":"Belum tepat, tetap semangat!";$("earnedScore").textContent=earned;$("scoreDisplay").textContent=score;
    renderLiveLeaderboard("revealLeaderboard",[ {id:"local",name:player,score,correct}],"local",player);
    showScreen("reveal",isCorrect?"correct":"wrong");
  }
  function showResults(){$("resultPlayer").textContent=player;$("finalScore").textContent=score;$("correctCount").textContent=correct;$("wrongCount").textContent=wrong;$("performanceTotal").textContent=Math.max(0,score-correct*100);showScreen("result");}
  $("nextQuestion").onclick=()=>{currentIndex++;showQuestion();};$("exitGame").onclick=()=>{if(remote.role){leaveRemoteRoom();return;}showScreen("home");$("roomInput").value=state.roomCode;};$("playAgain").onclick=()=>startGame();$("backHome").onclick=()=>{if(remote.role){leaveRemoteRoom();return;}showScreen("home");$("roomInput").value=state.roomCode;};
  $("openHost").onclick=()=>{ $("hostRoomInput").value=hasSupabaseConfig()&&state.roomCode==="MOCHI1"?randomCode():state.roomCode;renderMemes();renderQuestionList();$("memeHome").checked=state.memeScenes.home;$("memeQuestion").checked=state.memeScenes.question;$("memeReveal").checked=state.memeScenes.reveal;showScreen("host");};
  $("randomRoom").onclick=()=>{$("hostRoomInput").value=randomCode();$("roomMessage").textContent="Kode acak dibuat. Klik Simpan Kode untuk mengaktifkannya.";sound("click");};
  async function copyHostRoom(kind){
    const code=$("hostRoomInput").value.trim().toUpperCase(),message=$("roomMessage");
    if(!/^[A-Z0-9]{4,12}$/.test(code)){message.textContent="Kode room harus 4–12 huruf atau angka.";return;}
    const url=new URL(window.location.href);url.search="";url.hash="";url.searchParams.set("room",code);
    if(kind==="link"&&url.protocol==="file:"){message.textContent="Buka situs melalui alamat web untuk menyalin link.";return;}
    const value=kind==="code"?code:url.href;
    try{await navigator.clipboard.writeText(value);}
    catch(err){
      const field=document.createElement("textarea");field.value=value;field.style.position="fixed";field.style.opacity="0";document.body.append(field);field.select();
      let copied=false;try{copied=document.execCommand("copy");}catch(copyError){}field.remove();
      if(!copied){message.textContent="Tidak dapat menyalin otomatis. "+value;return;}
    }
    message.textContent=kind==="code"?"Kode room disalin.":"Link room disalin.";
  }
  $("copyHostCode").onclick=()=>copyHostRoom("code");
  $("copyHostLink").onclick=()=>copyHostRoom("link");
  $("saveRoom").onclick=()=>{const v=$("hostRoomInput").value.trim().toUpperCase();if(!/^[A-Z0-9]{4,12}$/.test(v)){$("roomMessage").textContent="Kode room harus 4–12 huruf atau angka.";return;}const previous=state.roomCode;state.roomCode=v;if(persist($("roomMessage"))){if(!hasSupabaseConfig())$("roomInput").value=v;$("roomMessage").textContent="Kode room berhasil disimpan: "+v;sound("correct");}else{state.roomCode=previous;$("hostRoomInput").value=previous;}};
  $("questionForm").addEventListener("submit",e=>{
    e.preventDefault();
    if(!sourceImage||!sourceData){$("hostMessage").textContent="Upload foto wajah terlebih dahulu.";return;}
    const bounds=imageLayout(), normalized={x:(crop.x-bounds.x)/bounds.w,y:(crop.y-bounds.y)/bounds.h,w:crop.w/bounds.w,h:crop.h/bounds.h};
    const index=state.questions.findIndex(item=>item.id===editingQuestionId), previous=index>=0?state.questions[index]:null;
    const q={id:previous?previous.id:createId(),question:performancePrompts[$("performanceType").value]||performancePrompts.bebas,part:"PERAGAAN",answer:$("correctAnswer").value.trim(),division:$("targetDivision").value.trim(),fullImage:sourceData,crop:previous&&!editingCropChanged?previous.crop:normalized,croppedImage:previous&&!editingCropChanged?previous.croppedImage:previewCanvas.toDataURL("image/jpeg",.78)};
    if(!q.answer){$("hostMessage").textContent="Isi nama target terlebih dahulu.";return;}
    if(previous)state.questions[index]=q;else state.questions.push(q);
    if(persist($("hostMessage"))){$("hostMessage").textContent=previous?"Perubahan foto ronde disimpan.":"Foto ronde berhasil disimpan.";resetQuestionEditor();renderQuestionList();sound("correct");}
    else if(previous)state.questions[index]=previous;else state.questions.pop();
  });
  $("cancelQuestionEdit").onclick=()=>{resetQuestionEditor();$("hostMessage").textContent="Edit dibatalkan.";};
  $("createSharedRoom").onclick=createSharedRoom;
  $("startSharedGame").onclick=()=>hostAction("start");
  $("leaveRoom").onclick=()=>{
    const message=remote.role==="host"?"Keluar sebagai Host akan menutup room untuk semua peserta. Lanjutkan?":"Keluar dari room ini?";
    if(remote.snapshot?.status==="closed"||window.confirm(message))leaveRemoteRoom();
  };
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
    await copyLobbyText(link.value,messageTarget,"Tautan room");
  }
  async function copyLobbyText(value,target,label){
    try{await navigator.clipboard.writeText(value);target.textContent=label+" berhasil disalin.";}
    catch(err){
      const field=document.createElement("textarea");field.value=value;field.style.position="fixed";field.style.opacity="0";
      document.body.append(field);field.select();let copied=false;
      try{copied=document.execCommand("copy");}catch(copyError){}field.remove();
      target.textContent=copied?label+" berhasil disalin.":"Tidak dapat menyalin otomatis. Kode room: "+remote.roomCode;
    }
  }
  $("copyLobbyCode").onclick=()=>copyLobbyText(remote.roomCode,$("lobbyStatus"),"Kode room");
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
  initTheme();
  const requestedRoom=new URLSearchParams(window.location.search).get("room");
  $("roomInput").value=requestedRoom?requestedRoom.toUpperCase():(hasSupabaseConfig()?"":state.roomCode);
  $("demoRoomNote").hidden=hasSupabaseConfig();
  if(!hasSupabaseConfig())$("demoRoomNote").querySelector("strong").textContent=state.roomCode;
  $("backendNotice").textContent=hasSupabaseConfig()?"Masukkan kode room yang dibagikan Host.":"Multiplayer memerlukan konfigurasi Supabase. Latihan lokal tersedia dengan kode di atas.";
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
    if(requestedRoom&&requestedRoom.toUpperCase()!==code)return;
    try{
      const snapshot=await supabaseRpc("quiz_room_snapshot",{p_room_code:code,p_client_id:null,p_host_token:token});
      if(snapshot.status==="closed"){
        sessionStorage.removeItem("tebakWajahActiveHost");
        sessionStorage.removeItem("tebakWajahHost:"+code);
        return;
      }
      const memes=await supabaseRpc("quiz_room_memes",{p_room_code:code,p_client_id:null,p_host_token:token});
      remote.role="host";remote.roomCode=code;remote.hostToken=token;remote.memes=memes;
      remote.snapshot=snapshot;
      showScreen("lobby");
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
      const saved=JSON.parse(sessionStorage.getItem("frogsActivePlayer")||"null");
      if(!saved||!saved.code||!saved.name||requestedRoom&&requestedRoom.toUpperCase()!==saved.code)return;
      player=saved.name;
      await joinRemoteRoom(saved.code,player);
    }catch(err){console.warn("Sesi peserta belum dapat dipulihkan.",err);}
  }
  restorePlayerSession();
})();
