import { rosterErrors, uniqueIds, validEntry, type TeamPlayer } from "./team";

export type LookupSeason = {season:string;players:TeamPlayer[];completedGameweeks:number[];nextGameweek:number|null;
  deadline:string|null;roundDeadlines?:{gw:number;deadline:string}[]};
export type LookupService = { season:()=>Promise<LookupSeason|null>; enabled:boolean; providerOrigin?:string;
  transport?:typeof fetch; now?:()=>number };
const noStore={"Cache-Control":"no-store","Vary":"Origin"};
const problem=(status:number,error:string,extra:Record<string,string>={})=>Response.json({error},{status,headers:{...noStore,...extra}});
export const methodNotAllowed=()=>problem(405,"method_not_allowed",{Allow:"POST"});
class BodyLimit extends Error {}
async function boundedJSON(message: Pick<Request,"headers"|"body">,limit:number):Promise<unknown>{
  const declared=message.headers.get("content-length");
  if(declared!==null && (!/^\d+$/.test(declared)||Number(declared)>limit))throw new BodyLimit();
  if(!message.body)throw Error("empty");
  const reader=message.body.getReader(),data=new Uint8Array(limit);let n=0;
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;
      if(value.length>limit-n){void reader.cancel().catch(()=>{});throw new BodyLimit();}
      data.set(value,n);n+=value.length;
    }
  }finally{reader.releaseLock();}
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(data.subarray(0,n)));
}
function approvedOrigin(config:string|undefined):string|null{
  if(!config)return null;
  try{const u=new URL(config);return u.protocol==="https:" && !u.username && !u.password &&
    u.pathname==="/" && !u.search && !u.hash && (config===u.origin||config===u.origin+"/") ? u.origin : null;}catch{return null;}
}
export function latestPublished(data:LookupSeason, now=Date.now()):{gw:number;basis:"deadline"|"latest-checked"}|null{
  const valid=(n:unknown):n is number=>Number.isInteger(n)&&Number(n)>=1&&Number(n)<=38;
  const checked=data.completedGameweeks.filter(valid).reduce((n,g)=>Math.max(n,g),0);
  const schedule=[...(data.roundDeadlines??[])];
  if(valid(data.nextGameweek)&&data.deadline)schedule.push({gw:data.nextGameweek,deadline:data.deadline});
  const passed=schedule.filter(s=>valid(s.gw)&&Number.isFinite(Date.parse(s.deadline))&&Date.parse(s.deadline)<=now)
    .reduce((n,s)=>Math.max(n,s.gw),0);
  return passed>=checked&&passed>0 ? {gw:passed,basis:"deadline"} : checked>0 ? {gw:checked,basis:"latest-checked"} : null;
}
/**
 * Next can normalize the internal request URL hostname to localhost even when a
 * same-origin browser connected to its literal loopback address. Treat the
 * incoming canonical Host as authoritative only for the same URL authority or
 * that narrow, same-scheme/port loopback normalization. Never trust forwarded
 * headers, arbitrary aliases, or a conflicting URL authority.
 */
function sameOrigin(req:Request):boolean {
  const origin=req.headers.get("origin"), host=req.headers.get("host"), url=new URL(req.url);
  if(!origin || !["http:","https:"].includes(url.protocol))return false;
  if(host===null)return origin===url.origin;
  let received:URL;
  try{received=new URL(url.protocol+"//"+host);}catch{return false;}
  if(received.host!==host || received.username || received.password || received.pathname!=="/" || received.search || received.hash)return false;
  const normalizedLoopback=url.hostname==="localhost" && ["127.0.0.1","[::1]"].includes(received.hostname) && received.port===url.port;
  return (received.origin===url.origin||normalizedLoopback)&&origin===received.origin;
}
export async function handleTeamLookup(req:Request, svc:LookupService):Promise<Response>{
  if(req.method!=="POST")return methodNotAllowed();
  if(!sameOrigin(req))return problem(403,"forbidden");
  if(req.url.includes("?")||req.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json")return problem(400,"invalid_request");
  let input:unknown;
  try{input=await boundedJSON(req,1024);}catch(e){return e instanceof BodyLimit?problem(413,"too_large"):problem(400,"invalid_request");}
  if(!input||typeof input!=="object"||Object.keys(input).join(",")!=="entryId"||!("entryId" in input)||!validEntry(input.entryId))
    return problem(400,"invalid_request");
  const origin=approvedOrigin(svc.providerOrigin);
  if(!svc.enabled||!origin)return problem(503,"lookup_disabled");
  let data:LookupSeason|null;try{data=await svc.season();}catch{data=null;}
  const through=data?latestPublished(data,svc.now?.()??Date.now()):null;
  if(!data||!through)return problem(404,"not_published");
  const signal=AbortSignal.timeout(5000);
  try{
    const response=await (svc.transport??fetch)(origin+"/v1/published-picks",{
      method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},cache:"no-store",
      credentials:"omit",redirect:"error",signal,body:JSON.stringify({entryId:input.entryId,season:data.season,throughGw:through.gw}),
    });
    if(!response.ok || response.redirected){
      void response.body?.cancel().catch(()=>{});
      if(!response.redirected&&response.status===404)return problem(404,"not_published");
      if(!response.redirected&&response.status===429)return problem(429,"busy");
      return problem(502,"invalid_provider");
    }
    const payload=await boundedJSON(response,16384);
    if(!payload||typeof payload!=="object"||Object.keys(payload).sort().join(",")!=="gw,ids,season")return problem(502,"invalid_provider");
    const p=payload as Record<string,unknown>;
    if(p.season!==data.season||typeof p.gw!=="number"||!Number.isInteger(p.gw)||p.gw<1||p.gw>through.gw||!uniqueIds(p.ids)||
      p.ids.length!==15||rosterErrors(p.ids,data.players).length>0)return problem(502,"invalid_provider");
    return Response.json({season:p.season,gw:p.gw,ids:p.ids},{headers:{...noStore,"X-FK-Lookup-Basis":through.basis,"X-FK-Through-GW":String(through.gw)}});
  }catch{return signal.aborted?problem(504,"timeout"):problem(502,"invalid_provider");}
}
