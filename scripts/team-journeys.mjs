/** A15 browser replay on a disposable copy of the actual built Next app.
 * Run from the exact candidate after npm run build. No live provider. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { chromium, expect } from "playwright/test";

const root=process.cwd(), now=Date.now();
const evidence=process.env.FK_QA_DIR?resolve(process.env.FK_QA_DIR):await mkdtemp(join(tmpdir(),"fk-team-A15-evidence-"));
await mkdir(evidence,{recursive:true});
const {plannerFixture}=await import(pathToFileURL(resolve(root,"scripts/planner-qa-fixture.mjs")));
const input=await plannerFixture({guide:process.env.FK_PLANNER_GUIDE,root,now});
const first=input.ids[0], second=input.ids[1], old=input.ids.at(-1);
const alternate=[...input.ids.slice(0,-1),16], wrong=input.season.players.find(p=>!input.ids.includes(p.id)&&p.id!==16&&p.position==="Defender");
assert.ok(wrong);
const oldWrongName=wrong.name;
input.season.players=input.season.players.map(p=>
  [first,second].includes(p.id)?{...p,name:"QA Namesake",fullName:"QA Namesake"}:
  p.id===wrong.id?{...p,name:"QA Wrong Role",fullName:"QA Wrong Role"}:p);
input.csv=input.csv.split("\n").map((line,i)=>i===0?line:
  line.startsWith('"'+first+'",')?line.replace('"Planner 01"','"QA Namesake"'):
  line.startsWith('"'+second+'",')?line.replace('"Planner 02"','"QA Namesake"'):
  line.startsWith('"'+wrong.id+'",')?line.replace('"'+oldWrongName.replaceAll('"','""')+'"','"QA Wrong Role"'):line).join("\n");
const season=input.season.season;
const label=id=>{const p=input.season.players.find(x=>x.id===id);assert.ok(p);return p.name+" ("+p.team+")";};
const display=id=>input.season.players.find(x=>x.id===id).name;
assert.notEqual(label(first),label(second));
const bind=server=>new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",()=>ok(server.address().port));});
const close=server=>new Promise((ok,fail)=>{server.close(error=>error?fail(error):ok());server.closeAllConnections();});
const gate=new Map(), calls=[], checks=[];
const provider=createServer(async(req,res)=>{
  try{
    assert.equal(req.url,"/v1/published-picks");assert.equal(req.method,"POST");
    let raw="";for await(const c of req){raw+=c;if(raw.length>1024)throw Error("request too large");}
    const body=JSON.parse(raw);
    assert.deepEqual(Object.keys(body).sort(),["entryId","season","throughGw"]);
    assert.equal(body.season,season);
    const pending=gate.get(body.entryId);assert.ok(pending,"Unexpected synthetic lookup");
    calls.push({case:pending.tag,fields:Object.keys(body).sort(),throughGw:body.throughGw});
    pending.arrived();
    const response=await pending.answer;
    res.setHeader("Content-Type","application/json");
    res.end(JSON.stringify(response));
  }catch{res.statusCode=400;res.end('{"error":"unexpected_request"}');}
});
const providerPort=await bind(provider);
function hold(tag,ids,gw=36){
  const entryId=String(1000000000+gate.size+1);
  let arrived,respond;
  const ready=new Promise(resolve=>{arrived=resolve;});
  const answer=new Promise(resolve=>{respond=resolve;});
  gate.set(entryId,{tag,arrived,answer});
  return {entryId,tag,ready,release:()=>respond({season,gw,ids})};
}
let scratch,server,exit,browser,page,log="";
try{
  const reservation=createServer(), port=await bind(reservation);await close(reservation);
  const url="http://127.0.0.1:"+port;
  scratch=await mkdtemp(join(tmpdir(),"fk-team-next-"));
  await Promise.all([".next","public","package.json","next.config.ts","tsconfig.json"].map(name=>
    cp(resolve(root,name),join(scratch,name),{recursive:true,filter:src=>!src.startsWith(resolve(root,".next/cache"))})));
  await symlink(resolve(root,"node_modules"),join(scratch,"node_modules"),process.platform==="win32"?"junction":"dir");
  const seasonPath=join(scratch,"public/data/season.json");
  await writeFile(seasonPath,JSON.stringify(input.season));
  await writeFile(join(evidence,"inputs.json"),JSON.stringify(input));
  await writeFile(join(evidence,"inputs-start.json"),JSON.stringify(input));
  server=spawn(process.execPath,["--import",resolve(root,"scripts/planner-qa-preload.mjs"),resolve(root,"node_modules/next/dist/bin/next"),"start","-H","127.0.0.1","-p",String(port)],{
    cwd:scratch,env:{...process.env,NEXT_TELEMETRY_DISABLED:"1",FK_QA_DIR:evidence,FK_TEAM_PROVIDER_ENABLED:"1",
      FK_TEAM_PROVIDER_ORIGIN:"https://qa-only.fpl-provider.invalid",FK_PLANNER_PROVIDER_TARGET:"http://127.0.0.1:"+providerPort},windowsHide:true});
  server.stdout.on("data",b=>log+=b);server.stderr.on("data",b=>log+=b);
  exit=new Promise(ok=>server.once("exit",ok));
  let ready=false;
  for(let i=0;i<90;i++){
    if(server.exitCode!==null)throw Error("Production server exited: "+log.slice(-1000));
    try{const r=await fetch(url,{signal:AbortSignal.timeout(10000)});await r.text();if(r.status===200){ready=true;break;}}catch{}
    await new Promise(r=>setTimeout(r,250));
  }
  assert.ok(ready,"Production app did not reach 200");
  browser=await chromium.launch({headless:true,executablePath:process.env.FK_QA_BROWSER||process.env.FK_CHROME_PATH||undefined,channel:process.env.FK_QA_CHANNEL||undefined});
  const context=await browser.newContext({viewport:{width:1440,height:1000}});
  page=await context.newPage();page.setDefaultTimeout(10000);
  const network=[],errors=[];
  page.on("pageerror",e=>errors.push(e.message));page.on("request",r=>{
    const u=new URL(r.url());
    if(u.origin===url&&r.method()==="POST"){
      const payload=r.postDataJSON();
      network.push({path:u.pathname,fields:Object.keys(payload??{}),urlHasId:!!u.search});
      assert.equal(u.pathname,"/api/team-lookup");
      assert.deepEqual(Object.keys(payload??{}),["entryId"]);
    }
  });
  await page.clock.install({time:now});
  await page.addInitScript(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      const result=put.apply(this,args);
      if(window.__denyTeamPut&&this.name==="teams"){
        window.__denyTeamPut=false;
        result.addEventListener("success",()=>this.transaction.abort(),{once:true});
      }
      return result;
    };
  });
  const b=(name,scope=page)=>scope.getByRole("button",{name,exact:true});
  const squad=page.getByRole("region",{name:"Squad",exact:true});
  const preview=page.getByRole("region",{name:"Published squad preview",exact:true});
  const draft=squad.getByRole("list",{name:"Draft squad",exact:true}), saved=squad.getByRole("list",{name:"Saved squad",exact:true});
  const ids=locator=>locator.locator("[data-team-player]").evaluateAll(xs=>xs.map(x=>Number(x.dataset.teamPlayer)));
  const nav=name=>b(name,page.getByRole("navigation",{name:"Analysis",exact:true})).click();
  const toSquad=async()=>{await nav("My Team");await b("Squad",page.getByRole("group",{name:"My Team tools"})).click();await expect(squad).toBeVisible();};
  const search=squad.getByLabel("Search squad players",{exact:true}), bank=squad.getByLabel("Bank (£m)",{exact:true});
  const openFinance=async()=>{const details=squad.getByText("Financial inputs (optional)",{exact:true});
    if(!(await details.evaluate(el=>el.parentElement.open)))await details.click();};
  const open=async()=>{const build=b("Build squad",squad),edit=b("Edit team",squad);if(await build.count())await build.click();else if(await edit.count())await edit.click();};
  async function select(id,verb="Add"){
    await search.fill(display(id));await b(verb+" "+label(id),squad).click();
  }
  const readRows=async()=>{let timer;try{return await Promise.race([page.evaluate(()=>new Promise((ok,fail)=>{
    const open=indexedDB.open("fpl-knights");open.onerror=()=>fail(open.error);
    open.onsuccess=()=>{const db=open.result, tx=db.transaction(["teams","watch"],"readonly"),team=tx.objectStore("teams").getAll(),watch=tx.objectStore("watch").getAll();
      tx.oncomplete=()=>{db.close();ok({team:team.result,watch:watch.result});};
      tx.onabort=()=>{db.close();fail(tx.error);};};
  })),new Promise((_,no)=>{timer=setTimeout(()=>no(Error("IndexedDB evidence read timed out")),5000);})]);}finally{clearTimeout(timer);}};
  async function start(pending){
    await squad.getByLabel("Team ID",{exact:true}).fill(pending.entryId);
    await b("Look up team",squad).click();
    let timer;try{await Promise.race([pending.ready,new Promise((_,no)=>{timer=setTimeout(()=>no(Error("Provider did not receive "+pending.entryId)),3500);})]);}
    finally{clearTimeout(timer);}
    console.log("A15 provider received",pending.tag);
  }
  async function release(pending){
    const responded=page.waitForResponse(r=>r.url().endsWith("/api/team-lookup")&&r.request().postDataJSON()?.entryId===pending.entryId);
    pending.release();const response=await responded;assert.equal(response.status(),200);
    // Native network response is observed here; subsequent UI expectations prove processing.
    console.log("A15 provider returned",pending.tag);
  }

  await page.goto(url);console.log("A15 actual Next page loaded");
  await nav("Player explorer");
  await page.getByLabel("Search players",{exact:true}).fill(display(first));
  await b("Watch "+label(first)).click();
  await expect(b("Unwatch "+label(first))).toHaveAttribute("aria-pressed","true");
  await toSquad();await open();console.log("A15 Watch stored; squad editor opened");
  await select(first);await select(second);
  await expect(draft).toContainText(display(first));
  assert.deepEqual(await ids(draft),[first,second]);
  await b("Save team",squad).click();await expect(squad.getByText(/Correct the roster/)).toBeVisible();
  for(const id of input.ids.slice(2))await select(id);console.log("A15 15 distinct IDs selected");
  await b("Swap "+label(old),squad).click();
  await squad.getByRole("combobox",{name:"Position",exact:true}).selectOption("Defender");
  await select(wrong.id,"Select");
  await expect(squad.getByRole("list",{name:"Roster issues"})).toContainText("Select 3 in Forward.");
  await b("Save team",squad).click();assert.equal((await readRows()).team.length,0);console.log("A15 wrong formation rejected");
  await b("Swap "+label(wrong.id),squad).click();
  await squad.getByRole("combobox",{name:"Position",exact:true}).selectOption("Forward");await select(old,"Select");
  assert.deepEqual(await ids(draft),input.ids);
  await openFinance();await bank.fill("1.6");await b("Save team",squad).click();await expect(saved).toBeVisible();
  const original=(await readRows()).team[0];assert.equal(original.bank10,16);assert.deepEqual(original.ids,input.ids);
  await page.reload({waitUntil:"domcontentloaded"});await toSquad();assert.deepEqual(await ids(saved),input.ids);
  await open();await b("Remove "+label(old),squad).click();await b("Cancel",squad).click();assert.deepEqual(await ids(saved),input.ids);
  await open();await openFinance();await bank.fill("2.6");
  console.log("A15 manual lifecycle passed");
  checks.push("manual namesakes and ordered numeric identity; invalid 15-player formation rejected; correction, explicit save, reload and cancel");

  // Native, same-origin fetch plus actual Next route with test-owned provider, no fetch interception.
  const native=hold("native",alternate);await start(native);await release(native);await expect(preview).toBeVisible();
  await b("Cancel preview",preview).click();await expect(bank).toHaveValue("2.6");
  // Make even aborted fetches finish to prove the generation guard, not only AbortController, rejects stale server responses.
  await page.evaluate(()=>{const raw=window.fetch.bind(window);window.fetch=(info,init)=>raw(info,typeof info==="string"&&info.startsWith("/api/team-lookup")?{...init,signal:undefined}:init);});
  for(const olderFirst of [true,false]){
    const a=hold(olderFirst?"A-first":"A-last",input.ids,35), newer=hold("B-current",alternate,36);
    await start(a);await start(newer);
    if(olderFirst){await release(a);await expect(squad.getByText("Looking up the latest published squad…")).toBeVisible();}
    await release(newer);await expect(preview).toContainText("Latest published picks returned: GW36");
    if(!olderFirst){await release(a);await expect(preview).not.toContainText("Latest published picks returned: GW35");}
    assert.deepEqual(await ids(draft),input.ids);
    await b("Cancel preview",preview).click();await expect(bank).toHaveValue("2.6");
  }
  console.log("A15 native and competing lookup passed");
  checks.push("native provider delivery; both A/B release orders; cancel preserves manual draft");
  const edited=hold("draft-revision",alternate);await start(edited);await bank.fill("2.7");await release(edited);
  await expect(preview).toHaveCount(0);assert.deepEqual(await ids(draft),input.ids);
  const navPending=hold("navigation",alternate);await start(navPending);await nav("Overview");await toSquad();await release(navPending);
  await openFinance();await expect(bank).toHaveValue("2.7");await expect(preview).toHaveCount(0);
  const gwPending=hold("gameweek-refresh",alternate);await start(gwPending);
  const changed={...input.season,updatedAt:new Date(Date.parse(input.season.updatedAt)+1000).toISOString(),
    nextGameweek:38,deadline:input.season.roundDeadlines.find(x=>x.gw===38).deadline,
    fixtures:input.season.fixtures.filter(f=>f.gw===38),fixtureCoverage:{38:"complete"}};
  await writeFile(seasonPath,JSON.stringify(changed));await writeFile(join(evidence,"inputs.json"),JSON.stringify({...input,season:changed}));
  const refreshed=page.waitForResponse(r=>r.status()===200&&r.request().headers().rsc==="1");
  await page.clock.fastForward(301000);await refreshed;
  await expect(squad.getByText(/Financial inputs not confirmed for GW38/)).toBeVisible();await release(gwPending);
  await expect(preview).toHaveCount(0);assert.deepEqual(await ids(draft),input.ids);await expect(bank).toHaveValue("2.7");
  console.log("A15 all stale lookups rejected");
  checks.push("late provider response rejected after manual draft edit, tab leave/return and actual RSC GW change; data retained");

  const use=hold("use-and-failed-save",alternate);await start(use);await release(use);
  await b("Use this squad",preview).click();assert.deepEqual(await ids(draft),alternate);await expect(bank).toHaveValue("");
  await page.evaluate(()=>{window.__denyTeamPut=true;});
  await b("Save team",squad).click();await expect(squad.getByText(/Team not saved. Your previous team/)).toBeVisible();
  assert.deepEqual(await ids(draft),alternate);assert.deepEqual((await readRows()).team[0],original);
  await page.reload({waitUntil:"domcontentloaded"});await toSquad();assert.deepEqual(await ids(saved),input.ids);
  await b("Clear team",squad).click();await b("Keep team",squad).click();assert.deepEqual(await ids(saved),input.ids);
  await b("Clear team",squad).click();await b("Confirm clear team",squad).click();
  await expect(squad.getByText(/Team cleared. Your watchlist/)).toBeVisible();
  assert.equal((await readRows()).team.length,0);assert.deepEqual((await readRows()).watch.map(w=>w.playerId),[first]);
  await page.reload({waitUntil:"domcontentloaded"});await toSquad();await expect(b("Build squad",squad)).toBeVisible();
  await nav("Player explorer");await b("Watchlist (1)",page.getByRole("group",{name:"Player tools"})).click();
  await expect(page.getByRole("region",{name:"Watchlist"}).getByRole("button",{name:"Unwatch "+label(first)})).toBeVisible();
  assert.equal(network.length,calls.length,"unexpected write or missing provider request");
  assert.ok(network.every(r=>r.path==="/api/team-lookup"&&!r.urlHasId&&r.fields.join()==="entryId"));
  assert.deepEqual(errors,[]);
  assert.deepEqual(calls.map(c=>c.case),["native","A-first","B-current","A-last","B-current","draft-revision","navigation","gameweek-refresh","use-and-failed-save"]);
  assert.ok(calls.every(c=>c.fields.join(",")==="entryId,season,throughGw" && Number.isInteger(c.throughGw)));
  checks.push("A15.minimum-network-contract: exactly nine tagged lookups, only entryId in the browser POST body, only public season/throughGw added on the controlled server; no identifiers in URLs or other writes");
  checks.push("Use only alters draft and clears money; abort after actual IDB put preserves draft and old record, reload restores old team; confirmed clear preserves Watch");
  await writeFile(join(evidence,"a15-production.json"),JSON.stringify({checks,calls,network,chromium:browser.version()},null,2));
  console.log("A15 production Next browser PASS:",checks.join("; "));
  await context.close();
}catch(error){
  await writeFile(join(evidence,"failure.txt"),String(error?.stack??error));
  if(page)await writeFile(join(evidence,"failure-aria.txt"),await page.locator("body").ariaSnapshot().catch(()=>"unavailable"));
  throw error;
}finally{
  await browser?.close();
  server?.kill();
  if(exit){let timer;try{await Promise.race([exit,new Promise((_,no)=>{timer=setTimeout(()=>no(Error("Next did not stop")),5000);})]);}finally{clearTimeout(timer);}}
  await close(provider);await writeFile(join(evidence,"server.log"),log);
  if(scratch){assert.equal(dirname(scratch),resolve(tmpdir()));assert.ok(basename(scratch).startsWith("fk-team-next-"));await rm(scratch,{recursive:true});}
}
