import {createHash} from "node:crypto";
import {ORIGIN_ROLES} from "./history.ts";
import {validCapture,validSeason} from "./history-capture.mjs";
const ROLES=["All",...ORIGIN_ROLES], METRICS=["points","minutes"];
const keys=(v,k)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===k.split(" ").sort().join(",");
const finite=n=>typeof n==="number"&&Number.isFinite(n);
const integer=n=>Number.isSafeInteger(n);
const gw=n=>integer(n)&&n>=1&&n<=38;
const epoch=n=>integer(n)&&n>0&&n<=8.64e15;
const count=n=>integer(n)&&n>=0&&n<=10000000;
const okCode=s=>typeof s==="string"&&/^[a-z0-9][a-z0-9.-]{0,47}$/.test(s);
const hash=s=>createHash("sha256").update(JSON.stringify(s)).digest("hex");
const nearly=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
const counts=()=>({eligible:0,missingForecast:0,pending:0,missingActual:0,scored:0});
const accum=()=>({...counts(),sumAbs:0,sumErr:0,sumPred:0,sumActual:0,sumSq:0});
function add(cell,f,a,checked){
  cell.eligible++;
  if(f===null){cell.missingForecast++;return false}
  if(!checked){cell.pending++;return false}
  if(a===null){cell.missingActual++;return false}
  const d=f-a;cell.scored++;cell.sumAbs+=Math.abs(d);cell.sumErr+=d;cell.sumPred+=f;cell.sumActual+=a;cell.sumSq+=d*d;
  return true;
}
const project=(x,mode)=>{
  const {eligible,missingForecast,pending,missingActual,scored}=x;
  const c={eligible,missingForecast,pending,missingActual,scored,meanForecast:scored?x.sumPred/scored:null,meanActual:scored?x.sumActual/scored:null};
  return mode==="brier"?{...c,brier:scored?x.sumSq/scored:null}:{...c,mae:scored?x.sumAbs/scored:null,bias:scored?x.sumErr/scored:null};
};
function outcomes(data) {
  if(!validSeason(data.season)||typeof data.updatedAt!=="string"||!Number.isFinite(Date.parse(data.updatedAt))||Date.parse(data.updatedAt)>Date.now()||
    typeof data.sourceCommit!=="string"||!/^[a-f0-9]{40}$/.test(data.sourceCommit)||!Array.isArray(data.completedGameweeks)||!data.completedGameweeks.every((g,i)=>gw(g)&&(!i||g===data.completedGameweeks[i-1]+1)))throw Error("Invalid checked outcome feed");
  const completed=new Set(data.completedGameweeks),actual=new Map(),seen=new Set();
  for(const p of data.players) {
    if(!integer(p.id)||p.id<1||seen.has(p.id))throw Error("Duplicate or invalid actual owner");seen.add(p.id);
    for(const w of p.weeks){
      if(!completed.has(w.gw))continue;
      const k=p.id+":"+w.gw;
      if(actual.has(k)||(w.points!==null&&!integer(w.points))||(w.minutes!==null&&(!integer(w.minutes)||w.minutes<0||w.minutes>270)))throw Error("Conflicting checked actual");
      actual.set(k,{points:w.points,minutes:w.minutes});
    }
  }
  const results=new Map();
  for(const f of data.results??[]){
    if(!completed.has(f.gw))continue;
    if(typeof f.matchId!=="string"||!f.matchId||results.has(f.matchId)||typeof f.home!=="string"||typeof f.away!=="string"||f.home===f.away||
      ![f.homeScore,f.awayScore].every(n=>n===null||(integer(n)&&n>=0)))throw Error("Conflicting checked fixture");
    results.set(f.matchId,{gw:f.gw,home:f.home,away:f.away,homeScore:f.homeScore,awayScore:f.awayScore});
  }
  const sorted=m=>[...m].sort(([a],[b])=>a<b?-1:a>b?1:0);
  return {completed,actual,results,outcomeDigest:hash([data.season,[...completed],sorted(actual),sorted(results)])};
}
function benchmark(ids,captain,mean,byId,actual,origin,checked) {
  if(!ids?.length)return {status:"missing-forecast",forecast:null,actual:null};
  let pred=0,score=0,missing=false;
  for(const id of ids){
    const f=byId.get(id)?.points[0],a=actual.get(id+":"+origin)?.points;
    if(!finite(f))return {status:"missing-forecast",forecast:null,actual:null};
    const w=id===captain?2:1;pred+=w*f;
    if(!finite(a))missing=true;else score+=w*a;
  }
  const divisor=mean?ids.length:1;
  return {status:!checked?"pending":missing?"missing-actual":"scored",forecast:pred/divisor,actual:checked&&!missing?score/divisor:null};
}
export function scoreCaptures(records,data) {
  const {completed,actual,results,outcomeDigest}=outcomes(data),seenOrigins=new Set(),cohorts=new Map(),rounds=[];
  for(const rec of [...records].sort((a,b)=>a.capture.originGW-b.capture.originGW)){
    const c=rec.capture,g=c.originGW,cutoff=rec.cutoff??c.deadline;
    if(!validCapture(c)||c.season!==data.season||seenOrigins.has(g)||!epoch(cutoff)||cutoff>c.deadline||!integer(rec.committedAt)||rec.committedAt>=cutoff||rec.committedAt<c.sourceAt||rec.committedAt<c.seasonAt)throw Error("Unscoreable capture");
    if(completed.has(g)&&Date.parse(data.updatedAt)<cutoff)throw Error("Outcome predates origin cutoff");
    seenOrigins.add(g);
    const code=c.model+"/"+c.selector;
    if(!cohorts.has(code))cohorts.set(code,{model:c.model,selector:c.selector,cells:new Map(),chances:new Map()});
    const cohort=cohorts.get(code);
    for(const [i,target] of c.targets.entries()){
      const lead=target-g+1,checked=completed.has(target);
      for(const p of c.roster)for(const metric of METRICS)for(const role of ["All",p.position]){
        const key=[lead,role,metric].join("/");
        if(!cohort.cells.has(key))cohort.cells.set(key,{lead,role,metric,bucket:accum()});
        add(cohort.cells.get(key).bucket,p[metric][i],actual.get(p.id+":"+target)?.[metric]??null,checked);
      }
      if(!cohort.chances.has(lead))cohort.chances.set(lead,{bucket:accum(),bins:Array.from({length:5},()=>({scored:0,f:0,a:0}))});
      const group=cohort.chances.get(lead);
      for(const f of c.fixtures.filter(f=>f.gw===target)){
        const observed=results.get(f.matchId),match=observed && observed.gw===target&&observed.home===f.home&&observed.away===f.away;
        for(const [p,opposingGoals] of [[f.homeP,match?observed.awayScore:null],[f.awayP,match?observed.homeScore:null]]){
          const outcome=opposingGoals===null?null:Number(opposingGoals===0);
          if(add(group.bucket,p,outcome,checked)){
            const b=group.bins[Math.min(4,Math.floor(p*5))];b.scored++;b.f+=p;b.a+=outcome;
          }
        }
      }
    }
    const p=c.selection,byId=new Map(c.roster.map(r=>[r.id,r])),checked=completed.has(g);
    const calc=(ids,cap,mean=false)=>benchmark(ids,cap,mean,byId,actual,g,checked);
    rounds.push({gw:g,status:checked?"checked":"pending",model:c.model,selector:c.selector,cutoff,
      home:calc(p.home,p.homeCaptain),captain:calc(p.captains?.slice(0,1),p.captains?.[0]),defenders:calc(p.defenders,null,true)});
  }
  for(const g of completed)if(!seenOrigins.has(g))rounds.push({gw:g,status:"missed"});
  rounds.sort((a,b)=>a.gw-b.gw);
  return {schema:1,season:data.season,asOf:Date.parse(data.updatedAt),evaluation:"fk1-score-v1",sourceRevision:data.sourceCommit,outcomeDigest,
    inputDigest:hash(records.map(r=>[r.capture.originGW,r.digest??hash(r.capture),r.cutoff??r.capture.deadline]).sort((a,b)=>a[0]-b[0])),rounds,
    cohorts:[...cohorts.values()].sort((a,b)=>(a.model+"/"+a.selector).localeCompare(b.model+"/"+b.selector)).map(({model,selector,cells,chances})=>({model,selector,
      metrics:[...cells.values()].sort((a,b)=>a.lead-b.lead||ROLES.indexOf(a.role)-ROLES.indexOf(b.role)||METRICS.indexOf(a.metric)-METRICS.indexOf(b.metric)).map(({lead,role,metric,bucket})=>({lead,role,metric,...project(bucket)})),
      cleanSheets:[...chances].sort(([a],[b])=>a-b).map(([lead,{bucket,bins}])=>({lead,...project(bucket,"brier"),bins:bins.map(b=>({scored:b.scored,meanForecast:b.scored?b.f/b.scored:null,observedRate:b.scored?b.a/b.scored:null}))}))
    }))};
}

