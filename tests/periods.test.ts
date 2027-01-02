import { describe, expect, it } from "vitest";
import { periodStats } from "../lib/periods";
import { comparisonForPeriod, defaultComparisonKeys, leaderSummary } from "../lib/period-comparison";
import type { Player, ProjectionView } from "../lib/types";

const week = (gw:number, minutes:number, points:number, options={})=>({
  gw,minutes,points,goals:0,assists:0,starts:minutes>=60?1:0,xg:0,xa:0,cleanSheets:0,defensive:9,
  matchCount:1,venue:"H",shots:0,...options,
});
const player = (id:number, weeks: ReturnType<typeof week>[], extras={})=>({
  id,position:"Defender",price:5,name:"P"+id,team:"ARS",points:100,form:6.2,weeks,...extras,
}) as unknown as Player;
const alice=player(1,[week(14,90,40),week(15,90,7,{xg:.6,xa:.3,defensive:10,goals:1,shots:3}),week(16,0,0),week(17,45,3,{venue:"A",xg:.3,xa:.15,shots:1})]);
const rounds=[14,15,16,17];
describe("checked calendar period statistics",()=>{
  it("sums the actual last three rounds, using starts, verified venues and weighted denominators",()=>{
    const s=periodStats(alice,rounds,3);
    expect(s).toMatchObject({points:10,minutes:135,appearances:2,startPoints:7,starts:1,pointsPerStart:7,homePpg:7,awayPpg:3,
      sixtyPct:50,defconPct:50,minutesPerAppearance:67.5,conversionPct:25,roundCount:3});
    expect(s.xgi90).toBeCloseTo(.9); expect(s.xg90).toBeCloseTo(.6); expect(s.xa90).toBeCloseTo(.3);
    expect(periodStats({...alice,position:"Midfielder"},rounds,3).defconPct).toBe(0);
    expect(periodStats({...alice,position:"Goalkeeper"},rounds,3).defconPct).toBeNull();
  });
  it("preserves aggregate values for doubles and refuses to invent per-match or missing observations",()=>{
    const mixed={...alice,weeks:alice.weeks.map(w=>w.gw===15?{...w,matchCount:2}:w)};
    const s=periodStats(mixed,rounds,3);
    expect(s.points).toBe(10); expect(s.xg90).toBeCloseTo(.6);
    for(const key of ["appearances","pointsPerStart","conversionPct","defconPct","homePpg","sixtyPct"] as const)expect(s[key]).toBeNull();
    expect(periodStats({...alice,weeks:alice.weeks.filter(w=>w.gw!==16)},rounds,3).xgi90).toBeNull();
  });
  it("counts the points of a verified start even if recorded minutes were zero, and excludes substitute points",()=>{
    const p=player(3,[week(1,0,-2,{starts:1}),week(2,30,5,{starts:0})]);
    expect(periodStats(p,[1,2],3)).toMatchObject({starts:1,appearances:1,startPoints:-2,pointsPerStart:-2,points:3});
    const ambiguous=player(3,[week(1,0,-2,{starts:1,matchCount:2}),week(2,30,5,{starts:0})]);
    expect(periodStats(ambiguous,[1,2],3)).toMatchObject({starts:1,startPoints:null,pointsPerStart:null,points:3});
  });
  it("uses 60 inclusively, historical role, true sample sizes and null instead of division by zero",()=>{
    const p=player(2,[week(1,59,2,{defensive:10,positionAtMatch:"Midfielder"}),week(2,60,3,{defensive:10,positionAtMatch:"Defender"})]);
    expect(periodStats(p,[1,2],8)).toMatchObject({roundCount:2,sixtyPct:50,defconPct:50,conversionPct:null});
    expect(periodStats(p,[],3).minutes).toBeNull();
  });
});
describe("comparison modes and leader strip",()=>{
  const forecast={gameweeks:[37,38],updatedAt:"x",rows:[{id:1,weeks:{37:{points:3,minutes:null},38:{points:4,minutes:60}}}]} as ProjectionView;
  it("keeps snapshot, checked history and independently complete point/minute forecasts distinct",()=>{
    const season=comparisonForPeriod([alice],rounds,forecast,"season");
    expect(season.metrics.find(m=>m.key==="points")?.get(alice)).toBe(100);
    const last=comparisonForPeriod([alice],rounds,forecast,"last3");
    expect(last.metrics.find(m=>m.key==="points")?.get(alice)).toBe(10);
    expect(last.metrics.map(m=>m.key)).not.toContain("form");
    expect(last.metrics.map(m=>m.key)).not.toContain("projectedPoints");
    const next=comparisonForPeriod([alice],rounds,forecast,"next");
    expect(next.metrics.find(m=>m.key==="projectedPoints")?.get(alice)).toBe(7);
    expect(next.metrics.find(m=>m.key==="meanProjectedMinutes")?.get(alice)).toBeNull();
    expect(defaultComparisonKeys("next",next.metrics.map(m=>m.key))).toContain("week:38");
    expect(comparisonForPeriod([alice],rounds,null,"season").metrics.find(m=>m.key==="points")?.get(alice)).toBe(100);
    const one=comparisonForPeriod([alice],rounds,{...forecast,gameweeks:[38]},"next");
    expect(one.metrics.map(m=>m.key).filter(k=>k.startsWith("week:"))).toEqual(["week:38"]);
  });
  it("emits selected, comparable leaders only and names all ties at displayed precision",()=>{
    const players=[0.3001,0.3002,0.2,null].map((xg,i)=>player(i+1,[week(7,90,2,{xg,xa:0})]));
    const {metrics}=comparisonForPeriod(players,[7],null,"last3");
    expect(leaderSummary(players,metrics,["xgi90"],"last3")[0].players.map(p=>p.id)).toEqual([1,2]);
    expect(leaderSummary(players,metrics,[],"last3")).toEqual([]);
    expect(leaderSummary(players.slice(2),metrics,["xgi90"],"last3")).toEqual([]);
  });
});
