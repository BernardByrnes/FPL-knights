import {constants} from "node:fs";
import {open,readdir,rename,unlink,lstat,mkdir,realpath} from "node:fs/promises";
import {resolve,relative,isAbsolute,join,dirname,sep} from "node:path";
import {hostname,tmpdir} from "node:os";
import {createHash,randomUUID} from "node:crypto";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {captureDecision} from "./history.ts";
import {validCapture,validSeason} from "./history-capture.mjs";

const utf8 = x=>JSON.stringify(x);
export const digest = x=>createHash("sha256").update(typeof x==="string"?x:utf8(x)).digest("hex");
const contains=(root,p)=>{const d=relative(root,p);return d===""||(!isAbsolute(d)&&d!==".."&&!d.startsWith(".."+sep))};
const okGw=g=>Number.isInteger(g)&&g>0&&g<=38;
const stamp=x=>Number.isSafeInteger(x)&&x>=0;
const safeToken=s=>typeof s==="string"&&/^[a-f0-9]{64}-[a-f0-9-]{36}$/.test(s);
const pause=ms=>new Promise(answer=>setTimeout(answer,ms));
const execute=promisify(execFile);

async function hasGitAncestor(path) {
  for (let p=path;;p=dirname(p)) {
    try {await lstat(join(p,".git"));return true} catch(e) {if(e.code!=="ENOENT") throw e}
    if(dirname(p)===p) return false;
  }
}
async function privateWindowsDirectory(path) {
  // Refuse activation rather than silently granting or changing an ACL.
  const cmd="$a=Get-Acl -LiteralPath $env:FK_ACL_CHECK_DIR; $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value; $ok=@($sid,'S-1-5-18','S-1-5-32-544'); if ($a.GetOwner([System.Security.Principal.SecurityIdentifier]).Value -notin $ok) {exit 1}; foreach ($r in $a.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier])) {if ($r.AccessControlType -eq 'Allow' -and $r.IdentityReference.Value -notin $ok) {exit 1}}";
  await execute("powershell.exe",["-NoProfile","-NonInteractive","-Command",cmd],{windowsHide:true,timeout:10000,env:{...process.env,FK_ACL_CHECK_DIR:path}});
}
export async function privateDirectory(input=process.env.FK_HISTORY_DIR) {
  if(!input) return null;
  if(!isAbsolute(input)) throw Error("Private store must be absolute");
  const p=await realpath(input), repo=await realpath(process.cwd()), temp=await realpath(tmpdir());
  if(/(?:^|[/\\])(?:public_html|public|wwwroot|inetpub)(?:[/\\]|$)/i.test(p)||/^\/var\/www(?:\/|$)/.test(p)||relative(resolve(input),p)!=="" || contains(repo,p)||contains(p,repo)||await hasGitAncestor(p)) throw Error("Unsafe private store");
  const stat=await lstat(p);
  const tmp=contains(temp,p), test=process.env.NODE_ENV==="test" && tmp && /^fk-history-test-[^/\\]+(?:[/\\]|$)/.test(relative(temp,p));
  if(!stat.isDirectory() || (tmp&&!test)) throw Error("Unsafe private store");
  if(process.platform!=="win32") {
    if(stat.uid!==process.getuid()||(stat.mode&0o077)!==0) throw Error("Private store ownership or mode unsafe");
  } else if(!test) await privateWindowsDirectory(p);
  return p;
}
async function ownedDirectory(path) {
  await mkdir(path,{mode:0o700}).catch(e=>{if(e.code!=="EEXIST") throw e});
  const s=await lstat(path);
  if(!s.isDirectory()||s.isSymbolicLink()||(process.platform!=="win32"&&((s.mode&0o077)!==0||s.uid!==process.getuid()))) throw Error("Unsafe record directory");
}
async function directorySync(dir,path) {
  // Windows doesn't expose directory handles via fs.open; flush the renamed file instead.
  const f=await open(process.platform==="win32"?path:dir,process.platform==="win32"?"r+":"r");
  try{await f.sync()}finally{await f.close()}
}
export async function atomicJson(path,value,guard=()=>{}) {
  const tmp=join(dirname(path),"."+randomUUID()+".tmp");
  let renamed=false;
  try {
    const file=await open(tmp,"wx",0o600);
    try{await file.writeFile(utf8(value)+"\n");await file.sync()}finally{await file.close()}
    guard();
    await rename(tmp,path); renamed=true;
    await directorySync(dirname(path),path);
  } finally {
    if(!renamed) await unlink(tmp).catch(e=>{if(e.code!=="ENOENT")throw e});
  }
}
export async function smallJson(path,max=16*1024*1024) {
  const s=await lstat(path);
  if(!s.isFile()||s.isSymbolicLink()||s.size>max||s.size<2) throw Error("Invalid record");
  const f=await open(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
  try{
    const stat=await f.stat(); if(stat.size>max)throw Error("Invalid record");
    const b=await f.readFile(); if(b.length>max)throw Error("Invalid record");
    return JSON.parse(b.toString("utf8"));
  }finally{await f.close()}
}
async function createLock(path,owner) {
  let f;
  try{f=await open(path,"wx",0o600)}catch(e){if(e.code==="EEXIST")return false;throw e}
  try{await f.writeFile(utf8(owner));await f.sync()}finally{await f.close()}
  return true;
}
function dead(owner) {
  if(owner?.host!==hostname()||!Number.isSafeInteger(owner.pid)||owner.pid<1||typeof owner.token!=="string")return false;
  try{process.kill(owner.pid,0)}catch(e){return e.code==="ESRCH"}return false;
}
async function withLock(path,work) {
  const owner={host:hostname(),pid:process.pid,token:randomUUID()};
  for(let attempt=0;attempt<60;attempt++){
    if(await createLock(path,owner)){
      try{return await work()}finally{
        if((await smallJson(path,1024)).token!==owner.token)throw Error("Private lock changed");
        await unlink(path);
      }
    }
    // Serialise reclaimers; if a recovery lock is abandoned, manual private review is safer.
    let prior;
    try{prior=await smallJson(path,1024)}catch(e){if(e.code!=="ENOENT"&&e instanceof SyntaxError===false&&e.message!=="Invalid record")throw e}
    if(dead(prior) && await createLock(path+".reclaim",owner)){
      try{
        const current=await smallJson(path,1024).catch(()=>null);
        if(current?.token===prior.token&&dead(current))await unlink(path);
      }finally{await unlink(path+".reclaim")}
      continue;
    }
    await pause(50);
  }
  throw Error("Private writer busy");
}
function roundDir(root,season,gw){
  if(!validSeason(season)||!okGw(gw))throw Error("Invalid round identifier");
  return join(root,season,"gw-"+String(gw).padStart(2,"0"));
}
async function minCutoff(dir,requested=Infinity) {
  let cutoff=requested;
  for(const name of await readdir(dir)){
    if(!/^cutoff-\d+\.json$/.test(name))continue;
    const v=await smallJson(join(dir,name),1024);
    if(!stamp(v.deadline)||name!=="cutoff-"+v.deadline+".json")throw Error("Invalid cutoff");
    cutoff=Math.min(cutoff,v.deadline);
  }
  return cutoff;
}
async function records(dir,cutoff) {
  const result=[];
  for(const name of await readdir(dir)){
    if(!name.endsWith(".proof.json"))continue;
    const key=name.slice(0,-11);
    if(!safeToken(key))throw Error("Invalid marked capture");
    const proof=await smallJson(join(dir,name),2048), marker=await smallJson(join(dir,key+".marker.json"),2048);
    if(proof.marker!==digest(marker)||marker.key!==key||!stamp(marker.admittedAt)||!stamp(marker.durableAt)||!stamp(proof.committedAt)||marker.admittedAt>marker.durableAt||marker.durableAt>proof.committedAt)throw Error("Invalid commit proof");
    const c=await smallJson(join(dir,key+".capture.json"));
    if(!validCapture(c)||digest(c)!==key.split("-")[0]) throw Error("Invalid marked capture");
    if(proof.committedAt>=Math.min(cutoff,c.deadline))continue;
    for(const t of [c.sourceAt,c.seasonAt]){
      for (const at of [marker.admittedAt,proof.committedAt]){
        if(captureDecision({deadline:c.deadline,sourceAt:t,observedAt:at,previousAt:null})!=="write") throw Error("Invalid admission time");
      }
    }
    result.push({capture:c,digest:key.slice(0,64),admittedAt:marker.admittedAt,committedAt:proof.committedAt});
  }
  result.sort((a,b)=>b.capture.sourceAt-a.capture.sourceAt || b.committedAt-a.committedAt);
  if(result.some((r,i)=>i>0&&r.capture.sourceAt===result[i-1].capture.sourceAt&&r.digest!==result[i-1].digest))throw Error("Conflicting marked revisions");
  return result;
}
export async function readWinner(root,season,gw,correctedDeadline=Infinity){
  const dir=roundDir(root,season,gw);
  try{
    const cutoff=await minCutoff(dir,correctedDeadline);
    const winner=(await records(dir,cutoff))[0];
    return winner?{...winner,cutoff:Math.min(cutoff,winner.capture.deadline)}:null;
  }
  catch(e){if(e.code==="ENOENT"&&!(await lstat(dir).catch(()=>null)))return null;throw e}
}
async function fenceAt(dir,deadline){
  const fence=join(dir,"cutoff-"+deadline+".json");
  if(!(await lstat(fence).catch(e=>{if(e.code==="ENOENT")return null;throw e})))await atomicJson(fence,{deadline});
  return minCutoff(dir);
}
// Remember a verified earlier correction even when the projection service is unavailable.
export async function observeCutoff(root,season,g,deadline,seasonAt) {
  const dir=roundDir(root,season,g),now=Date.now();
  if(!stamp(deadline)||!stamp(seasonAt)||seasonAt>now||now-seasonAt>172800000)return "closed-or-stale";
  const present=await lstat(dir).catch(e=>{if(e.code==="ENOENT")return null;throw e});
  if(!present && captureDecision({deadline,sourceAt:seasonAt,observedAt:now,previousAt:null})==="reject")return "closed-or-stale";
  await ownedDirectory(join(root,season));await ownedDirectory(dir);
  const cutoff=await withLock(join(dir,"writer.lock"),()=>fenceAt(dir,deadline));
  return captureDecision({deadline:cutoff,sourceAt:seasonAt,observedAt:Date.now(),previousAt:null})==="reject"?"closed-or-stale":"open";
}
export async function captureInStore(root,c){
  if(!validCapture(c))throw Error("Invalid forecast capture");
  const parent=join(root,c.season),dir=roundDir(root,c.season,c.originGW);
  await ownedDirectory(parent);await ownedDirectory(dir);
  return await withLock(join(dir,"writer.lock"),async()=>{
    const cutoff=await fenceAt(dir,c.deadline), all=await records(dir,cutoff), winner=all[0], h=digest(c);
    const now=Date.now(),decision=t=>captureDecision({deadline:cutoff,sourceAt:t,observedAt:Date.now(),previousAt:null});
    const same=all.find(v=>v.capture.sourceAt===c.sourceAt);
    if(same?.digest===h)return {status:"existing",gw:c.originGW};
    if(decision(c.sourceAt)==="reject"||decision(c.seasonAt)==="reject")return {status:"closed-or-stale",gw:c.originGW};
    if(same){
      const q=join(dir,"conflict-"+h+".json");
      if(!(await lstat(q).catch(e=>{if(e.code==="ENOENT")return null;throw e})))await atomicJson(q,c);
      return {status:"conflict-quarantined",gw:c.originGW};
    }
    if(winner && winner.capture.sourceAt>=c.sourceAt)return {status:"existing",gw:c.originGW};
    const key=h+"-"+randomUUID();
    const admit=()=>{if(Date.now()<now||decision(c.sourceAt)==="reject"||decision(c.seasonAt)==="reject")throw Error("Cutoff passed during write")};
    admit();
    await atomicJson(join(dir,key+".capture.json"),c,admit);
    const marker={schema:1,key,admittedAt:now,durableAt:Date.now()};
    admit(); await atomicJson(join(dir,key+".marker.json"),marker,admit);
    // This observation proves that BOTH the data and its marker were durable before cutoff.
    const committedAt=Date.now(); admit(); if(committedAt<marker.durableAt)throw Error("Uncertain writer clock");
    const proof={marker:digest(marker),committedAt};
    await atomicJson(join(dir,key+".proof.json"),proof,admit);
    return {status:"captured",gw:c.originGW,players:c.roster.length};
  });
}
export async function readSeasonWinners(root,season,knownDeadlines=[]) {
  if(!validSeason(season))throw Error("Invalid season");
  const parent=join(root,season);
  const parentStat=await lstat(parent).catch(e=>{if(e.code==="ENOENT")return null;throw e});
  if(parentStat&&!parentStat.isDirectory())throw Error("Unsafe season directory");
  const deadlines=new Map(knownDeadlines.map(r=>[r.gw,Date.parse(r.deadline)]));
  const dirs=await readdir(parent,{withFileTypes:true}).catch(e=>{if(e.code==="ENOENT")return [];throw e});
  const winners=[];
  for(const d of dirs){
    if(!/^gw-\d{2}$/.test(d.name))continue;
    if(!d.isDirectory())throw Error("Unsafe round");
    const g=Number(d.name.slice(3));
    const when=deadlines.get(g);
    if(when!==undefined){
      if(!stamp(when))throw Error("Invalid corrected deadline");
      // Keep the earlier correction even if the feed later moves it forward again.
      const folder=roundDir(root,season,g);await withLock(join(folder,"writer.lock"),()=>fenceAt(folder,when));
    }
    const rec=await readWinner(root,season,g,when??Infinity);
    if(rec){if(rec.capture.season!==season||rec.capture.originGW!==g)throw Error("Mismatched forecast owner"); winners.push(rec)}
  }
  return winners.sort((a,b)=>a.capture.originGW-b.capture.originGW);
}
export async function withScoreLock(root,work){return withLock(join(root,"score.lock"),work)}
export async function retentionReview(root,season){
  const rows=await readdir(root,{withFileTypes:true});const y=Number(season.slice(0,4));
  return rows.filter(f=>f.isDirectory()&&validSeason(f.name)&&Number(f.name.slice(0,4))<y-1).length;
}
