const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"../round-ui.js"),"utf8");
function setup(options={}){
  class Element{
    constructor(tag){this.tag=tag;this.children=[];this.style={};this.dataset={};this.classList={toggle(){}};}
    append(...els){this.children.push(...els);}
    replaceChildren(...els){this.children=els;}
    setAttribute(){}
    get childElementCount(){return this.children.length;}
  }
  const root=new Element("div");
  const find=(el,id)=>el.id===id?el:el.children.map(c=>find(c,id)).find(Boolean);
  const findClass=(el,cls)=>el.className===cls?el:el.children.map(c=>findClass(c,cls)).find(Boolean);
  root.querySelector=selector=>findClass(root,selector.slice(1))||null;
  const document={createElement:t=>t==="canvas"&&options.measure?{getContext:()=>({
    font:"",measureText(word){return {width:word.length*parseFloat(this.font.split(" ")[1])*.55};}
  })}:new Element(t),getElementById:id=>id==="challengeContent"?root:find(root,id)||null};
  const listeners={};
  const window=options.measure?{getComputedStyle:()=>({fontSize:"72px",fontWeight:"700",fontFamily:"Fredoka"}),
    addEventListener:(name,fn)=>listeners[name]=fn}:{};
  const context={window,document,Date,Promise,setInterval:()=>1,clearInterval(){},confirm:()=>true};
  vm.runInNewContext(source,context);
  return {ui:context.window.FrogsRoundUI,root,listeners};
}
function state(){return {host:true,phase:"PREPARE",round:0,total:3,stage:"tight",queue:[],active:-1,
  board:[],serverMs:Date.now(),deadline:Date.now()+5000};}
function all(el){return [el,...el.children.flatMap(all)];}
function buttons(root){return all(root).filter(el=>el.tag==="button");}
test("panel names fit whole words on render and resize",()=>{
  const {ui,root,listeners}=setup({measure:true});
  const api={act:async()=>true,leave(){}};
  for(const name of ["Agus","Ucup Kacamata","Muhammad Firmansyah"]){
    ui.render({...state(),phase:"IMPERSONATE",deadline:null,active:0,queue:[{name,status:"active"}]},api);
    const el=all(root).find(e=>e.className==="board-player-name");
    el.clientWidth=260;listeners.resize();
    const size=parseFloat(el.style.fontSize);
    assert.ok(size>=32&&size<=72);
    assert.ok(Math.max(...name.split(" ").map(w=>w.length*size*.55))<=260);
  }
  ui.stop();
});
test("correct result shows answer and points once in order",()=>{
  const {ui,root}=setup();
  ui.render({...state(),phase:"ROUND_END",deadline:Date.now()+4000,
    answer:"Ucup Kacamata",winner:"Agus"}, {act:async()=>true,leave(){}});
  const turn=all(root).find(el=>el.className==="board-turn");
  assert.deepEqual(turn.children.map(el=>el.textContent),
    ["Jawaban benar","Ucup Kacamata","Agus +100 poin"]);
  assert.equal(all(root).find(el=>el.id==="projectorStatus").hidden,true);
  ui.stop();
});
test("host stage uses flexible layout without a fixed scale",()=>{
  const {ui,root}=setup();
  ui.render(state(),{act:async()=>true,leave(){}});
  const stage=all(root).find(el=>el.className==="stage");
  assert.equal(stage.style.transform,undefined);
  ui.stop();
});
test("projector keeps decisions visible and enables them only for an active turn",async()=>{
  const {ui,root}=setup(),calls=[],api={act:async a=>calls.push(a),leave(){}};
  ui.render(state(),api);
  assert.equal(buttons(root).find(b=>b.textContent==="✓ Benar").disabled,true);
  assert.ok(all(root).some(el=>el.id==="boardPrepare"));
  ui.render({...state(),phase:"BUZZ_OPEN",deadline:null,queue:[{name:"A",status:"pending"}]},api);
  assert.equal(buttons(root).some(b=>b.textContent.includes("Panggil")),false);
  ui.render({...state(),phase:"IMPERSONATE",deadline:null,active:0,queue:[{name:"A",status:"active"}]},api);
  const correct=buttons(root).find(b=>b.textContent==="✓ Benar");
  assert.equal(correct.disabled,false);
  await correct.onclick();
  assert.deepEqual(calls,["correct"]);
  assert.ok(all(root).some(el=>el.id==="projectorStatus"));
  ui.stop();
});
test("expired preparation and result advance automatically",async()=>{
  const {ui,root}=setup(),calls=[],api={act:async a=>calls.push(a),leave(){}};
  ui.render({...state(),deadline:Date.now()-1},api);
  assert.deepEqual(calls,["advance"]);
  await Promise.resolve();await Promise.resolve();await Promise.resolve();
  ui.stop();
  ui.render({...state(),phase:"ROUND_END",stage:"full",winner:"A",deadline:Date.now()-1},api);
  assert.deepEqual(calls,["advance","advance"]);
  ui.stop();
});
test("participant can raise a hand only during the open phase",async()=>{
  const {ui,root}=setup(),calls=[],api={act:async a=>calls.push(a),leave(){}};
  ui.render({...state(),host:false,you:{eligible:true}},api);
  assert.equal(buttons(root).find(b=>b.textContent==="Acungkan Jari").disabled,true);
  ui.render({...state(),host:false,phase:"BUZZ_OPEN",deadline:null,you:{eligible:true}},api);
  const hand=buttons(root).find(b=>b.textContent==="Acungkan Jari");
  assert.equal(hand.disabled,false);await hand.onclick();assert.deepEqual(calls,["buzz"]);
  ui.stop();
});
test("legacy rooms assign a pending hand without a Host click",async()=>{
  const {ui}=setup(),calls=[],api={act:async a=>calls.push(a),leave(){}};
  ui.render({...state(),version:2,phase:"BUZZ_OPEN",deadline:null,
    queue:[{name:"A",status:"pending"}]},api);
  assert.deepEqual(calls,["call"]);
  ui.stop();
});
test("wrong result takes priority over the next turn in the single status area",()=>{
  const {ui,root}=setup(),api={act:async()=>true,leave(){}};
  ui.render({...state(),phase:"IMPERSONATE",deadline:null,active:0,queue:[{name:"A",status:"active"}]},api);
  ui.render({...state(),phase:"IMPERSONATE",deadline:null,active:1,
    queue:[{name:"A",status:"wrong"},{name:"B",status:"active"}]},api);
  const banner=all(root).find(el=>el.id==="projectorStatus");
  assert.equal(banner.textContent,"Jawaban salah");
  assert.ok(banner.className.includes("status-wrong"));
  ui.stop();
});
