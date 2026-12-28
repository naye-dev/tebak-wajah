const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"../script.js"),"utf8");

test("restore routes directly to the saved round or waiting lobby",async()=>{
  const helper=source.slice(source.indexOf("  async function openRemoteSnapshot("),
    source.indexOf("  async function refreshRemote("));
  const calls=[],remote={};
  const context={remote,roundAssetKey:"",roundRpc:async()=>({phase:"IMPERSONATE"}),
    renderRound:r=>calls.push(r.phase),renderRemote:s=>calls.push(s.status)};
  vm.runInNewContext(helper+"; this.open=openRemoteSnapshot;",context);
  await context.open({status:"waiting"});
  await context.open({status:"playing"});
  await context.open({status:"finished"});
  assert.deepEqual(calls,["waiting","IMPERSONATE","IMPERSONATE"]);
  assert.equal(remote.snapshot.status,"finished");
});
