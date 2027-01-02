/** A22 repeatable local module-worker workload. Nothing is written to the application.
 * Run from the project: node workers/benchmark.mjs > path/outside/repo/benchmark.json
 * This isolates solver/worker performance; production Next module delivery is a separate A21 journey.
 */
import { chromium } from "playwright";
import ts from "typescript";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const require=createRequire(import.meta.url),pkg=dirname(require.resolve("highs/runtime"));
const dataset=JSON.parse(await readFile(resolve(root,"public/data/season.json"),"utf8"));
if(dataset.players.length!==695)throw Error("The fixed A22 fixture must contain all 695 pinned IDs.");
const gw=[20,21,22,23,24];
const players=dataset.players.map(p=>({id:p.id,team:p.team,position:p.position,status:p.status,chanceNext:p.chanceNext,
    price10:p.price==null?null:Math.round(p.price*10),sell10:null,
    points:gw.map((_,j)=>2+((7*p.id+3*j)%70)/10),minutes:gw.map((_,j)=>60+((p.id+j)%31))}));
const quotas=[2,5,5,3],roles=["Goalkeeper","Defender","Midfielder","Forward"],owned=[],clubs=new Map();
for(const [r,quota] of quotas.entries()){
  let need=quota;
  const pool=players.filter(p=>p.position===roles[r]&&p.price10>0&&p.status==="a"&&p.chanceNext!==0).sort((a,b)=>a.id-b.id);
  for(const p of pool)if(need&&(clubs.get(p.team)??0)<3){clubs.set(p.team,(clubs.get(p.team)??0)+1);owned.push(p.id);p.sell10=p.price10;need--;}
  if(need)throw Error("No legal synthetic saved team.");
}
const input={season:dataset.season,gw,owned,players,ft:1,bank10:5,financeGW:20,maxMoves:2};
const opt={budget10:1060,formation:"auto",lock:[],exclude:[],avoid:[],noDoubts:false,minMinutes:0};
const modules=new Set(["/lib/planning","/lib/planning-lineup","/lib/planning-jobs","/lib/optimizer-validation","/lib/optimizer-engine","/workers/planner.worker","/workers/protocol"]);
const cache=new Map(),requests=new Map();let listen=false,browser;
const server=createServer(async(req,res)=>{
  const route=new URL(req.url,"http://127.0.0.1").pathname;
  try{
    if(req.method!=="GET")throw Error();
    requests.set(route,(requests.get(route)??0)+1);
    if(route==="/"){res.setHeader("Content-Type","text/html");res.end("<!doctype html><title>A22 isolated synthetic workload</title>");return;}
    if(route==="/vendor/highs-1.16.0/highs.mjs"||route==="/vendor/highs-1.16.0/highs.wasm"){
      const file=route.endsWith("wasm")?"highs.wasm":"highs.mjs";
      res.setHeader("Content-Type",file.endsWith("wasm")?"application/wasm":"text/javascript");
      res.end(await readFile(resolve(pkg,file)));return;
    }
    const key=route.replace(/\.ts$/,"");if(!modules.has(key))throw Error();
    if(!cache.has(key))cache.set(key,ts.transpileModule(await readFile(resolve(root,"."+key+".ts"),"utf8"),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText);
    res.setHeader("Content-Type","text/javascript");res.end(cache.get(key));
  }catch{res.statusCode=404;res.end();}
});
try{
  await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",ok)});listen=true;
  const executablePath=process.env.FK_BROWSER_PATH;
  if(executablePath)browser=await chromium.launch({headless:true,executablePath});
  else try{browser=await chromium.launch({headless:true})}catch{browser=await chromium.launch({headless:true,channel:"chrome"})}
  const page=await browser.newPage();
  await page.goto("http://127.0.0.1:"+server.address().port);
  const results=await page.evaluate(async({input,opt})=>{
    const {PlanningJobs}=await import("/lib/planning-jobs"),{validatePlan}=await import("/lib/optimizer-validation"),{validateTransfer}=await import("/lib/planning");
    const jobs=new PlanningJobs(),samples=[];
    try{
      // A cancellable job must not block a subsequent main-thread event.
      const ctl=jobs.submit({kind:"strategy",input,options:{...opt,mode:"wildcard"},revision:"cancel"}).result.catch(e=>e.message);
      await new Promise(r=>setTimeout(r,65));const click=performance.now();jobs.cancel();const message=await ctl;const cancelMs=performance.now()-click;
      if(cancelMs>500||!String(message).includes("cancelled"))throw Error("Cancellation did not acknowledge within 500 ms.");
      for(const mode of ["bestXI","freeHit","wildcard","transfer"]){
        for(let iteration=0;iteration<4;iteration++){
          const start=performance.now(),options={...opt,mode},job=mode==="transfer"?{kind:"transfer",input,revision:"fixture"}:{kind:"strategy",input,options,revision:"fixture"};
          try{
            const a=await jobs.submit(job).result;
            const valid=mode==="transfer"?a?.kind!=="unavailable"&&validateTransfer(input,a):a!==null&&validatePlan(input,options,a);
            const elapsedMs=performance.now()-start;
            samples.push({mode,iteration,warmup:iteration===0,elapsedMs,valid:!!valid,within15s:elapsedMs<15000,totalPlayers:input.players.length,budget10:mode==="transfer"?input.bank10:options.budget10,
              status:a?.status??a?.kind,score:a?.score??a?.net,weekly:a?.weeks?.map(w=>w.score),cost10:a?.cost10,remaining10:a?.remaining10,coverage:a?.coverage,
              jsHeapBytes:performance.memory?.usedJSHeapSize??null});
          }catch(e){samples.push({mode,iteration,warmup:iteration===0,valid:false,elapsedMs:performance.now()-start,error:e.message});}
        }
      }
      return {cancelMs,samples};
    }finally{jobs.cancel();}
  },{input,opt});
  const report={boundary:"Real HiGHS and dedicated module Worker in Chromium; isolated workload (not Next delivery)",fixture:"synthetic formula; pinned 695 IDs",sha256:createHash("sha256").update(JSON.stringify(input)).digest("hex"),
    os:os.type()+" "+os.release(),arch:os.arch(),cpu:os.cpus()[0].model,logicalCores:os.cpus().length,totalMemory:os.totalmem(),node:process.version,browser:browser.version(),
    wasmRequests:requests.get("/vendor/highs-1.16.0/highs.wasm")??0,...results};
  console.log(JSON.stringify(report,null,2));
  if(!report.wasmRequests||results.samples.some(s=>!s.valid||!s.within15s))process.exitCode=1;
}finally{if(browser)await browser.close();if(listen)await new Promise((ok,fail)=>server.close(e=>e?fail(e):ok()));}
