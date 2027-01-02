import { describe, expect, it } from "vitest";
import { nextCaptains, rankCaptains } from "../lib/captains";
import { rankGems, type GemCategory, type GemContext } from "../lib/gems";
import { finderRanks } from "../lib/finder-rank";
import type { Player, ProjectionView } from "../lib/types";

const checked=[1,2,3,4,5,6];
const player=(id=1, extras:Partial<Player>={},editWeek:(g:number)=>object=()=>({}))=>({
  id,name:"Player "+id,fullName:"Player "+id,position:"Defender",team:"ARS",price:5,ownership:9.9,status:"a",
  weeks:checked.map(gw=>({gw,minutes:gw<=3?40:60,points:4,xg:gw===5?1:0,xa:gw===5?.75:0,
    goals:0,assists:0,starts:gw>=5?1:0,defensive:gw>=4?10:5,matchCount:1,venue:"H",shots:1,...editWeek(gw)})),
  ...extras,
}) as unknown as Player;
const forecast=(players:Player[], points=4,minutes=60):ProjectionView=>({updatedAt:"2027-01-01T00:00:00Z",gameweeks:[7,8],
  rows:players.map(p=>({id:p.id,weeks:{7:{points,minutes},8:{points,minutes}}}))});
const context=(players:Player[], extra: Partial<GemContext>={}):GemContext=>({completedGameweeks:checked,projection:forecast(players),ready:true,swings:{ARS:.15},...extra});
const inList=(category:GemCategory,p:Player, extras:Partial<GemContext>={})=>rankGems(category,[p],context([p],extras)).length>0;

