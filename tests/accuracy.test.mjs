import {describe,expect,it} from "vitest";
import {errorStats,brier,scoreTracked} from "../lib/accuracy.ts";
import {buildCapture} from "../lib/history-capture.mjs";
import {scoreCaptures,validSummary} from "../lib/accuracy-summary.mjs";
const time=Date.UTC(2020,0,1),iso=t=>new Date(t).toISOString(),rev="a".repeat(40);
const ids=Array.from({length:12},(_,i)=>i+1),week=(gw,xi=ids.slice(0,11),captain=1)=>({gw,xi,captain});
const pick=(p,points,minutes=90)=>({id:p,weeks:[{gw:1,points,minutes},{gw:2,points,minutes}]});
const fixture=(matchId,gw,home,away)=>({matchId,gw,home,away});
const pair=(f,p)=>[{...f,atHome:true,team:f.home,opponent:f.away,cleanSheet:p,toScore:.5},{...f,atHome:false,team:f.away,opponent:f.home,cleanSheet:.5,toScore:1-p}];
function locked(g=1){
  const roles=["Goalkeeper",...Array(5).fill("Defender"),...Array(4).fill("Midfielder"),"Forward","Forward"];
  const first=fixture("stable",g,"AAA","BBB"), moved=fixture("late",g,"CCC","DDD");
  const season={season:"2026-2027",nextGameweek:g,deadline:iso(time+3600000),updatedAt:iso(time-500),sourceCommit:rev,
    players:ids.map((id,i)=>({id,position:roles[i],status:"a",chanceNext:100})),fixtures:[first,moved],teamChances:[...pair(first,.2),...pair(moved,1)],fixtureCoverage:{[g]:"complete"}};
  const targets=Array.from({length:5},(_,i)=>g+i);
  const proj={gameweeks:targets,sourceCommit:rev,sourceUpdatedAt:iso(time-1500),rows:ids.map(id=>({id,weeks:Object.fromEntries(targets.map(w=>[w,{points:id===12?null:id===2?-1:0,minutes:id===3?null:60}]))}))};
  const capture=buildCapture(season,proj,{home:ids.slice(0,11),homeCaptain:1,captains:[1,2]});
  return {capture,digest:"d".repeat(64),admittedAt:time,committedAt:time+20};
}
function actual(){
  return {season:"2026-2027",completedGameweeks:[1,2],updatedAt:iso(time+2*86400000),sourceCommit:rev,players:ids.map(id=>({...pick(id,id===2?-2:0),position:"Forward"})),
    results:[{...fixture("stable",1,"AAA","BBB"),homeScore:1,awayScore:0},{...fixture("late",2,"CCC","DDD"),homeScore:3,awayScore:0}]};
}
describe("A23 frozen point and probability errors",()=>{
  it("keeps zero and negative values and uses only observed pairs",()=>{
    const rows=[{forecast:4,actual:3},{forecast:6,actual:5},{forecast:2,actual:3},{forecast:null,actual:0}];
    expect(errorStats(rows)).toEqual({eligible:4,scored:3,mae:1,bias:1/3});expect(errorStats([{forecast:0,actual:null}]).mae).toBeNull();
    expect(errorStats([{forecast:0,actual:0},{forecast:-3,actual:-2}])).toEqual({eligible:2,scored:2,mae:.5,bias:-.5});
    expect(brier([{forecast:.75,actual:1},{forecast:.5,actual:0}])).toBe(.15625);expect(brier([{forecast:0,actual:0}])).toBe(0);
  });
  it("A23/A24 freezes roles and cohorts, skips wrong GW, tracks independent minute missingness and pending",()=>{
    const rec=locked(),data=actual(),s=scoreCaptures([rec],data);expect(validSummary(s,data.season)).toBe(true);
    const find=(metric,lead,role="All")=>s.cohorts[0].metrics.find(r=>r.metric===metric&&r.lead===lead&&r.role===role);
    expect(find("points",1)).toMatchObject({eligible:12,scored:11,missingForecast:1,pending:0});
    expect(find("minutes",1,"Defender")).toMatchObject({eligible:5,scored:4,missingForecast:1});
    expect(find("points",3)).toMatchObject({eligible:12,pending:11,missingForecast:1});
    expect(s.rounds[0].captain).toEqual({status:"scored",forecast:0,actual:0});
    const c=s.cohorts[0].cleanSheets[0];expect(c).toMatchObject({eligible:4,scored:2,missingActual:2});
    expect(c.bins.map(b=>b.scored)).toEqual([0,1,1,0,0]);
    expect(s.rounds[1]).toEqual({gw:2,status:"missed"});
    const other=locked(2);other.capture.model="independent-v2";
    expect(scoreCaptures([rec,other],data).cohorts).toHaveLength(2);
    const changed=structuredClone(s);changed.cohorts[0].metrics[0].eligible++;
    expect(validSummary(changed,data.season)).toBe(false);
    expect(validSummary({...s,ids:[1]},data.season)).toBe(false);
    const impossible=structuredClone(s);impossible.rounds[0].cutoff=8.64e15+1;
    expect(validSummary(impossible,data.season)).toBe(false);
    impossible.rounds[0].cutoff=s.asOf+1;
    expect(validSummary(impossible,data.season)).toBe(false);
    expect(validSummary(s,"2027-2028")).toBe(false);
    expect(()=>scoreCaptures([rec,rec],data)).toThrow();
    expect(()=>scoreCaptures([{...rec,committedAt:rec.capture.deadline}],data)).toThrow();
    expect(()=>scoreCaptures([rec],{...data,updatedAt:iso(time)})).toThrow();
    expect(()=>scoreCaptures([rec],{...data,players:[...data.players,data.players[0]]})).toThrow();
    expect(()=>scoreCaptures([rec],{...data,results:[...data.results,data.results[0]]})).toThrow();
  });
  it("joins both sides and venue of each known fixture independently, even in a double",()=>{
    const rec=locked(),data=actual();
    data.results[1]={...fixture("late",1,"CCC","DDD"),homeScore:0,awayScore:2};
    const c=scoreCaptures([rec],data).cohorts[0].cleanSheets[0];
    expect(c.scored).toBe(4);expect(c.bins[4]).toEqual({scored:1,meanForecast:1,observedRate:0});
    [data.results[0].home,data.results[0].away]=[data.results[0].away,data.results[0].home];
    expect(scoreCaptures([rec],data).cohorts[0].cleanSheets[0].missingActual).toBe(2);
    data.players[0].weeks[0].points=null;rec.capture.selection.home=null;rec.capture.selection.homeCaptain=null;rec.capture.coverage.missing.push("home");
    const round=scoreCaptures([rec],data).rounds[0];expect(round.captain.status).toBe("missing-actual");expect(round.home.status).toBe("missing-forecast");
  });
});
describe("A25 Personal simulation",()=>{
  const data={season:"2026-2027",completedGameweeks:[1],players:ids.map(id=>pick(id,id===12?15:10))};
  const idea={season:data.season,targetGW:1,horizon:1,original:[week(1)],proposed:[week(1,[...ids.slice(0,10),12])],hit:4};
  it("120 vs 125 less a single 4-point cost gives +1; replay never mutates stored XI",()=>{
    const before=JSON.stringify(idea);expect(scoreTracked(idea,data)).toEqual({status:"scored",hold:120,proposed:125,gross:5,net:1,outcome:"win"});
    expect(scoreTracked({...idea,original:idea.proposed},data).outcome).toBe("loss");
    expect(scoreTracked({...idea,original:idea.proposed,hit:0},data).outcome).toBe("tie");expect(JSON.stringify(idea)).toBe(before);
  });
  it("requires all checked weeks, all XI members and real captains",()=>{
    expect(scoreTracked(idea,{...data,completedGameweeks:[]}).status).toBe("pending");
    expect(scoreTracked(idea,{...data,players:data.players.slice(1)}).status).toBe("unavailable");
    expect(scoreTracked({...idea,season:"2027-2028"},data).status).toBe("unavailable");
    expect(scoreTracked({...idea,proposed:[week(1,ids.slice(0,11),12)]},data).status).toBe("unavailable");
    expect(scoreTracked({...idea,horizon:2,original:[week(1),week(2)],proposed:[week(1),week(2)]},data).status).toBe("pending");
  });
});
