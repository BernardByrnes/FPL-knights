import {readFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {privateDirectory,observeCutoff,captureInStore,readSeasonWinners,atomicJson,withScoreLock,retentionReview,smallJson} from "../lib/history-store.mjs";
import {fetchPinnedProjection} from "../lib/history-projection.mjs";
import {buildCapture} from "../lib/history-capture.mjs";

async function readSeason() {
  // Use the same verified v1/v2 selection policy as the Next server, uncached.
  const {chooseSeason}=await import("../lib/data-validation.ts");
  const [local,remote]=await Promise.all([
    readFile(resolve("public/data/season.json"),"utf8").then(JSON.parse).catch(()=>null),
    fetch("https://raw.githubusercontent.com/BernardByrnes/FPL-knights/main/public/data/season.json",{cache:"no-store",signal:AbortSignal.timeout(5000)}).then(r=>r.ok?r.json():null).catch(()=>null)
  ]);
  const data=chooseSeason(local,remote);
  if(!data || !(Date.parse(data.updatedAt)<=Date.now()))throw Error("No verified current season");
  return data;
}
async function selection(data,projections) {
  const view={gameweeks:projections.gameweeks,updatedAt:projections.sourceUpdatedAt,rows:projections.rows.map(({id,weeks})=>({id,weeks}))};
  const s={};
  try{
    const {buildSquad}=await import("../lib/squad.ts");
    const squad=await buildSquad(data.players,view,data.nextGameweek);
    if(squad){s.home=squad.picks.filter(p=>p.starter).map(p=>p.id);s.homeCaptain=squad.picks.find(p=>p.starter&&p.captain)?.id}
  }catch{/* Recorded as unavailable; never invalidate unrelated raw values. */}
  try{
    const {nextCaptains}=await import("../lib/captains.ts");
    s.captains=nextCaptains(data.players,view,data.nextGameweek).map(r=>r.id);
  }catch{/* Old selector revisions may not implement this field. */}
  return s;
}
export async function runHistory(mode) {
  if(!["capture","score"].includes(mode))throw Error("Usage: history.mjs capture|score");
  const root=await privateDirectory();
  if(!root)return {status:"disabled"};
  const data=await readSeason();
  if(mode==="capture"){
    if(data.nextGameweek==null)return {status:"season-complete"};
    const gate=await observeCutoff(root,data.season,data.nextGameweek,Date.parse(data.deadline),Date.parse(data.updatedAt));
    if(gate!=="open")return {status:gate,gw:data.nextGameweek};
    const projections=await fetchPinnedProjection(data.nextGameweek);
    return await captureInStore(root,buildCapture(data,projections,await selection(data,projections)));
  }
  const {scoreCaptures,validSummary}=await import("../lib/accuracy-summary.mjs");
  return await withScoreLock(root,async()=>{
    const captures=await readSeasonWinners(root,data.season,data.roundDeadlines);
    const summary=scoreCaptures(captures,data);
    if(!validSummary(summary,data.season))throw Error("Invalid score output");
    // A slower runner that fetched yesterday's feed may not replace a fresher aggregate.
    const path=join(root,"summary.json");
    const prior=await smallJson(path,1048576).catch(e=>{if(e.code==="ENOENT")return null;throw e});
    if(prior && !validSummary(prior,prior.season))throw Error("Invalid previous summary");
    if(prior&&(prior.season>summary.season||(prior.season===summary.season&&prior.asOf>summary.asOf)))return {status:"kept-newer-summary"};
    // A conflicting outcome at one revision/time is not a correction.
    if(prior?.season===summary.season&&prior.asOf===summary.asOf&&prior.sourceRevision===summary.sourceRevision&&prior.outcomeDigest!==summary.outcomeDigest)throw Error("Inconsistent outcome revision");
    await atomicJson(path,summary);
    return {status:captures.length?"scored":"waiting",origins:captures.length,olderSeasonsForReview:await retentionReview(root,data.season)};
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{console.log(JSON.stringify(await runHistory(process.argv[2])))}catch{console.error(JSON.stringify({status:"failed"}));process.exitCode=1}
}
