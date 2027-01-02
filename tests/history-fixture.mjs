import fs from "node:fs/promises";
import {readFileSync} from "node:fs";
import {syncBuiltinESMExports} from "node:module";

// Test-owned child-process preload. Never imported by the application or CLI.
// It supplies only external I/O, the trusted test clock, and explicitly named faults.
const params=JSON.parse(process.env.FK_TEST_RUN),day=86400000;
let now=params.now;Date.now=()=>now;
const start=params.originGW??20, season=JSON.parse(readFileSync(new URL("../public/data/season.json",import.meta.url),"utf8"));
const end=params.deadline,source=params.sourceAt,revision=params.revision??"a".repeat(40);
season.schemaVersion=undefined;
season.updatedAt=new Date(params.seasonAt??(now-1800000)).toISOString();
season.roundDeadlines=undefined;season.nextGameweek=start;season.deadline=new Date(end).toISOString();season.sourceCommit="b".repeat(40);
const through=params.checkedThrough??start;
const allowedBefore=params.score?through:start-1;
season.completedGameweeks=season.completedGameweeks.filter(g=>g<=allowedBefore);
season.fixtures=season.fixtures.filter(f=>f.gw>=start&&f.gw<=Math.min(38,start+4));
season.teamChances=season.teamChances.filter(t=>t.gw>=start&&t.gw<=Math.min(38,start+4));
if(params.olderGameweeks){
  for(const gw of params.olderGameweeks)season.roundDeadlines=(season.roundDeadlines??[]).concat(gw);
}
if(params.score){
  season.completedGameweeks=Array.from({length:through},(_,i)=>i+1);
  season.snapshotGameweek=through;season.fixtures=season.fixtures.filter(f=>f.gw>through);season.teamChances=season.teamChances.filter(t=>t.gw>through);
  season.roundDeadlines??=[{gw:start,deadline:new Date(params.originalCutoff??params.deadline).toISOString()}];
  season.nextGameweek=through===38?null:through+1;season.deadline=season.nextGameweek===null?null:new Date(now+day).toISOString();
}
if(params.syntheticFixtures){
  const [home,away]=[...new Set(season.players.map(p=>p.team))];
  const match=gw=>({gw,matchId:"qa-history-observation-"+gw,home,away});
  if(params.score){
    season.fixtures=[];season.teamChances=[];
    season.results=Array.from({length:through-start+1},(_,i)=>({...match(start+i),homeScore:1,awayScore:0}));
    if(params.duplicateResult)season.results.push({...season.results[0]});
  }else{
    season.fixtures=[match(start)];
    const teams=season.fixtures[0];
    season.teamChances=[
      {...teams,team:home,opponent:away,atHome:true,cleanSheet:.75,toScore:.5},
      {...teams,team:away,opponent:home,atHome:false,cleanSheet:.5,toScore:.25}
    ];
  }
}
const picked=new Set(),clubs=new Map();
for(const [role,n] of [["Goalkeeper",2],["Defender",5],["Midfielder",5],["Forward",3]]){
  let found=0;
  for(const p of season.players){
    if(found>=n)break;
    if(p.position!==role || (clubs.get(p.team)??0)>=3)continue;
    picked.add(p.id);clubs.set(p.team,(clubs.get(p.team)??0)+1);found++;
  }
}
for(const p of season.players){
  p.price=5; p.status="a";p.chanceNext=100;
  p.weeks=p.weeks.filter(w=>w.gw<=allowedBefore);
  if(params.score){
    p.weeks=p.weeks.filter(w=>w.gw<start);
    // Some checked player scores genuinely missing, including after correction.
    if(p.id%17!==0)for(let gw=start;gw<=through;gw++)p.weeks.push({gw,points:params.correction??2,minutes:90,xg:0,xa:0});
  }
}
const horizon=Array.from({length:Math.min(5,39-start)},(_,i)=>start+i);
const csv=[["ID","Name","Team","Pos","BV","SV",...horizon.flatMap(g=>[g+"_Pts",g+"_xMins"])].join(","),
  ...season.players.map(p=>[p.id,"Player"+p.id,p.team,p.position,5,5,...horizon.flatMap(()=>picked.has(p.id)?[params.points??3,70]:["",""])].join(","))].join("\n");
const note=s=>process.send?.(s);
globalThis.fetch=async(url)=>{
  const s=String(url);
  if(s==="https://raw.githubusercontent.com/BernardByrnes/FPL-knights/main/public/data/season.json"){note("season");return Response.json(season)}
  if(s.startsWith("https://api.github.com/repos/sertalpbilal/fpl_optimized/commits?")){note("metadata");return Response.json([{sha:revision,commit:{committer:{date:new Date(source).toISOString()}}}])}
  if(s===`https://raw.githubusercontent.com/sertalpbilal/fpl_optimized/${revision}/src/static/projection/2026-27/gw${start}.csv`){
    note("pinned-csv");
    if(params.delayed){note("awaiting-release"); await new Promise(r=>process.once("message",r));now=end}
    return new Response(csv);
  }
  throw Error("Unexpected fixture destination");
};
const rename=fs.rename.bind(fs);
fs.rename=async(a,b)=>{
  if(params.fault==="before-proof"&&String(b).endsWith(".proof.json")){note("injected-enospc");throw Object.assign(Error("Full"),{code:"ENOSPC"})}
  if(params.fault==="before-capture"&&String(b).endsWith(".capture.json")){note("ready-to-cancel");await new Promise(()=>{});}
  if(params.fault==="before-summary"&&String(b).endsWith("summary.json")){note("injected-summary");throw Object.assign(Error("Full"),{code:"ENOSPC"})}
  return rename(a,b);
};syncBuiltinESMExports();
const log=console.log;
console.log=(msg,...args)=>{
  if(params.fault==="lost-ack"&&typeof msg==="string"&&msg.includes('"status":"captured"')){note("durable-no-ack");process.exitCode=83;return}
  log(msg,...args);
};
