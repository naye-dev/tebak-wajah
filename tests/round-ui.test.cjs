const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"../round-ui.js"),"utf8");
function setup(){
  class Element{
    constructor(tag){this.tag=tag;this.children=[];this.style={};this.dataset={};this.classList={toggle(){}};}
    append(...els){this.children.push(...els);}
    replaceChildren(...els){this.children=els;}
    setAttribute(){}
    get childElementCount(){return this.children.length;}
  }
  const root=new Element("div");
  const document={createElement:t=>new Element(t),getElementById:id=>id==="challengeContent"?root:null};
  const context={window:{},document,Date,Promise,setInterval:()=>1,clearInterval(){},confirm:()=>true};
  vm.runInNewContext(source,context);
  return {ui:context.window.FrogsRoundUI,root};
}
function state(){return {host:true,phase:"PREPARE",round:0,total:3,stage:"tight",queue:[],active:-1,
  board:[],serverMs:Date.now(),deadline:Date.now()+5000};}
function all(el){return [el,...el.children.flatMap(all)];}
function buttons(root){return all(root).filter(el=>el.tag==="button");}
test("projector shows only actions for the current phase",async()=>{
  const {ui,root}=setup(),calls=[],api={act:async a=>calls.push(a),leave(){}};
  ui.render(state(),api);
  assert.equal(buttons(root).some(b=>b.textContent==="Benar"),false);
  ui.render({...state(),phase:"BUZZ_OPEN",deadline:null,queue:[{name:"A",status:"pending"}]},api);
  assert.equal(buttons(root).some(b=>b.textContent.includes("Panggil")),false);
  ui.render({...state(),phase:"IMPERSONATE",deadline:null,active:0,queue:[{name:"A",status:"active"}]},api);
  await buttons(root).find(b=>b.textContent==="Benar").onclick();
  assert.deepEqual(calls,["correct"]);
  assert.ok(all(root).some(el=>el.textContent==="A mengacungkan jari"));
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
