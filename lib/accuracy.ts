/** Checked facts only: do not coerce an absent observation to numerical zero. */
export type Observation = {forecast:number|null; actual:number|null};
const measured=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
export function errorStats(rows:readonly Observation[]){
  let scored=0,abs=0,signed=0;
  for(const {forecast,actual} of rows){if(measured(forecast)&&measured(actual)){const d=forecast-actual;scored++;abs+=Math.abs(d);signed+=d}}
  return {eligible:rows.length,scored,mae:scored?abs/scored:null,bias:scored?signed/scored:null};
}
export function brier(rows:readonly Observation[]):number|null{
  let scored=0,sum=0;
  for(const {forecast,actual} of rows)if(measured(forecast)&&forecast>=0&&forecast<=1&&(actual===0||actual===1)){sum+=(forecast-actual)**2;scored++}
  return scored?sum/scored:null;
}

type TrackedWeek={gw:number;xi:readonly number[];captain:number};
type Checked={season:string;completedGameweeks:readonly number[];players:readonly {id:number;weeks:readonly {gw:number;points:number|null}[]}[]};
type Tracked={season?:string;targetGW:number;horizon:number;hit:number;original:readonly TrackedWeek[];proposed:readonly TrackedWeek[]};
export type Replay={status:"pending"|"unavailable";hold:null;proposed:null;gross:null;net:null;outcome:null}|{status:"scored";hold:number;proposed:number;gross:number;net:number;outcome:"win"|"tie"|"loss"};
export function scoreTracked(idea:Tracked,data:Checked):Replay{
  const no=(status:"pending"|"unavailable"):Replay=>({status,hold:null,proposed:null,gross:null,net:null,outcome:null});
  const {targetGW:start,horizon:n}=idea;
  if((idea.season&&idea.season!==data.season)||!Number.isInteger(n)||n<1||n>5||!Number.isInteger(start)||start<1||start+n-1>38||
     !Array.isArray(idea.original)||!Array.isArray(idea.proposed)||idea.original.length!==n||idea.proposed.length!==n||
     !Number.isInteger(idea.hit)||idea.hit<0||idea.hit%4!==0)return no("unavailable");
  const weeks=[idea.original,idea.proposed];
  const valid=(w:TrackedWeek,i:number)=>w&&w.gw===start+i&&Array.isArray(w.xi)&&w.xi.length===11&&new Set(w.xi).size===11&&w.xi.includes(w.captain)&&w.xi.every(id=>Number.isSafeInteger(id)&&id>0);
  if(!weeks.every(list=>list.every(valid)))return no("unavailable");
  if(idea.original.some(w=>!data.completedGameweeks.includes(w.gw)))return no("pending");
  const history=new Map(data.players.map(p=>[p.id,p.weeks]));
  if(history.size!==data.players.length)return no("unavailable");
  const total=(w:readonly TrackedWeek[])=>{
    let sum=0;
    for(const round of w)for(const id of round.xi){const rows=history.get(id)?.filter(o=>o.gw===round.gw);
      if(rows?.length!==1||!measured(rows[0].points))return null;
      sum+=rows[0].points*(round.captain===id?2:1);
    }
    return sum;
  };
  const hold=total(idea.original),proposed=total(idea.proposed);
  if(hold===null||proposed===null)return no("unavailable");
  const gross=proposed-hold,net=gross-idea.hit;
  return {status:"scored",hold,proposed,gross,net,outcome:net>0?"win":net<0?"loss":"tie"};
}