describe("captain eligibility, joins and simple rank",()=>{
  const raw = [
    [1,10,90,"i",3],[2,8,70,"a",10],[3,8,85,"a",9.9],[4,7,90,"d",2],[5,8,85,"a",12],[6,20,null,"a",0],
  ] as const;
  it("excludes unavailable and missing minutes; sorts ties by minutes then ID; strictly below 10%",()=>{
    const pool=raw.map(([id,xPts,xMins,status,ownership])=>({id,xPts,xMins,status,ownership}));
    expect(rankCaptains(pool).map(p=>p.id)).toEqual([3,5,2,4]); expect(rankCaptains(pool,true).map(p=>p.id)).toEqual([3,4]);
    expect(rankCaptains([{...pool[1],chanceNext:0},{...pool[2],status:"?"},{...pool[3],xPts:NaN}])).toEqual([]);
    expect(rankCaptains([{...pool[0],status:"a"},...pool.slice(1)])[0].id).toBe(1);
  });
  it("joins the correct ID and next GW, ignores future totals, sorts before limiting",()=>{
    const players=Array.from({length:8},(_,i)=>player(i+1)); const data=forecast(players);
    data.rows[7].weeks[7].points=10; data.rows[6].weeks[8].points=50; data.rows.push({id:99,weeks:{7:{points:55,minutes:90}}});
    expect(nextCaptains(players,data,7).map(p=>p.id)).toEqual([8,1,2,3,4]); expect(nextCaptains(players,data,8)).toEqual([]);
  });
});
describe("eight independently filtered shortlists",()=>{
  const p=player();
  it("differentials: ownership strictly below ten, complete xPts and minutes per actual GW",()=>{
    expect(inList("differentials",p)).toBe(true); expect(inList("differentials",player(1,{ownership:10}))).toBe(false);
    expect(inList("differentials",p,{projection:forecast([p],3.999)})).toBe(false);
    expect(inList("differentials",p,{projection:forecast([p],4,59.99)})).toBe(false);
    const f=forecast([p]); f.rows[0].weeks[8].minutes=null; expect(inList("differentials",p,{projection:f})).toBe(false);
  });
  it("budget: positive price, position ceiling, per-round xPts and minutes",()=>{
    expect(inList("budget",p,{projection:forecast([p],3,60)})).toBe(true);expect(inList("budget",player(1,{price:5.1}))).toBe(false);
    expect(inList("budget",player(1,{price:0}))).toBe(false);expect(inList("budget",player(1,{position:"Midfielder",price:6.5}))).toBe(true);
    expect(inList("budget",player(1,{position:"Forward",price:6.51}))).toBe(false);
    expect(inList("budget",p,{projection:forecast([p],2.999,61)})).toBe(false);
  });
  it("sleeping and creative: three checked GWs, 180 minutes and distinct, inclusive gaps",()=>{
    expect(inList("sleeping",p)).toBe(true);expect(inList("creative",p)).toBe(true);
    expect(inList("sleeping",player(1,{},g=>g===5?{xg:.999}:{}))).toBe(false);
    expect(inList("creative",player(1,{},g=>g===5?{xa:.749}:{}))).toBe(false);
    expect(inList("sleeping",player(1,{},g=>g===5?{minutes:59}:{}))).toBe(false);
    expect(inList("creative",p,{completedGameweeks:[1,3,4,6]})).toBe(false);
    expect(inList("sleeping",p,{ready:false,projection:null})).toBe(true);
  });
  it("emerging: full preceding three, two starts and inclusive 20-minute improvement",()=>{
    expect(inList("emerging",p)).toBe(true);expect(inList("emerging",player(1,{},g=>g===5?{starts:0}:{}))).toBe(false);
    expect(inList("emerging",player(1,{},g=>g===1?{minutes:41}:{}))).toBe(false);
    expect(inList("emerging",p,{completedGameweeks:[2,3,4,5,6]})).toBe(false);
  });
  it("defensive: three or more appearances and 60% of them, not averaged across rounds",()=>{
    expect(inList("defensive",p)).toBe(true);expect(inList("defensive",player(1,{},g=>g===4?{defensive:9}:{}))).toBe(false);
    expect(inList("defensive",player(1,{},g=>g===4?{matchCount:2}:{}))).toBe(false);
    expect(inList("defensive",player(1,{position:"Goalkeeper"}))).toBe(false);
  });
  it("fixture: complete swing and expected minutes, never forward advice for a stale forecast",()=>{
    expect(inList("fixtures",p)).toBe(true);expect(inList("fixtures",p,{swings:{ARS:.149}})).toBe(false);
    expect(inList("fixtures",p,{swings:{ARS:null}})).toBe(false);
    for(const category of ["differentials","budget","fixtures"] as const)expect(inList(category,p,{ready:false})).toBe(false);
  });
  it("rotation: either real decline qualifies; a warning can include an injury, never a buy promotion",()=>{
    const injured=player(1,{status:"i"},g=>({minutes:g<=3?80:60}));
    const hits=rankGems("rotation",[injured],context([injured],{ready:false}));
    expect(hits[0]).toMatchObject({score:20,warning:true}); expect(inList("rotation",p,{projection:forecast([p],4,40)})).toBe(true);
    expect(inList("rotation",p,{projection:forecast([p],4,40.1)})).toBe(false);
    expect(inList("rotation",p,{ready:false,projection:forecast([p],4,40)})).toBe(false);
    expect(inList("budget",injured)).toBe(false);
  });
  it("sorts before limiting, excludes unknown and confirmed unavailable, leaves factual history visible",()=>{
    const ps=Array.from({length:7},(_,i)=>player(i+1)), f=forecast(ps); f.rows[6].weeks[7].points=9;
    expect(rankGems("differentials",ps,context(ps,{projection:f})).map(r=>r.player.id)).toEqual([7,1,2,3,4,5]);
    expect(inList("sleeping",player(1,{status:"x"}))).toBe(false); expect(inList("sleeping",player(1,{chanceNext:0}))).toBe(false);
  });
});
describe("standalone transfer comparison",()=>{
  const p=player(1), alt=player(2), high=player(3,{ownership:10}), out=player(4,{status:"i"}), other=player(5,{position:"Forward"});
  const players=[p,alt,high,out,other], f=forecast(players);
  it("keeps the eligible, affordable same-position set and explicitly favours a tied hold",()=>{
    expect(finderRanks(players,f,p,5,[7],true)).toMatchObject({baseline:4,hold:true,replacements:[{player:{id:2}}]});
    expect(finderRanks(players,f,p,4.9,[7],false).replacements).toEqual([]);
    const incomplete=forecast(players);incomplete.rows[0].weeks[8].points=null;
    expect(finderRanks(players,incomplete,p,5,[7,8],false)).toMatchObject({baseline:null,hold:false,replacements:[]});
  });
});