const uniq=a=>new Set(a).size===a.length,codeKey=v=>v.model+"/"+v.selector;
const unit=n=>finite(n)&&n>=0&&n<=1;
const lead=n=>integer(n)&&n>=1&&n<=5;
const checkCounts=r=>[r.eligible,r.scored,r.missingForecast,r.pending,r.missingActual].every(count)&&r.eligible===r.missingForecast+r.pending+r.missingActual+r.scored;
const baseKeys="eligible scored missingForecast pending missingActual meanForecast meanActual";
function metric(r){
  if(!keys(r,baseKeys+" lead role metric mae bias")||!lead(r.lead)||!ROLES.includes(r.role)||!METRICS.includes(r.metric)||!checkCounts(r))return false;
  const n=[r.meanForecast,r.meanActual,r.mae,r.bias];
  if(!r.scored)return n.every(x=>x===null);
  if(!n.every(finite)||r.mae<0||Math.abs(r.bias)>r.mae+1e-7||!nearly(r.bias,r.meanForecast-r.meanActual))return false;
  return r.metric==="minutes" ? r.meanForecast>=0&&r.meanForecast<=270&&r.meanActual>=0&&r.meanActual<=270&&r.mae<=270 : r.meanForecast>=-20&&r.meanForecast<=100&&Math.abs(r.meanActual)<=1000&&r.mae<=1100;
}
function chance(r){
  if(!keys(r,baseKeys+" lead brier bins")||!lead(r.lead)||!checkCounts(r)||!Array.isArray(r.bins)||r.bins.length!==5)return false;
  if(!r.bins.every((b,i)=>keys(b,"scored meanForecast observedRate")&&count(b.scored)&&(b.scored===0?b.meanForecast===null&&b.observedRate===null:
    unit(b.observedRate)&&unit(b.meanForecast)&&b.meanForecast>=i/5-1e-10&&b.meanForecast<=(i+1)/5+1e-10)))return false;
  const den=r.bins.reduce((s,b)=>s+b.scored,0);
  if(den!==r.scored)return false;
  if(!den)return [r.meanForecast,r.meanActual,r.brier].every(v=>v===null);
  return [r.meanForecast,r.meanActual,r.brier].every(unit)&&nearly(r.meanForecast,r.bins.reduce((s,b)=>s+(b.meanForecast??0)*b.scored,0)/den)&&nearly(r.meanActual,r.bins.reduce((s,b)=>s+(b.observedRate??0)*b.scored,0)/den);
}
const pick=p=>keys(p,"status forecast actual")&&(p.status==="missing-forecast"?p.forecast===null&&p.actual===null:
  finite(p.forecast)&&Math.abs(p.forecast)<=1200&&(p.status==="scored"?finite(p.actual)&&Math.abs(p.actual)<=12000:["missing-actual","pending"].includes(p.status)&&p.actual===null));
