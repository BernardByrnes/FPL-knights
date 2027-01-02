// Independent real IndexedDB integration gate. Run from candidate root with a fresh browser profile.
import assert from "node:assert/strict";
import http from "node:http";
import { promises as fs } from "node:fs";
import { once } from "node:events";
import { join } from "node:path";
import ts from "typescript";
import { chromium } from "playwright";

const modules=new Set(["local-store","local-team-data","local-schema","local-idea","local-watch"]);
const server=http.createServer(async(req,res)=>{
  const path=new URL(req.url,"http://localhost").pathname;
  if(path==="/"){res.writeHead(200,{"Content-Type":"text/html"});res.end("<!doctype html><title>Local store integration</title>");return;}
  const name=path.slice(1);
  if(!modules.has(name)){res.writeHead(404);res.end();return;}
  try{const source=await fs.readFile(join(process.cwd(),"lib",name+".ts"),"utf8");
    const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
    res.writeHead(200,{"Content-Type":"text/javascript","Cache-Control":"no-store"});res.end(js);
  }catch{res.writeHead(500);res.end();}
});
let browser;
server.listen(0,"127.0.0.1");await once(server,"listening");
const origin="http://127.0.0.1:"+server.address().port, season="2026-2027";
const baseline={price10:50,status:"a",news:"",chanceNext:100,lastThreePoints:8,lastThreeGws:[17,18,19],
  ownership:8,nextFixtures:["GW20 ABC (H)"],xPts:8,xMins:150,window:[20,21],observedAt:100,forecastAt:100,sourceRevision:"R1"};
