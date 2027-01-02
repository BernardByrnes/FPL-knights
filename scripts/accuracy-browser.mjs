import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const day=86_400_000;
const readSummary=async filename=>JSON.parse(await readFile(filename,"utf8"));
function runCLI({root,cwd,archive,caseOptions,mode}) {
  const script=join(root,"scripts/history.mjs");
  const preload=pathToFileURL(join(root,"tests/history-fixture.mjs")).href;
  return new Promise((resolveRun,reject)=>{
    const env={...process.env,FK_HISTORY_DIR:archive,FK_ACCURACY_SUMMARY_URL:"",NODE_ENV:"test",FK_TEST_RUN:JSON.stringify(caseOptions)};
    const p=fork(script,[mode],{cwd,env,windowsHide:true,execArgv:["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON","--import",preload],stdio:["ignore","pipe","pipe","ipc"]});
    let out="",err="";const calls=[];
    p.stdout.on("data",data=>out+=data);
    p.stderr.on("data",data=>err+=data);
    p.on("message",label=>calls.push(label));
    const timeout=setTimeout(()=>{p.kill();reject(Error("Timed out preparing synthetic forecast history"));},25_000);
    p.on("error",error=>{clearTimeout(timeout);reject(error);});
    p.on("close",code=>{clearTimeout(timeout);try{
      assert.equal(code,0,"History fixture CLI failure: "+err);
      assert.equal(err,"");
      resolveRun({result:JSON.parse(out),calls});
    }catch(error){reject(error)}});
  });
}

/** Creates only synthetic data. Pass archive to the Next process, and always call cleanup. */
export async function prepareAccuracyHistory({projectRoot=process.cwd(),storageParent=homedir(),now=Date.now()}={}) {
  const root=resolve(projectRoot), parent=resolve(storageParent);
  const scratch=await mkdtemp(join(parent,"fk-history-browser-"));
  const archive=join(scratch,"archive"),cwd=join(scratch,"bare-cli-working-dir");
  const cleanup=async()=>{
    assert.equal(dirname(scratch),parent);
    assert.ok(basename(scratch).startsWith("fk-history-browser-"));
    await rm(scratch,{recursive:true,force:false});
  };
  try{
    await mkdir(archive,{mode:0o700});await mkdir(cwd,{mode:0o700});
    const call=(mode,caseOptions)=>runCLI({root,cwd,archive,caseOptions,mode});
    const nineteen=now-8*day,twenty=now-day;
    for(const [originGW,deadline,tag] of [[19,nineteen,"c"],[20,twenty,"d"]]){
      const admission=deadline-21_600_000;
      const captured=await call("capture",{
        originGW,now:admission,deadline,seasonAt:admission-1_800_000,sourceAt:admission-3_600_000,
        revision:tag.repeat(40),syntheticFixtures:true,
      });
      assert.deepEqual(captured.calls,["season","metadata","pinned-csv"]);
      assert.equal(captured.result.status,"captured");assert.equal(captured.result.gw,originGW);
    }
    const scored=await call("score",{
      now,originGW:19,deadline:nineteen,checkedThrough:20,seasonAt:now-60_000,sourceAt:now-day,
      olderGameweeks:[{gw:19,deadline:new Date(nineteen).toISOString()},{gw:20,deadline:new Date(twenty).toISOString()}],
      score:true,syntheticFixtures:true,
    });
    assert.deepEqual(scored.calls,["season"]);
    assert.equal(scored.result.status,"scored");assert.equal(scored.result.origins,2);
    const summary=await readSummary(join(archive,"summary.json"));
    assert.deepEqual(summary.rounds.filter(round=>round.status==="checked").map(round=>round.gw),[19,20]);
    assert.equal(summary.cohorts[0].cleanSheets[0].brier,.15625);
    return {archive,summary,cleanup};
  }catch(error){await cleanup();throw error;}
}

/** Public response crosses the real Next server boundary. No archive identifiers or full scores. */
export async function assertAccuracyTransport(page,url) {
  const response=await page.request.get(url);
  assert.equal(response.status(),200);
  const body=await response.text();
  assert.doesNotMatch(body,/qa-history-observation-|inputDigest|outcomeDigest|sourceRevision|\.capture\.json|\.proof\.json/);
}

/** Use against a fresh real Next build, with or without the synthetic private store. */
export async function checkAccuracyPanel(page,{summary=null,direct=false}={}) {
  if(!direct){
    const more=page.getByRole("button",{name:"More",exact:true});
    if(await more.isVisible())await more.click();
    await page.getByRole("button",{name:"Projections",exact:true}).click();
    await page.getByRole("button",{name:"Accuracy",exact:true}).click();
  }
  const panel=page.getByRole("region",{name:"Accuracy",exact:true});
  await panel.getByRole("heading",{name:"Accuracy",exact:true}).waitFor();
  await panel.getByText(/Personal simulations are tracked separately/).waitFor();
  if(!summary){
    await panel.getByText("Waiting for the first scored forecast",{exact:true}).waitFor();
    return;
  }
  await panel.getByText("No pre-deadline capture",{exact:true}).first().waitFor();
  const errorTable=panel.getByRole("table",{name:/Point and minute error/});
  const expected=summary.cohorts[0].metrics.find(m=>m.lead===1&&m.role==="All"&&m.metric==="points");
  await errorTable.getByRole("row",{name:/^Points/}).getByText(expected.scored+" / "+expected.eligible,{exact:true}).waitFor();
  await panel.getByText("0.156",{exact:true}).waitFor();
  await panel.getByRole("combobox",{name:"Forecast lead",exact:true}).selectOption("2");
  await panel.getByRole("combobox",{name:"Position",exact:true}).selectOption("Defender");
  const filtered=summary.cohorts[0].metrics.find(m=>m.lead===2&&m.role==="Defender"&&m.metric==="minutes");
  await errorTable.getByRole("row",{name:/^Minutes/}).getByText(filtered.scored+" / "+filtered.eligible,{exact:true}).waitFor();
  await panel.getByRole("table",{name:/Clean-sheet|Forecast probability/}).waitFor();
  for(const gw of [19,20])await panel.getByRole("heading",{name:"GW"+gw,exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false,"Accuracy page has horizontal overflow");
}
