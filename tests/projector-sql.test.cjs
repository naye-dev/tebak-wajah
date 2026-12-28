const test=require("node:test");
const fs=require("node:fs/promises");
const path=require("node:path");
const {PGlite}=require("@electric-sql/pglite");
const {pgcrypto}=require("@electric-sql/pglite/contrib/pgcrypto");
test("projector flow and tie-break SQL smoke tests",async()=>{
  const db=new PGlite({extensions:{pgcrypto}});
  try{
    await db.exec("create schema extensions; create role anon; create role authenticated;");
    for(const file of ["supabase-setup.sql","frogs-rounds.sql","tests/rounds-smoke.sql","tests/flow-smoke.sql"])
      await db.exec(await fs.readFile(path.join(__dirname,"..",file),"utf8"));
  }finally{await db.close();}
});
