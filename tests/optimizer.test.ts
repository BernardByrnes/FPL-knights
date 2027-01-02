import {describe,it,expect} from "vitest";
import {defaultOptions,optimizerIssue,solvePlan,validatePlan} from "../lib/optimizer";
import {small,brute} from "./planning-fixture";
const opt=()=>({...defaultOptions("wildcard"),budget10:754});
describe("A20 real single-threaded HiGHS strategy search",()=>{
  it("proves and independently validates the full lexicographic toy solution",async()=>{
    const s=small(),o=opt(),a=await solvePlan(s,o);
    expect(a).not.toBeNull();if(!a)return;
    expect(a).toMatchObject({cost10:754,score:146,optimal:true,proofPasses:4});
    expect(a.weeks.map(w=>w.score)).toEqual([80,66]);expect(a.weeks.map(w=>w.captain)).toEqual([16,13]);
    const rosters=[15,14,13,16].map(id=>s.players.filter(p=>p.id!==id)).filter(ps=>ps.length===15);
    expect(Math.max(...rosters.map(ps=>brute(ps,0)+brute(ps,1)))).toBe(a.score);
    for(const bad of [{...a,cost10:750},{...a,score:150},{...a,ids:[...a.ids,15]},
      {...a,weeks:a.weeks.slice(1)},{...a,weeks:[{...a.weeks[0],gw:38},a.weeks[1]]},
      {...a,weeks:[{...a.weeks[0],xi:[15,...a.weeks[0].xi.slice(1)]},a.weeks[1]]}])expect(validatePlan(s,o,bad)).toBe(false);
    expect(validatePlan(s,{...o,formation:"5-4-1"},a)).toBe(false);expect(validatePlan(s,{...o,lock:[15]},a)).toBe(false);
    expect(validatePlan(s,{...o,avoid:[a.ids]},a)).toBe(false);expect(validatePlan(s,o,a)).toBe(true);
    const alt=await solvePlan(s,{...o,avoid:[a.ids]});
    expect(alt).not.toBeNull();expect(alt!.ids).not.toEqual(a.ids);
    const lock=await solvePlan(s,{...o,lock:[15]});expect(lock!.ids).toContain(15);
    expect((await solvePlan(s,{...o,budget10:750}))?.score).toBe(140);
    expect(await solvePlan(s,{...o,budget10:749})).toBeNull();
    expect((await solvePlan(s,{...o,mode:"freeHit"}))?.score).toBe(80);
  },20000);
  it("applies all controls, GW38, double weeks, and conflicting locks",async()=>{
    const s=small(),o=opt();expect(optimizerIssue(s,{...o,lock:[1],exclude:[1]})).toBeTruthy();
    expect(await solvePlan({...s,gw:[]},o)).toBeNull();
    s.gw=[38];s.players[15].points=[25];s.players[15].minutes=[155];s.players[15].status="d";
    const fit=await solvePlan(s,{...o,minMinutes:90,formation:"3-4-3"});expect(fit?.weeks).toHaveLength(1);
    expect(fit?.weeks[0].captain).toBe(16);expect(fit?.weeks[0].score).toBe(108);
    expect((await solvePlan(s,{...o,noDoubts:true}))?.ids).not.toContain(16);
    expect(await solvePlan(s,{...o,exclude:[2]})).toBeNull();
    expect(optimizerIssue(s,{...o,lock:[1,1]})).toBeTruthy();
  });
});
