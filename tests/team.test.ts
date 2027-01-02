import {describe,it,expect} from "vitest";
import {emptyTeam,parseMoney10,validateTeam,confirmedFinance,replaceIds,fromLookup,LookupSession,lookupUnavailable} from "../lib/team";
const ids=Array.from({length:15},(_,i)=>i+1), season="2026-2027";
const players=ids.map(id=>({id,name:id<3?"Namesake":"Member",position:id<3?"Goalkeeper":id<8?"Defender":id<13?"Midfielder":"Forward",team:"C"+(id%5),price:5,status:id===1?"i":"a"}));
describe("A15.manual roster and finance",()=>{
  it("allows a legal, injured and namesake roster without assumed sale proceeds",()=>{
    const t={...emptyTeam(),ids};expect(validateTeam(t,players)).toEqual([]);expect(confirmedFinance(t,players,20)).toBe(false);
    expect(validateTeam({...t,ids:[...ids.slice(0,14),2]},players)).not.toEqual([]);
    expect(validateTeam(t,players.map((p,i)=>i===13?{...p,position:"Defender"}:p)).length).toBeGreaterThan(0);
    expect(parseMoney10("")).toBe(null);expect(parseMoney10("0")).toBe(0);expect(parseMoney10("12.3")).toBe(123);
    for(const x of ["1.01","1e2","-1","1000","Infinity"])expect(()=>parseMoney10(x)).toThrow();
  });
  it("checks all confirmed sales, target round, bank and FT; refresh and swap do not silently merge finances",()=>{
    const t={...emptyTeam(),ids,sell10:Object.fromEntries(ids.map(x=>[x,50])),ft:0,bank10:0,financeGW:20,financeAt:Date.now()};
    expect(confirmedFinance(t,players,20)).toBe(true);
    expect(confirmedFinance(t,players,21)).toBe(false);
    expect(confirmedFinance(t,players.map(p=>p.id===2?{...p,price:4.9}:p),20)).toBe(false);
    expect(validateTeam({...t,ft:6},players)).not.toEqual([]);
    const swapped=replaceIds(t,[16,...ids.slice(1)]);expect(swapped.sell10[1]).toBeUndefined();expect(swapped.financeGW).toBe(null);
    const draft=fromLookup({season,gw:19,ids});expect(draft.sell10).toEqual({});expect(draft.ft).toBe(null);expect(draft.bank10).toBe(null);
  });
});
describe("A15.latest lookup generation and pure preview",()=>{
  const preview=(gw:number)=>Response.json({season,gw,ids},{headers:{"X-FK-Lookup-Basis":"deadline","X-FK-Through-GW":"19"}});
  const ctx={season,targetGW:20,draftRevision:1};
  for(const order of ["old-first","old-last"]) it("ignores stale response ("+order+")",async()=>{
    const release:((value:Response)=>void)[]=[],signals:AbortSignal[]=[];
    const session=new LookupSession((_url,init)=>{signals.push(init!.signal!);return new Promise<Response>(r=>release.push(r));});
    const a=session.request("101",ctx),b=session.request("102",ctx);
    expect(signals[0].aborted).toBe(true);expect(session.pending).toBe(true);
    if(order==="old-first"){release[0](preview(17));expect(await a).toBe(null);expect(session.pending).toBe(true);release[1](preview(19));}
    else {release[1](preview(19));await b;release[0](preview(17));}
    expect(await b).toEqual({season,gw:19,ids});expect(await a).toBe(null);expect(session.pending).toBe(false);expect(session.lastThroughGW).toBe(19);
  });
  it("ignores late handlers after draft change, GW refresh, cancel or tab leave",async()=>{
    for(const action of ["draft","GW","cancel","leave"]){
      let release!:(value:Response)=>void;
      const session=new LookupSession(()=>new Promise(r=>{release=r;}));const c={...ctx};
      const result=session.request("103",c,()=>c);
      if(action==="draft")c.draftRevision++;if(action==="GW")c.targetGW++;
      session.invalidate();release(preview(19));expect(await result).toBe(null);expect(session.pending).toBe(false);
    }
  });
  it("errors have no submitted data and never alter a draft",async()=>{
    const t={...emptyTeam(),ids:[1,2]};const before=JSON.stringify(t);
    const disabled=new LookupSession(async()=>Response.json({error:"lookup_disabled"},{status:503}));
    await expect(disabled.request("104",ctx)).rejects.toThrow(lookupUnavailable);
    expect(JSON.stringify(t)).toBe(before);
  });
});