const round=r=>r?.status==="missed"?keys(r,"gw status")&&gw(r.gw):keys(r,"gw status model selector cutoff home captain defenders")&&gw(r.gw)&&["checked","pending"].includes(r.status)&&okCode(r.model)&&okCode(r.selector)&&epoch(r.cutoff)&&[r.home,r.captain,r.defenders].every(p=>pick(p)&&(r.status==="pending"?["pending","missing-forecast"].includes(p.status):p.status!=="pending"));
function group(c){
  if(!keys(c,"model selector metrics cleanSheets")||!okCode(c.model)||!okCode(c.selector)||!Array.isArray(c.metrics)||!c.metrics.length||c.metrics.length>50||!c.metrics.every(metric)||!uniq(c.metrics.map(r=>[r.lead,r.role,r.metric].join("/")))||
    !Array.isArray(c.cleanSheets)||!c.cleanSheets.length||c.cleanSheets.length>5||!c.cleanSheets.every(chance)||!uniq(c.cleanSheets.map(r=>r.lead)))return false;
  const grouped=new Map();
  for(const r of c.metrics){
    const k=r.lead+"/"+r.metric;if(!grouped.has(k))grouped.set(k,[]);grouped.get(k).push(r);
  }
  for(const rows of grouped.values()){
    const all=rows.find(r=>r.role==="All"),parts=rows.filter(r=>r.role!=="All");if(!all||!parts.length)return false;
    for(const k of ["eligible","missingForecast","pending","missingActual","scored"])if(parts.reduce((n,p)=>n+p[k],0)!==all[k])return false;
    for(const k of ["meanForecast","meanActual","mae","bias"])if(all.scored&&!nearly(parts.reduce((n,p)=>n+(p[k]??0)*p.scored,0)/all.scored,all[k]))return false;
  }
  for(const r of c.metrics){
    const other=c.metrics.find(p=>p.role===r.role&&p.lead===r.lead&&p.metric!==r.metric);
    if(!other||other.eligible!==r.eligible||!c.cleanSheets.some(s=>s.lead===r.lead))return false;
  }
  return c.cleanSheets.every(r=>grouped.has(r.lead+"/points"));
}
export function validSummary(s,season,now=Date.now()){
  if(!keys(s,"schema season asOf evaluation sourceRevision outcomeDigest inputDigest rounds cohorts")||s.schema!==1||!validSeason(season)||s.season!==season||!integer(s.asOf)||s.asOf<0||s.asOf>now||s.evaluation!=="fk1-score-v1"||
    typeof s.sourceRevision!=="string"||!/^[a-f0-9]{40}$/.test(s.sourceRevision)||![s.inputDigest,s.outcomeDigest].every(x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x))||
    !Array.isArray(s.rounds)||s.rounds.length>38||!s.rounds.every((r,i)=>round(r)&&(!i||r.gw>s.rounds[i-1].gw)&&(r.status!=="checked"||r.cutoff<=s.asOf))||
    !Array.isArray(s.cohorts)||s.cohorts.length>38||!s.cohorts.every(group)||!uniq(s.cohorts.map(codeKey)))return false;
  const codes=new Set(s.cohorts.map(codeKey)),roundCodes=new Set(s.rounds.filter(r=>r.status!=="missed").map(codeKey));
  return codes.size===roundCodes.size&&[...codes].every(k=>roundCodes.has(k));
}
