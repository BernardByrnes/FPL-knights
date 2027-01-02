/** A22 repeatable local module-worker workload. Nothing is written to the application.
 * Run from the project: node workers/benchmark.mjs > path/outside/repo/benchmark.json
 * This isolates solver/worker performance; production Next module delivery is a separate A21 journey.
 */
import { chromium } from "playwright";
import ts from "typescript";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { buildNativePlannerModules } from "./build-native-planner.mjs";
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
const modules=new Set(["/lib/planning","/lib/planning-lineup","/lib/planning-jobs","/lib/optimizer-validation"]);
const nativeModules=await buildNativePlannerModules();
const cache=new Map(),requests=new Map();
let listen=false,browser,browserHost,memoryTimer,stallWasm=false,wasmServed=0;
const memory=[];
function rssTree(rootPid){
  if(!Number.isInteger(rootPid)||rootPid<1)return 0;
  // The sandbox's /proc does not expose task/children. Use pid/ppid only,
  // never inspect unrelated process arguments or record their identities.
  const children=new Map(), rss=new Map();
  try{
    for(const dir of readdirSync("/proc").filter(v=>/^\d+$/.test(v))){
      try{
        const info=readFileSync("/proc/"+dir+"/status","utf8"),pid=Number(dir);
        const parent=Number(info.match(/^PPid:\s+(\d+)/m)?.[1]??0);
        const group=children.get(parent)??[];
        group.push(pid);children.set(parent,group);
        rss.set(pid,Number(info.match(/^VmRSS:\s+(\d+)/m)?.[1]??0)*1024);
      }catch{}
    }
  }catch{return 0;}
  const seen=new Set(),stack=[rootPid];let total=0;
  while(stack.length){
    const pid=stack.pop();if(seen.has(pid))continue;seen.add(pid);
    total+=rss.get(pid)??0;stack.push(...(children.get(pid)??[]));
  }
  return total;
}
function scalar(path){try{return readFileSync(path,"utf8").trim()}catch{return null}}
const server=createServer(async(req,res)=>{
  const route=new URL(req.url,"http://127.0.0.1").pathname;
  try{
    if(req.method!=="GET")throw Error();
    requests.set(route,(requests.get(route)??0)+1);
    if(route==="/"){res.setHeader("Content-Type","text/html");res.end("<!doctype html><title>A22 isolated synthetic workload</title>");return;}
    if(route.startsWith("/vendor/highs-1.16.0/planner/")){
      const source=nativeModules.get(route.slice("/vendor/highs-1.16.0/".length));
      if(!source)throw Error("Unknown native planner module");
      res.setHeader("Content-Type","text/javascript");res.end(source);return;
    }
    if(route==="/vendor/highs-1.16.0/highs.mjs"||route==="/vendor/highs-1.16.0/highs.wasm"){
      const file=route.endsWith("wasm")?"highs.wasm":"highs.mjs";
      res.setHeader("Cache-Control","no-store");
      if(file.endsWith("wasm") && stallWasm)return;
      res.setHeader("Content-Type",file.endsWith("wasm")?"application/wasm":"text/javascript");
      res.end(await readFile(resolve(pkg,file)));
      if(file.endsWith("wasm"))wasmServed++;
      return;
    }
    const key=route.replace(/\.ts$/,"");if(!modules.has(key))throw Error();
    if(!cache.has(key))cache.set(key,ts.transpileModule(await readFile(resolve(root,"."+key+".ts"),"utf8"),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText);
    res.setHeader("Content-Type","text/javascript");res.end(cache.get(key));
  }catch{res.statusCode=404;res.end();}
});
try{
  await new Promise((ok,fail)=>{server.once("error",fail);server.listen(0,"127.0.0.1",ok)});listen=true;
  const executablePath=process.env.FK_BROWSER_PATH;
  if(executablePath)browserHost=await chromium.launchServer({headless:true,executablePath});
  else try{browserHost=await chromium.launchServer({headless:true})}catch{browserHost=await chromium.launchServer({headless:true,channel:"chrome"})}
  const pid=browserHost.process().pid;
  if(process.platform==="linux"){
    const sample=()=>{const bytes=rssTree(pid);if(bytes>0)memory.push({ms:Date.now(),bytes});};
    sample();memoryTimer=setInterval(sample,100);
  }
  browser=await chromium.connect(browserHost.wsEndpoint());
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
          const start=performance.now(),startedEpoch=Date.now(),options={...opt,mode},job=mode==="transfer"?{kind:"transfer",input,revision:"fixture"}:{kind:"strategy",input,options,revision:"fixture"};
          try{
            const a=await jobs.submit(job).result;
            const valid=mode==="transfer"?a?.kind!=="unavailable"&&validateTransfer(input,a):a!==null&&validatePlan(input,options,a);
            const elapsedMs=performance.now()-start;
            samples.push({mode,iteration,warmup:iteration===0,elapsedMs,valid:!!valid,within15s:elapsedMs<15000,totalPlayers:input.players.length,budget10:mode==="transfer"?input.bank10:options.budget10,
              status:a?.status??a?.kind,startedEpoch,finishedEpoch:Date.now(),score:a?.score??a?.net,weekly:a?.weeks?.map(w=>w.score),cost10:a?.cost10,remaining10:a?.remaining10,coverage:a?.coverage,
              jsHeapBytes:performance.memory?.usedJSHeapSize??null});
          }catch(e){samples.push({mode,iteration,warmup:iteration===0,valid:false,elapsedMs:performance.now()-start,error:e.message});}
        }
      }
      return {cancelMs,samples};
    }finally{jobs.cancel();}
  },{input,opt});
  // A separate fault case proves the timer expires on a hanging real asset request,
  // instead of recording a fast injected error as a performance success.
  stallWasm=true;
  const beforeStall=requests.get("/vendor/highs-1.16.0/highs.wasm")??0;
  const timeout=await page.evaluate(async({input,opt})=>{
    const {PlanningJobs}=await import("/lib/planning-jobs");
    const jobs=new PlanningJobs(), start=performance.now();
    let message="unexpected result";
    try{await jobs.submit({kind:"strategy",input,options:{...opt,mode:"wildcard"},revision:"controlled-timeout"}).result;}
    catch(e){message=String(e.message);}
    finally{jobs.cancel();}
    return {elapsedMs:performance.now()-start,message};
  },{input,opt});
  const stalledRequests=(requests.get("/vendor/highs-1.16.0/highs.wasm")??0)-beforeStall;
  const samples=results.samples.map(s=>{
    const inRun=memory.filter(x=>x.ms>=s.startedEpoch-100&&x.ms<=s.finishedEpoch+100);
    return {...s,browserTreePeakRssBytes:inRun.length?Math.max(...inRun.map(x=>x.bytes)):null};
  });
  const report={boundary:"Real HiGHS and dedicated module Worker in Chromium; isolated workload (not Next delivery)",fixture:"synthetic formula; pinned 695 IDs",sha256:createHash("sha256").update(JSON.stringify(input)).digest("hex"),
    os:os.type()+" "+os.release(),arch:os.arch(),cpu:os.cpus()[0].model,logicalCores:os.cpus().length,availableParallelism:os.availableParallelism(),
    totalMemory:os.totalmem(),cgroupCpuMax:scalar("/sys/fs/cgroup/cpu.max"),cgroupMemoryMax:scalar("/sys/fs/cgroup/memory.max"),node:process.version,browser:browser.version(),
    highS:{version:"1.16.0",workersPerJob:1,solverThreads:1,seed:1},
    browserTreePeakRssBytes:memory.length?Math.max(...memory.map(x=>x.bytes)):null,
    memoryLimit:"Process-tree RSS sampled every 100 ms on Linux; shared pages may be counted more than once.",
    wasmRequests:requests.get("/vendor/highs-1.16.0/highs.wasm")??0,wasmServed,
    cancelMs:results.cancelMs,samples,timeout:{...timeout,stalledRequests}};
  console.log(JSON.stringify(report,null,2));
  if(!report.wasmServed||samples.some(s=>!s.valid||!s.within15s)||stalledRequests!==1||
     !/timed out/i.test(timeout.message)||timeout.elapsedMs<14900||timeout.elapsedMs>=16000)process.exitCode=1;
}finally{
  if(memoryTimer)clearInterval(memoryTimer);
  if(browser)await browser.close();
  if(browserHost)await browserHost.close();
  if(listen){server.closeAllConnections();await new Promise((ok,fail)=>server.close(e=>e?fail(e):ok()));}
}
