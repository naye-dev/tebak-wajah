// Local-only QA room. The database exists in memory for the lifetime of this process.
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const { PGlite } = require("@electric-sql/pglite");
const { pgcrypto } = require("@electric-sql/pglite/contrib/pgcrypto");

const root = path.resolve(__dirname, "..");
const port = Number(process.env.QA_PORT || 4174);
const room = "QA202720";
const token = crypto.randomBytes(32).toString("hex");
const players = Array.from({ length: 20 }, (_, i) => ({
  id: "qa-player-" + String(i + 1).padStart(2, "0"),
  name: "Peserta QA " + String(i + 1).padStart(2, "0")
}));
const db = new PGlite({ extensions: { pgcrypto } });
let report;

function portrait(i, crop = false) {
  const colors = ["#5ba6cb", "#71b9a0", "#b099d2"];
  const art = `<rect width="400" height="420" fill="${colors[i % 3]}"/>
    <path d="M55 420 Q65 310 200 305 Q335 310 345 420" fill="#285577"/>
    <rect x="174" y="269" width="52" height="60" rx="20" fill="#bc805e"/>
    <ellipse cx="200" cy="180" rx="94" ry="121" fill="#eab28c"/>
    <path d="M105 163 Q98 47 198 45 Q300 42 295 165 L276 125 Q205 142 150 95 Z" fill="#303646"/>
    <path d="M133 166 Q155 151 178 165 M222 165 Q245 151 267 166" fill="none" stroke="#624637" stroke-width="8" stroke-linecap="round"/>
    <circle cx="157" cy="184" r="9" fill="#293443"/><circle cx="243" cy="184" r="9" fill="#293443"/>
    <path d="M195 189 L184 220 L205 223 M162 249 Q200 272 238 247" fill="none" stroke="#995e49" stroke-width="7" stroke-linecap="round"/>
    <text x="20" y="398" fill="white" font-size="18" font-family="sans-serif">QA ${i + 1}</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${crop ? "105 135 190 190" : "0 0 400 420"}">${art}</svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
const questions = Array.from({ length: 3 }, (_, i) => ({
  id: "qa-question-" + i, question: "Siapa target ronde " + (i + 1) + "?",
  part: "BAGIAN WAJAH", answer: "Target QA " + (i + 1), division: "Simulasi",
  fullImage: portrait(i), croppedImage: portrait(i, true)
}));

const methods = {
  create_quiz_room: [["p_room_code","text"],["p_host_token","text"],["p_questions","jsonb"],["p_show_question_image","boolean"]],
  join_quiz_room: [["p_room_code","text"],["p_player_id","text"],["p_player_name","text"]],
  quiz_room_snapshot: [["p_room_code","text"],["p_client_id","text"],["p_host_token","text"],["p_cached_question_index","integer"],["p_cached_status","text"]],
  quiz_room_memes: [["p_room_code","text"],["p_client_id","text"],["p_host_token","text"]],
  set_quiz_room_scenes: [["p_room_code","text"],["p_host_token","text"],["p_scenes","jsonb"]],
  set_quiz_room_memes: [["p_room_code","text"],["p_host_token","text"],["p_memes","jsonb"]],
  frogs_round_action: [["p_room_code","text"],["p_action","text"],["p_player_id","text"],["p_host_token","text"],["p_args","jsonb"],["p_asset_key","text"]],
  send_quiz_chat: [["p_room_code","text"],["p_player_id","text"],["p_message","text"]],
  send_quiz_reaction: [["p_room_code","text"],["p_player_id","text"],["p_reaction","text"]],
  close_quiz_room: [["p_room_code","text"],["p_host_token","text"]],
  leave_quiz_room: [["p_room_code","text"],["p_player_id","text"]]
};
async function rpc(name, args = {}) {
  const fields = methods[name];
  if (!fields) throw new Error("Fungsi QA tidak tersedia.");
  const values = fields.map(([key, type]) =>
    args[key] == null ? null : type === "jsonb" ? JSON.stringify(args[key]) : args[key]);
  const params = fields.map(([, type], i) => "$" + (i + 1) + "::" + type).join(",");
  return (await db.query("select public." + name + "(" + params + ") as result", values)).rows[0].result;
}
const round = (code, action, player = null, host = false, args = {}) =>
  rpc("frogs_round_action", {p_room_code:code,p_action:action,p_player_id:player,p_host_token:host?token:null,p_args:args});
async function seed(code) {
  await rpc("create_quiz_room", {p_room_code:code,p_host_token:token,p_questions:questions,p_show_question_image:false});
  for (const p of players) await rpc("join_quiz_room", {p_room_code:code,p_player_id:p.id,p_player_name:p.name});
}
async function resetRoom() {
  await db.query("delete from public.quiz_rooms where room_code=$1", [room]);
  await seed(room);
}
async function checkFlow() {
  const code = "QT" + crypto.randomBytes(5).toString("hex").toUpperCase();
  const checks = [];
  const check = (label, ok) => { checks.push({label, ok:Boolean(ok)}); if (!ok) throw new Error(label); };
  try {
    await seed(code);
    let s = await round(code,"start",null,true);
    check("20 peserta berada di board", s.board.length === 20);
    check("Persiapan lima detik sebelum acungan",s.phase==="PREPARE"&&s.deadline>s.serverMs);
    const expire=async()=>{
      await db.query("update public.frogs_rounds set state=jsonb_set(state,'{deadline}',to_jsonb(0::bigint)) where room_code=$1",[code]);
      return round(code,"advance",null,true);
    };
    s=await expire();
    for (const p of players) await round(code,"buzz",p.id);
    s = await round(code,"state",null,true);
    check("20 acungan masuk sesuai antrean", s.queue.length === 20 && s.queue.every((q,i)=>q.name===players[i].name));
    check("Peserta pertama otomatis mendapat giliran",s.active===0&&s.phase==="IMPERSONATE");
    for (let i=0;i<19;i++) {
      s = await round(code,"wrong",null,true);
      if (s.active !== i+1 || s.phase !== "IMPERSONATE") throw new Error("Antrean gagal berpindah.");
    }
    check("19 jawaban salah berpindah ke peserta berikutnya", s.active === 19);
    s = await round(code,"correct",null,true);
    check("Foto lengkap dan hitung mundur hasil", s.stage === "full" && s.phase === "ROUND_END" && s.deadline>s.serverMs);
    check("Skor 100 poin", s.board[0].score === 100 && s.board[0].name === players[19].name);
    s=await expire();
    check("Ronde berikutnya otomatis",s.phase==="PREPARE"&&s.round===1);
    // Finish the remaining rounds without a winner for this test.
    for (let i=0;i<2;i++) {
      await round(code,"abandon",null,true);
      s = await expire();
    }
    check("Permainan selesai", s.phase === "FINISHED");
    return {passed:true, checks};
  } catch (e) { return {passed:false, checks, error:e.message}; }
  finally { await db.query("delete from public.quiz_rooms where room_code=$1",[code]); }
}
async function state() {
  const lobby = await rpc("quiz_room_snapshot",{p_room_code:room,p_host_token:token});
  const s = await round(room,"state",null,true);
  return {room, participants:lobby.participants.map(p=>p.name), phase:s.phase,
    queue:s.queue||[], board:s.board||[], report};
}
function send(res, status, body, type="application/json") {
  res.writeHead(status, {"Content-Type":type,"Cache-Control":"no-store"});
  res.end(type==="application/json" ? JSON.stringify(body) : body);
}
async function readBody(req) {
  let body="";
  for await (const chunk of req) { body+=chunk; if (body.length>8_000_000) throw new Error("Permintaan terlalu besar."); }
  return body ? JSON.parse(body) : {};
}
const files = new Set(["index.html","tebak-wajah.html","style.css","round-ui.css","projector-board.css","host-lobby.css","frogs-header.js","frogs-header.css","script.js","round-ui.js",
  "qrcode.js","frogs-logo.png","frogs-mascot.svg","detective-mascot.svg","detective-card.svg","hub.css","hub.js"]);
const mime = {".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",
  ".css":"text/css; charset=utf-8",".svg":"image/svg+xml",".png":"image/png"};
const server = http.createServer(async (req,res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1:" + port);
    const pathname = url.pathname;
    if (pathname==="/") return send(res,200,await fs.readFile(path.join(__dirname,"dashboard.html")),"text/html; charset=utf-8");
    if (pathname==="/qa/state" && req.method==="GET") return send(res,200,await state());
    if (pathname==="/qa/action" && req.method==="POST") {
      const {action}=await readBody(req);
      if (action==="reset") await resetRoom();
      else if (action==="check") report=await checkFlow();
      else if (action==="buzz" || action==="buzzAll") {
        const s=await round(room,"state",null,true);
        if (!["BUZZ_OPEN","IMPERSONATE","GUESSING"].includes(s.phase)) throw new Error("Buka buzzer di room Host terlebih dahulu.");
        const queued=new Set(s.queue.map(p=>p.name));
        const pending=players.filter(p=>!queued.has(p.name));
        for (const p of action==="buzz" ? pending.slice(0,1) : pending)
          await round(room,"buzz",p.id);
      } else throw new Error("Aksi QA tidak dikenal.");
      return send(res,200,await state());
    }
    if (pathname.startsWith("/rest/v1/rpc/") && req.method==="POST") {
      const name=pathname.slice("/rest/v1/rpc/".length);
      return send(res,200,await rpc(name,await readBody(req)));
    }
    if (pathname==="/supabase-config.js") {
      const js=`window.TEBAK_WAJAH_SUPABASE={url:"https://frogs-qa.invalid",anonKey:"local-qa-example-key-only"};
        const qaFetch=window.fetch.bind(window);
        window.fetch=(url,options)=>qaFetch(typeof url==="string" && url.startsWith("https://frogs-qa.invalid/")
          ? url.replace("https://frogs-qa.invalid","") : url,options);
        if(new URLSearchParams(location.search).get("qaRole")==="host"){
          sessionStorage.setItem("tebakWajahHost:${room}",${JSON.stringify(token)});
          sessionStorage.setItem("tebakWajahActiveHost",${JSON.stringify(room)});
          sessionStorage.removeItem("frogsActivePlayer");
        }`;
      return send(res,200,js,"text/javascript; charset=utf-8");
    }
    if (pathname==="/round-realtime.js") return send(res,200,`window.FrogsRealtime=(()=>{
      let refresh=null;return {start(o){refresh=o.refresh;o.status(true)},notify(){if(refresh)queueMicrotask(refresh)},stop(){refresh=null}};
    })();`,"text/javascript; charset=utf-8");
    const file=pathname.slice(1);
    if (req.method==="GET" && files.has(file))
      return send(res,200,await fs.readFile(path.join(root,file)),mime[path.extname(file)]||"application/octet-stream");
    send(res,404,{message:"Halaman tidak ditemukan."});
  } catch (e) { send(res,400,{message:e.message}); }
});

(async()=>{
  await db.exec("create schema extensions; create role anon; create role authenticated;");
  for (const file of ["supabase-setup.sql","frogs-rounds.sql"])
    await db.exec(await fs.readFile(path.join(root,file),"utf8"));
  await resetRoom();
  report=await checkFlow();
  setInterval(()=>db.query("update public.quiz_players set last_seen=now() where room_code=$1",[room]).catch(()=>{}),10000).unref();
  server.listen(port,"127.0.0.1",()=>console.log("QA Frogs Play: http://127.0.0.1:"+port+"/ · Room "+room));
})().catch(e=>{console.error(e);process.exitCode=1;});
