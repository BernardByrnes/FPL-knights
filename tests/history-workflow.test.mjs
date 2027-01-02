import { test, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import yaml from "js-yaml";
import { base, scratch, winner } from "./history-support.mjs";

const shell=fileURLToPath(new URL("../scripts/history-job.mjs",import.meta.url));
const preload=new URL("./history-fixture.mjs",import.meta.url).href;
const allowed={
  FK_HISTORY_ENABLED:"1",FK_HISTORY_DEFAULT_BRANCH:"main",
  GITHUB_EVENT_NAME:"schedule",GITHUB_REF_PROTECTED:"true",GITHUB_REF:"refs/heads/main"
};
function launch(dir, delta={}, fixture={}) {
  return new Promise((resolve,reject)=>{
    const env={...process.env,...allowed,...delta,NODE_ENV:"test",FK_HISTORY_DIR:dir,FK_TEST_RUN:JSON.stringify({...base,...fixture})};
    const child=fork(shell,[],{env,stdio:["ignore","pipe","pipe","ipc"],execArgv:["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON","--import",preload]});
    let out="",err="";const calls=[];
    child.stdout.on("data",s=>out+=s);
    child.stderr.on("data",s=>err+=s);
    child.on("message",s=>calls.push(s));
    const retained=setTimeout(()=>{child.kill();reject(Error("Private history job timeout"));},25000);
    child.once("error",error=>{clearTimeout(retained);reject(error);});
    child.once("close",code=>{clearTimeout(retained);resolve({code,out,err,calls});});
  });
}

test("A05.workflow: private runner is default-off and the ordinary refresh is independent",async()=>{
  const read=async name=>yaml.load(await readFile(new URL("../.github/workflows/"+name+".yml",import.meta.url),"utf8"));
  const workflow=await read("private-history");
  expect(workflow.on).toEqual({schedule:[{cron:"17 * * * *"}],workflow_dispatch:null});
  expect(workflow.permissions).toEqual({contents:"read"});
  expect(workflow.concurrency).toEqual({group:"fk-private-forecast-history","cancel-in-progress":false});
  expect(Object.keys(workflow.jobs)).toEqual(["private-history"]);
  const job=workflow.jobs["private-history"];
  expect(job.if).toMatch(/vars\.FK_HISTORY_ENABLED == '1' && github\.ref_protected && github\.ref == format\('refs\/heads\/\{0\}', github\.event\.repository\.default_branch\)/);
  expect(job["runs-on"]).toEqual(["self-hosted","fk-history"]);
  expect(job.env).toEqual({
    FK_HISTORY_ENABLED:"${{ vars.FK_HISTORY_ENABLED }}",
    FK_HISTORY_DEFAULT_BRANCH:"${{ github.event.repository.default_branch }}"
  });
  expect(job.steps).toEqual([
    {uses:"actions/checkout@v4",with:{"persist-credentials":false}},
    {uses:"actions/setup-node@v4",with:{"node-version":24}},
    {run:"npm ci --ignore-scripts --no-audit --no-fund"},
    {name:"Capture and score in operator-owned private storage",run:"node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/history-job.mjs"},
  ]);
  const refresh=await read("refresh-data");
  expect(refresh.on.schedule).toEqual([{cron:"30 8,18 * * *"}]);
  expect(JSON.stringify(refresh)).not.toMatch(/FK_HISTORY|history\.mjs|private-history/);
});
test("A05.dry-job: disabled, wrong ref, unprotected and unsupported dispatch touch no feed or store",async()=>{
  for(const delta of [{FK_HISTORY_ENABLED:""},{GITHUB_REF:"refs/heads/topic"},{GITHUB_REF_PROTECTED:"false"},{GITHUB_EVENT_NAME:"pull_request"},{FK_HISTORY_DEFAULT_BRANCH:""}]){
    const r=await launch("/must-not-be-opened",delta);
    expect(r).toEqual({code:0,out:'{"status":"disabled"}\n',err:"",calls:[]});
  }
  const missing=await launch("",{GITHUB_EVENT_NAME:"workflow_dispatch"});
  expect(missing).toEqual({code:0,out:'{"mode":"capture","status":"disabled"}\n',err:"",calls:[]});
});
test("A05.dry-allowed: trusted manual rehearsal writes to scratch only and logs no private data",async()=>scratch(async dir=>{
  const r=await launch(dir,{GITHUB_EVENT_NAME:"workflow_dispatch"});
  expect(r.code).toBe(0);
  expect(r.err).toBe("");
  expect(r.calls).toEqual(["season","metadata","pinned-csv"]);
  expect(JSON.parse(r.out)).toMatchObject({mode:"capture",status:"captured",gw:20});
  expect(r.out).not.toMatch(/https?:\/\/|roster|captains|sourceRevision|\.json|fpl-knights-forbidden/);
  const published=await winner(dir);
  expect(published?.capture.originGW).toBe(20);
  expect(published?.committedAt).toBeLessThan(base.deadline);
  await expect(readFile(join(dir,"summary.json"),"utf8")).rejects.toMatchObject({code:"ENOENT"});
}),40000);