const changed={...baseline,price10:52,ownership:9.5,news:"Injury",status:"i",sourceRevision:"R2"};
const seedTab=async(page,s=season)=>{await page.goto(origin);await page.evaluate(async({s,baseline})=>{
  const {openLocalStore}=await import("/local-store");window.openStore=openLocalStore;window.db=await openLocalStore(s);window.base=baseline;window.notes=[];
  window.db.subscribe(k=>window.notes.push(k));window.ops={add:0,put:0,delete:0,before:0,after:0,notices:[]};
  const bc=BroadcastChannel.prototype.postMessage;BroadcastChannel.prototype.postMessage=function(v){window.ops.notices.push(v);return bc.call(this,v);};
  for(const key of ["add","put","delete"]){const orig=IDBObjectStore.prototype[key];IDBObjectStore.prototype[key]=function(...args){
    if(window.fail==="before"){window.fail=null;window.ops.before++;throw new DOMException("Denied","QuotaExceededError");}
    const r=orig.apply(this,args);window.ops[key]++;
    if(window.fail==="after"&&key==="put"){window.fail=null;r.addEventListener("success",()=>{window.ops.after++;this.transaction.abort();},{once:true});}
    return r;
  };}
},{s,baseline});};
try{
  if (process.env.FK_CHROME_PATH) browser=await chromium.launch({executablePath:process.env.FK_CHROME_PATH,headless:true,args:["--no-sandbox"]});
  else try{browser=await chromium.launch({channel:process.env.FK_CHROME_CHANNEL||"chrome",headless:true});}catch{browser=await chromium.launch({headless:true});}
  const ctx=await browser.newContext();const a=await ctx.newPage(),b=await ctx.newPage();
  await seedTab(a);await seedTab(b);
  await a.evaluate(async()=>{await window.db.addWatch(1,window.base);await window.db.addWatch(1,window.base);
    await window.db.removeWatch(1);await window.db.removeWatch(1);});
  assert.deepEqual(await a.evaluate(()=>[window.ops.add,window.ops.delete]),[1,1]);
  console.log("A12.idempotent: exactly one add and one delete for four actions");
  await Promise.all([a.evaluate(()=>window.db.addWatch(2,window.base)),b.evaluate(()=>window.db.addWatch(3,window.base))]);
  assert.deepEqual(await a.evaluate(async()=>(await window.db.readWatch()).map(r=>r.playerId).sort()),[2,3]);
  await b.waitForFunction(()=>window.notes.includes("watch"));
  const notices=await a.evaluate(()=>window.ops.notices);
  assert.ok(notices.every(n=>Object.keys(n).sort().join(",")==="season,store"));console.log("A12.two-tabs: both independent writes persisted; invalidations carry no personal rows");
  const beforeCount=await a.evaluate(()=>window.notes.length);
  await a.evaluate(()=>{window.fail="before";});await assert.rejects(a.evaluate(()=>window.db.addWatch(4,window.base)),/Nothing was saved/);
  assert.equal(await a.evaluate(()=>window.ops.before),1);assert.equal(await a.evaluate(()=>window.notes.length),beforeCount);
  const old=await a.evaluate(async()=>(await window.db.readWatch()).find(r=>r.playerId===2));
  await a.evaluate(()=>{window.fail="after";});await assert.rejects(a.evaluate(async ({old,changed})=>window.db.reviewWatch([{playerId:2,revision:old.revision,baseline:changed}],"R2"),{old,changed}),/Nothing was saved/);
  assert.equal(await a.evaluate(()=>window.ops.after),1);
  await seedTab(a);assert.deepEqual(await a.evaluate(async()=>(await window.db.readWatch()).find(r=>r.playerId===2)),old);
  const reviewed=await a.evaluate(({old,changed})=>window.db.reviewWatch([{playerId:2,revision:old.revision,baseline:changed}],"R2"),{old,changed});
  assert.deepEqual(reviewed,{updated:1,conflicts:[]});assert.equal(await a.evaluate(()=>window.ops.put),1);
  assert.deepEqual(await a.evaluate(({old,changed})=>window.db.reviewWatch([{playerId:2,revision:old.revision,baseline:changed}],"R2"),{old,changed}),{updated:0,conflicts:[2]});
  await assert.rejects(a.evaluate(({old,changed})=>window.db.reviewWatch([{playerId:2,revision:old.revision,baseline:changed}],"wrong"),{old,changed}),/Refresh/);
  assert.equal(await a.evaluate(async()=>(await window.db.readWatch()).find(r=>r.playerId===3).baseline.sourceRevision),"R1");
  assert.equal(await a.evaluate(async()=>(await window.db.readWatch()).find(r=>r.playerId===2).addedAt),old.addedAt);
  await a.evaluate(()=>window.db.addWatch(4,window.base));assert.equal(await a.evaluate(async()=>(await window.db.readWatch()).length),3);
  console.log("A12.commit-fault: before-add and after-put abort; reload, retry, stale data/revision and subset review verified");
  const team={ids:Array.from({length:15},(_,i)=>i+1),sell10:{},ft:null,bank10:null,financeGW:null,financeAt:null};
  const saved=await a.evaluate(t=>window.db.saveTeam(t,null),team);await assert.rejects(b.evaluate(t=>window.db.saveTeam(t,null),team),/changed/);
  await a.evaluate(()=>{window.fail="after";});await assert.rejects(a.evaluate(({team,saved})=>window.db.saveTeam({...team,bank10:5},saved.revision),{team,saved}),/Nothing was saved/);
  assert.deepEqual(await a.evaluate(()=>window.db.readTeam()),saved);
  await a.evaluate(rev=>window.db.clearTeam(rev),saved.revision);assert.equal(await a.evaluate(()=>window.db.readTeam()),null);
  assert.equal(await a.evaluate(async()=>(await window.db.readWatch()).length),3);
  console.log("A15.team-store: explicit save, stale writer, denied write, clear without altering watchlist");
  const now=Date.now(),gw=20,w={gw,xi:team.ids.slice(0,11),captain:1,score:60};
  const idea={targetGW:gw,horizon:1,decisionAt:now,deadline:now+60000,forecastRevision:"R2",original:[w],proposed:[{...w,captain:2}],out:[],in:[],hit:0};
  await a.evaluate(async d=>{const gate={targetGW:20,forecastRevision:"R2",confirmed:true};await window.db.trackIdea(d,gate);await window.db.trackIdea({...d,decisionAt:d.decisionAt+1},gate);},idea);
  assert.equal(await a.evaluate(async()=>(await window.db.readIdeas()).length),1);
  const ideaId=await a.evaluate(async()=>(await window.db.readIdeas())[0].ideaId);await a.evaluate(id=>window.db.removeIdea(20,id),ideaId);
  assert.equal(await a.evaluate(async()=>(await window.db.readIdeas()).length),0);
  const future=await ctx.newPage();await seedTab(future,"2027-2028");
  assert.equal(await future.evaluate(async()=>(await window.db.readWatch()).length),0);
  await assert.rejects(future.evaluate(()=>window.db.addWatch(1,{...window.base,price10:Infinity})),/Invalid/);
  await future.evaluate(()=>window.db.addWatch(1,window.base));assert.equal(await a.evaluate(async()=>(await window.db.readWatch()).length),3);
  await a.evaluate(async(s)=>{window.db.close();const raw=await new Promise(r=>{const q=indexedDB.open("fpl-knights",1);q.onsuccess=()=>r(q.result);});
    const tx=raw.transaction("watch","readwrite");tx.objectStore("watch").put({season:s,playerId:99,schemaVersion:99});await new Promise(r=>{tx.oncomplete=r;});raw.close();},season);
  await assert.rejects(a.evaluate(s=>window.openStore(s),season),/Saving unavailable/);
  assert.equal(await future.evaluate(async()=>(await window.db.readWatch()).length),1);
  await b.evaluate(()=>window.db.close());await future.evaluate(()=>window.db.close());
  await a.evaluate(async()=>{const raw=await new Promise(r=>{const q=indexedDB.open("fpl-knights",2);q.onsuccess=()=>r(q.result);});raw.close();});
  await assert.rejects(a.evaluate(s=>window.openStore(s),season),/Saving unavailable/);
  console.log("A12.isolation: foreign season survives corrupt-row and future-schema tests; invalid input is not persisted");
  const none=await browser.newContext(),page=await none.newPage();await page.addInitScript(()=>Object.defineProperty(window,"indexedDB",{get(){throw new DOMException("disabled","SecurityError");}}));
  await assert.rejects(seedTab(page),/Saving unavailable/);await none.close();await ctx.close();
  console.log("A12.disabled: unavailable IndexedDB fails visibly. Real Chromium "+browser.version());
}finally{await browser?.close();const done=once(server,"close");server.close();server.closeAllConnections();await done;}
