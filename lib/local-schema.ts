import { uniqueIds, type TeamData } from "./local-team-data";
import type { WatchBaseline } from "./local-watch";
import { exact, integer, objectLike, validIdea, ideaKeys, type IdeaData } from "./local-idea";
export const stores = ["watch","teams","ideas"] as const;
export type StoreName = typeof stores[number];
export type BaseRow={season:string;schemaVersion:1;revision:number;savedAt:number};
export type WatchRow = BaseRow & {playerId:number;addedAt:number;baseline:WatchBaseline};
export type TeamRow = BaseRow & TeamData;
export type IdeaRow = BaseRow & IdeaData & {ideaId:string};
const meta=["season","schemaVersion","revision","savedAt"];
export const teamKeys=["ids","sell10","bank10","ft","financeGW","financeAt"];
const baselineKeys=["price10","status","news","chanceNext","lastThreePoints","lastThreeGws","ownership","nextFixtures","xPts","xMins","window","observedAt","forecastAt","sourceRevision"];
export function validSeason(s:unknown):s is string { return typeof s==="string"&&/^\d{4}-\d{4}$/.test(s)&&+s.slice(5)===+s.slice(0,4)+1; }
const nullableNumber=(n:unknown)=>n===null||(typeof n==="number"&&Number.isFinite(n));
const percent=(n:unknown)=>n===null||(typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=100);
const gws=(v:unknown,size:number)=>Array.isArray(v)&&v.length<=size&&v.every((x,i)=>integer(x,1,38)&&(i===0||x>v[i-1]));
const epochOrNull=(v:unknown)=>v===null||integer(v,0);
export const validBaseline=(v:unknown):v is WatchBaseline=>objectLike(v)&&exact(v,baselineKeys)
  &&(v.price10===null||integer(v.price10,0,9999))&&[v.status,v.news].every(x=>x===null||typeof x==="string")
  &&percent(v.chanceNext)&&percent(v.ownership)&&nullableNumber(v.lastThreePoints)&&gws(v.lastThreeGws,3)
  &&Array.isArray(v.nextFixtures)&&v.nextFixtures.every(x=>typeof x==="string")
  &&nullableNumber(v.xPts)&&nullableNumber(v.xMins)&&gws(v.window,5)&&epochOrNull(v.observedAt)&&epochOrNull(v.forecastAt)
  &&typeof v.sourceRevision==="string"&&v.sourceRevision.length>0;
export const validTeamData=(v:unknown):v is TeamData=>{
  if(!objectLike(v)||!uniqueIds(v.ids)||v.ids.length!==15||!objectLike(v.sell10))return false;
  const ids=v.ids;
  return Object.entries(v.sell10).every(([k,n])=>String(Number(k))===k&&ids.includes(Number(k))&&(n===null||integer(n,1,9999)))
    &&(v.bank10===null||integer(v.bank10,0,9999))&&(v.ft===null||integer(v.ft,0,5))
    &&(v.financeGW===null||integer(v.financeGW,1,38))&&epochOrNull(v.financeAt)
    &&((v.financeGW===null)===(v.financeAt===null));
};
function row(v:unknown,season:string):v is Record<string,unknown> {
  return objectLike(v)&&v.season===season&&v.schemaVersion===1&&integer(v.revision,1)&&integer(v.savedAt,0);
}
export const watchRow=(v:unknown,season:string):v is WatchRow=>row(v,season)&&exact(v,[...meta,"playerId","addedAt","baseline"])
  &&integer(v.playerId,1)&&integer(v.addedAt,0)&&validBaseline(v.baseline);
export const teamRow=(v:unknown,season:string):v is TeamRow=>row(v,season)&&exact(v,[...meta,...teamKeys])&&validTeamData(v);
export const ideaRow=(v:unknown,season:string):v is IdeaRow=>row(v,season)&&exact(v,[...meta,...ideaKeys,"ideaId"])
  &&typeof v.ideaId==="string"&&/^[0-9a-f]{64}$/.test(v.ideaId)&&validIdea(v);
