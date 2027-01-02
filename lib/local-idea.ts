import { uniqueIds } from "./local-team-data";
export type IdeaWeek = {gw:number; xi:number[]; captain:number; score:number};
export type IdeaData = {targetGW:number; horizon:number; decisionAt:number; deadline:number; forecastRevision:string;
  original:IdeaWeek[]; proposed:IdeaWeek[]; out:number[]; in:number[]; hit:number};
export const objectLike=(v:unknown):v is Record<string,unknown>=>typeof v==="object"&&v!==null&&!Array.isArray(v);
export const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export const integer=(v:unknown,min:number,max=Number.MAX_SAFE_INTEGER):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const week=(v:unknown,gw:number):v is IdeaWeek=>objectLike(v)&&exact(v,["gw","xi","captain","score"])&&v.gw===gw&&uniqueIds(v.xi)
  &&v.xi.length===11&&integer(v.captain,1)&&v.xi.includes(v.captain)&&typeof v.score==="number"&&Number.isFinite(v.score);
export const ideaKeys=["targetGW","horizon","decisionAt","deadline","forecastRevision","original","proposed","out","in","hit"];
export function validIdea(v:unknown):v is IdeaData {
  if(!objectLike(v)||!integer(v.targetGW,1,38)||!integer(v.horizon,1,5)||v.targetGW+v.horizon>39||!integer(v.decisionAt,1)
    ||!integer(v.deadline,1)||v.decisionAt>=v.deadline||typeof v.forecastRevision!=="string"||v.forecastRevision.length===0
    ||!integer(v.hit,0,8)||v.hit%4!==0||!uniqueIds(v.out)||!uniqueIds(v.in)||v.out.length!==v.in.length||v.out.length>2
    ||v.hit>v.out.length*4||v.out.some(id=>(v.in as number[]).includes(id)))return false;
  const start=v.targetGW;
  return [v.original,v.proposed].every(arr=>Array.isArray(arr)&&arr.length===v.horizon&&arr.every((w,i)=>week(w,start+i)));
}
/** The IDs plus captains fix each replay. Decision time does not vary the identity. */
export async function ideaIdentity(season:string,v:IdeaData):Promise<string>{
  if(!validIdea(v))throw new Error("Cannot track an incomplete decision.");
  const sequences=(weeks:IdeaWeek[])=>weeks.map(w=>[w.gw,w.xi,w.captain]);
  const input=JSON.stringify([season,v.targetGW,v.horizon,v.forecastRevision,sequences(v.original),sequences(v.proposed),
    [...v.out].sort((a,b)=>a-b),[...v.in].sort((a,b)=>a-b),v.hit]);
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(input));
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,"0")).join("");
}
