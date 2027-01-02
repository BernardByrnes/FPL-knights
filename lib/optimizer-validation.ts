import { ascending, cents, chooseLineup, eligible, formations, formationName, legalRoster, QUOTAS, roleIndex, sameIds, validId, validWeeks, validateLineup, type PlanInput, type PlanningPlayer, type WeekLineup } from "./planning-lineup";
export type Mode = "bestXI"|"freeHit"|"wildcard";
export interface OptOptions {mode:Mode;budget10:number;lock:number[];exclude:number[];noDoubts:boolean;minMinutes:number;formation:string;avoid:number[][]}
export const defaultOptions=(mode:Mode="bestXI"):OptOptions=>({mode,budget10:1060,lock:[],exclude:[],minMinutes:0,noDoubts:false,formation:"auto",avoid:[]});
export interface OptPlan {
  ids:number[]; cost10:number; score:number; optimal:boolean; weeks:WeekLineup[];
  status:"Optimal"|"Feasible - time limit"; proofPasses:number;
}
export function activeWeeks(s:PlanInput,o:OptOptions):number[]{return o.mode==="wildcard"?s.gw.slice(0,5):s.gw.slice(0,1);}
export function optimizerIssue(s:PlanInput,o:OptOptions):string|null {
  if(!s||!o||!validWeeks(s.gw))return "No complete forecast window.";
  if(!["bestXI","freeHit","wildcard"].includes(o.mode)||!Number.isSafeInteger(o.budget10)||o.budget10<1||o.budget10>9999)
    return "Choose a mode and budget between 0.1 and 999.9 million.";
  if(!Number.isInteger(o.minMinutes)||o.minMinutes<0||o.minMinutes>90||typeof o.noDoubts!=="boolean")return "Minimum average minutes must be from 0 to 90.";
  if(o.formation!=="auto"&&!formations.some(f=>formationName(f)===o.formation))return "Choose a legal formation.";
  if(!Array.isArray(s.players)||s.players.some(p=>!validId(p.id))||new Set(s.players.map(p=>p.id)).size!==s.players.length)return "Missing or duplicate player ID.";
  const byId=new Map(s.players.map(p=>[p.id,p]));
  const idList=(xs:unknown):xs is number[]=>Array.isArray(xs)&&new Set(xs).size===xs.length&&xs.every(id=>byId.has(id));
  if(!idList(o.lock)||!idList(o.exclude)||o.lock.some(i=>o.exclude.includes(i)))return "Conflicting, unknown or duplicate locks/exclusions.";
  if(!Array.isArray(o.avoid)||o.avoid.length>2||o.avoid.some(ids=>!idList(ids)||ids.length!==15))return "Only two complete earlier squads may be excluded.";
  if(new Set(o.avoid.map(ids=>ids.slice().sort(ascending).join(","))).size!==o.avoid.length)return "Prior squad exclusions must be distinct.";
  const n=activeWeeks(s,o).length;
  const lock=o.lock.map(i=>byId.get(i)!);
  if(lock.some(p=>!allowed(p,n,o)))return "A locked player fails the active availability, forecast or minutes filters.";
  if(lock.some(p=>lock.filter(q=>q.team===p.team).length>3)||QUOTAS.some((v,r)=>lock.filter(p=>roleIndex(p)===r).length>v))
    return "Locked players exceed the role or club limits.";
  if(lock.reduce((total,p)=>total+p.price10!,0)>o.budget10)return "Locked players exceed the full-squad budget.";
  return null;
}
export function allowed(p:PlanningPlayer,n:number,o:OptOptions) {
  return eligible(p,n) && !o.exclude.includes(p.id) && !(o.noDoubts && p.status==="d") &&
    p.minutes.slice(0,n).reduce<number>((t,m)=>t+m!,0)>=o.minMinutes*n;
}
export function rosterResult(roster:PlanningPlayer[],s:PlanInput,o:OptOptions,passes:number):OptPlan|null {
  if(!legalRoster(roster))return null;
  const weeks: WeekLineup[]=[];
  for(const [w,gw] of activeWeeks(s,o).entries()){
    const pick=chooseLineup(roster,w,o.formation); if(!pick)return null; weeks.push({gw,...pick});
  }
  return {ids:roster.map(p=>p.id).sort(ascending),cost10:roster.reduce((t,p)=>t+p.price10!,0),
    score:weeks.reduce((t,w)=>t+cents(w.score),0)/100,optimal:passes===4,proofPasses:passes,
    status:passes===4?"Optimal":"Feasible - time limit",weeks};
}
/** This certifies the displayed roster/lineups and arithmetic, not optimality.
 * Only four native zero-gap proofs promote an incumbent to Optimal. */
export function validatePlan(s:PlanInput,o:OptOptions,result:unknown):result is OptPlan {
  if(optimizerIssue(s,o)||!result||typeof result!=="object")return false;
  const a=result as OptPlan, gw=activeWeeks(s,o);
  if(!Array.isArray(a.ids)||a.ids.length!==15||new Set(a.ids).size!==15||!sameIds(a.ids,a.ids.slice().sort(ascending))||
      typeof a.optimal!=="boolean"||!Number.isInteger(a.proofPasses)||a.proofPasses<0||a.proofPasses>4||
      a.optimal!==(a.proofPasses===4)||a.status!==(a.optimal?"Optimal":"Feasible - time limit")||
      o.lock.some(id=>!a.ids.includes(id))||o.avoid.some(ids=>ids.every(i=>a.ids.includes(i))))return false;
  const map=new Map(s.players.map(p=>[p.id,p]));
  const roster=a.ids.map(id=>map.get(id)).filter((p):p is PlanningPlayer=>!!p);
  if(!legalRoster(roster)||roster.some(p=>!allowed(p,gw.length,o))||a.cost10!==roster.reduce((t,p)=>t+p.price10!,0)||
      a.cost10>o.budget10 || !Array.isArray(a.weeks)||a.weeks.length!==gw.length||
      a.weeks.some((v,i)=>!v||v.gw!==gw[i]||!validateLineup(roster,i,v,o.formation)))return false;
  return a.score===a.weeks.reduce((t,v)=>t+cents(v.score),0)/100;
}
