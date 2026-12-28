const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require("node:path").join(__dirname,"../round-ui.js"),"utf8");

function setup(){
  class Element {
    constructor(tag){this.tag=tag;this.children=[];this.style={};this.dataset={};this.classList={toggle(){}};}
    append(...els){this.children.push(...els);}
    replaceChildren(...els){this.children=els;}
    setAttribute(){}
    get childElementCount(){return this.children.length;}
  }
  const root=new Element("div"), body=new Element("body");
  const document={body,createElement:t=>new Element(t),getElementById:id=>id==="challengeContent"?root:null,
    querySelectorAll:()=>[]};
  const context={window:{},document,Date,Math,setInterval:()=>1,clearInterval(){},setTimeout(){},clearTimeout(){},confirm:()=>true};
  vm.runInNewContext(source,context);
  return {ui:context.window.FrogsRoundUI,root,body};
}
function base(){return {phase:"CLUE_READY",round:0,total:3,host:true,stage:"tight",focus:4,tiles:[4],
  queue:[],active:-1,prompt:0,board:[],config:{mode:"hybrid"},serverMs:Date.now(),remaining:15000};}
function buttons(el){return [ ...(el.tag==="button"?[el]:[]), ...el.children.flatMap(buttons) ];}
test("host controls cover the oral round phases",()=>{
  const {ui,root}=setup(), api={act(){},leave(){}};
  for(const phase of ["CLUE_READY","BUZZ_OPEN","GUESSING","IMPERSONATE","SCORING","ROUND_END","FINISHED"]){
    ui.render({...base(),phase},api);
    assert.ok(root.childElementCount>0);
  }
  ui.stop();
});
test("performance precedes guessing and scoring",async()=>{
  const {ui,root}=setup(), calls=[], api={act:async a=>calls.push(a),leave(){}};
  ui.render({...base(),phase:"IMPERSONATE",active:0,queue:[{name:"Raka",status:"active",deltaMs:0}]},api);
  let controls=buttons(root);
  assert.equal(controls.some(b=>b.textContent==="Benar"),false);
  await controls.find(b=>b.textContent.includes("lanjut menebak")).onclick();
  assert.deepEqual(calls,["guess"]);
  ui.render({...base(),phase:"GUESSING",active:0,queue:[{name:"Raka",status:"active",deltaMs:0}]},api);
  await buttons(root).find(b=>b.textContent==="Benar").onclick();
  assert.deepEqual(calls,["guess","correct"]);
  ui.render({...base(),phase:"SCORING",winner:"Raka",stage:"full"},api);
  assert.ok(buttons(root).some(b=>b.textContent.includes("bintang")));
  ui.stop();
});
test("host decisions and undo stay together in the turn panel",()=>{
  const {ui,root}=setup();
  ui.render({...base(),phase:"GUESSING",active:0,canUndo:true,
    queue:[{name:"Raka",status:"active",deltaMs:0}]},{act(){},leave(){}});
  function find(el,cls){return [...(el.className===cls?[el]:[]),...el.children.flatMap(c=>find(c,cls))];}
  const panel=find(root,"round-host-turn")[0];
  const controls=buttons(panel);
  assert.ok(controls.some(b=>b.textContent==="Benar"&&b.className.includes("decision-correct")));
  assert.ok(controls.some(b=>b.textContent==="Salah"&&b.className.includes("decision-wrong")));
  assert.ok(controls.some(b=>b.textContent==="Lewati"&&b.className.includes("decision-neutral")));
  assert.ok(controls.some(b=>b.textContent==="Undo aksi terakhir"));
  ui.stop();
});
test("host sees progress and photo controls only before performance",()=>{
  const {ui,root}=setup(),api={act(){},leave(){}};
  function find(el,cls){return [...(el.className===cls?[el]:[]),...el.children.flatMap(c=>find(c,cls))];}
  ui.render({...base(),phase:"CLUE_READY"},api);
  assert.equal(find(root,"round-steps")[0].children.length,5);
  assert.equal(find(root,"round-clue-panel").length,1);
  ui.render({...base(),phase:"GUESSING",active:0,queue:[{name:"Raka"}]},api);
  assert.equal(find(root,"round-clue-panel").length,0);
  ui.stop();
});
test("decisions give feedback only after a successful action",async()=>{
  const {ui,root,body}=setup(), sounds=[];
  const state={...base(),phase:"GUESSING",active:0,queue:[{name:"Raka"}]};
  ui.render(state,{act:async()=>false,sound:s=>sounds.push(s),leave(){}});
  await buttons(root).find(b=>b.textContent==="Benar").onclick();
  assert.equal(body.children.length,0);
  assert.deepEqual(sounds,[]);
  ui.render({...state,canUndo:true},{act:async()=>true,sound:s=>sounds.push(s),leave(){}});
  await buttons(root).find(b=>b.textContent==="Benar").onclick();
  assert.deepEqual(sounds,["correct"]);
  assert.match(body.children[0].textContent,/100 poin/);
  ui.stop();
});
test("performance instructions use the selected style and ignore legacy face clues",()=>{
  const {ui,root}=setup(), api={act(){},leave(){}};
  const text=el=>[el.textContent||"",...el.children.map(text)].join(" ");
  ui.render({...base(),phase:"IMPERSONATE",question:"Peragakan gaya rekan ini saat menyapa, lalu tebak namanya."},api);
  assert.match(text(root),/saat menyapa/);
  ui.render({...base(),phase:"IMPERSONATE",question:"Kacamata bulat ini milik siapa?"},api);
  assert.doesNotMatch(text(root),/Kacamata bulat/);
  assert.match(text(root),/Peragakan gaya khas/);
  ui.stop();
});
test("participant buzzer sends a server action and locks in cooldown",async()=>{
  const {ui,root}=setup(), calls=[], api={act:async a=>calls.push(a),leave(){}};
  ui.render({...base(),host:false,phase:"BUZZ_OPEN",you:{eligible:true}},api);
  let buzz=buttons(root).find(b=>b.textContent==="Acungkan Jari");
  await buzz.onclick();
  assert.deepEqual(calls,["buzz"]);
  ui.render({...base(),host:false,phase:"BUZZ_OPEN",you:{eligible:true,cooldown:true}},api);
  buzz=buttons(root).find(b=>b.textContent==="Acungkan Jari");
  assert.equal(buzz.disabled,true);
  ui.stop();
});
test("admin live ranking shows all players and shares ranks for equal scores",()=>{
  const {ui,root}=setup();
  const state={...base(),board:[{name:"A",score:100},{name:"B",score:100},{name:"C",score:50}]};
  ui.render(state,{act(){},leave(){}});
  function find(el,cls){return [...(el.className===cls?[el]:[]),...el.children.flatMap(c=>find(c,cls))];}
  const rows=find(root,"round-list-row round-ranking-row");
  assert.equal(rows.length,1);
  assert.equal(rows[0].children[0].textContent,"3");
  assert.equal(find(root,"round-list-row round-ranking-row is-leading").length,2);
  ui.render({...state,board:[{name:"C",score:150},...state.board.slice(0,2)]},{act(){},leave(){}});
  assert.equal(find(root,"round-list-row round-ranking-row is-leading")[0].children[1].textContent,"C");
  ui.stop();
});
