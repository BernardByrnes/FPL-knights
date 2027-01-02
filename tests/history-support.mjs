import {fork} from "node:child_process";
import {mkdtemp,mkdir,rm,readdir,readFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
import {expect} from "vitest";
import {readWinner} from "../lib/history-store.mjs";

const cli=fileURLToPath(new URL("../scripts/history.mjs",import.meta.url));
const preload=new URL("./history-fixture.mjs",import.meta.url).href;
const instant=Date.UTC(2032,1,2,9), base={now:instant,seasonAt:instant-1800000,deadline:instant+21600000,sourceAt:instant-3600000};
function invoke(store,params={},mode="capture",onEvent=()=>{}){
  return new Promise((resolve,reject)=>{
    const child=fork(cli,[mode],{execArgv:["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON","--import",preload],stdio:["ignore","pipe","pipe","ipc"],
      env:{...process.env,NODE_ENV:"test",FK_HISTORY_DIR:store,FK_TEST_RUN:JSON.stringify({...base,...params})}});
    let out="",err="";const events=[];
    child.stdout.on("data",s=>out+=s);child.stderr.on("data",s=>err+=s);
    child.on("message",event=>{events.push(event);onEvent(event,child)});
    const stop=setTimeout(()=>{child.kill();reject(Error("history CLI timeout"))},20000);
    child.once("error",e=>{clearTimeout(stop);reject(e)});
    child.once("close",(code,signal)=>{clearTimeout(stop);resolve({code,signal,out,err,events})});
  });
}
async function scratch(run){
  const root=await mkdtemp(join(tmpdir(),"fk-history-test-")),dir=join(root,"store");await mkdir(dir,{mode:0o700});
  try{await run(dir)}finally{await rm(root,{recursive:true,force:true})}
}
const winner=dir=>readWinner(dir,"2026-2027",20);
const contents=async dir=>(await readdir(join(dir,"2026-2027","gw-20"))).sort();
const status=r=>JSON.parse(r.out.trim()).status;
const filesDigest=async()=>createHash("sha256").update(await readFile("public/data/season.json")).digest("hex");
function success(r,fetched=true){
  expect(r.err).toBe("");expect(r.code).toBe(0);expect(r.events).toEqual(expect.arrayContaining(fetched?["season","metadata","pinned-csv"]:["season"]));expect(r.out).not.toMatch(/https?:\/\/|sourceRevision|sourceCommit|"roster"|\.csv|\.json/);
}
export {base,invoke,scratch,winner,contents,status,filesDigest,success};
