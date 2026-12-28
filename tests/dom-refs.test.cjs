const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
test("static script element references exist in the game page",()=>{
  const read=name=>fs.readFileSync(path.join(__dirname,"..",name),"utf8");
  const html=read("tebak-wajah.html")+read("frogs-header.js"),script=read("script.js");
  const ids=new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g),m=>m[1]));
  const refs=Array.from(script.matchAll(/\$\("([^"]+)"\)/g),m=>m[1]);
  // Created by the live round renderer.
  ids.add("roundError");
  assert.deepEqual([...new Set(refs)].filter(id=>!ids.has(id)),[]);
});
