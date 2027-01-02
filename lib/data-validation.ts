import type {Dataset} from "./types";
type Row=Record<string,unknown>;
const rec=(v:unknown):v is Row=>!!v&&typeof v==="object"&&!Array.isArray(v);
const str=(v:unknown):v is string=>typeof v==="string"&&v.trim().length>0;
const num=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const posInt=(v:unknown):v is number=>num(v)&&Number.isInteger(v)&&v>0;
const count=(v:unknown):v is number=>num(v)&&Number.isInteger(v)&&v>=0;
const nullable=(v:unknown,test:(v:unknown)=>boolean)=>v===null||test(v);
const gw=(v:unknown):v is number=>posInt(v)&&v<=38;
const date=(v:unknown):v is string=>str(v)&&/^\d{4}-\d\d-\d\dT/.test(v)&&Number.isFinite(Date.parse(v));
const positions=["Goalkeeper","Defender","Midfielder","Forward"];
const optionalMetrics=["yellowCards","clubMatchesPlayed","chanceNext","ownership","transfersIn","transfersOut","priceChange"];
const requiredMetrics=["price","points","minutes","starts","goals","assists","xg","xa","xgi","cleanSheets","defensive","form","ppg"];
const unique=(values:unknown[])=>new Set(values).size===values.length;
const nonneg=(v:unknown)=>num(v)&&v>=0;
export function validSeason(value:unknown):value is Dataset{
 if(!rec(value)||value.season!=="2026-2027"||!date(value.updatedAt)||!str(value.sourceCommit)||!(/^[a-f0-9]{40}$/.test(value.sourceCommit))||!gw(value.snapshotGameweek))return false;
 if(value.roundDeadlines!==undefined&&(!Array.isArray(value.roundDeadlines)||!value.roundDeadlines.every(r=>rec(r)&&gw(r.gw)&&date(r.deadline))||!unique(value.roundDeadlines.map(r=>r.gw))))return false;
 const v2=value.schemaVersion===2;if(value.schemaVersion!==undefined&&value.schemaVersion!==1&&!v2)return false;
 const done=value.completedGameweeks;if(!Array.isArray(done)||!done.every((n,i)=>gw(n)&&n===i+1&&n<=Number(value.snapshotGameweek)))return false;
 if(!nullable(value.nextGameweek,gw)||!nullable(value.deadline,date)||(value.nextGameweek!==null&&!date(value.deadline)))return false;
 const players=value.players;if(!Array.isArray(players)||players.length<=100)return false;
 const clubs=new Map<number,string>(),ids=new Set<number>();
 for(const p of players){if(!rec(p)||!posInt(p.id)||ids.has(p.id)||!str(p.name)||!str(p.fullName)||!str(p.team)||!posInt(p.teamCode)||!positions.includes(String(p.position)))return false;
  if(clubs.has(p.teamCode)&&clubs.get(p.teamCode)!==p.team)return false;clubs.set(p.teamCode,p.team);ids.add(p.id);
  if(!requiredMetrics.every(k=>nullable(p[k],num))||!optionalMetrics.every(k=>p[k]===undefined||nullable(p[k],num))||!Array.isArray(p.weeks))return false;
  if(!nullable(p.price,v=>num(v)&&v>=3&&v<=20)||!nullable(p.minutes,nonneg)||!nullable(p.ownership??null,v=>num(v)&&v>=0&&v<=100)||!nullable(p.chanceNext??null,v=>num(v)&&v>=0&&v<=100))return false;
  let last=0;for(const w of p.weeks){if(!rec(w)||!gw(w.gw)||!done.includes(w.gw)||w.gw<=last)return false;last=w.gw;
   if(!nullable(w.points,num)||!nullable(w.minutes,count)||!nullable(w.xg,nonneg)||!nullable(w.xa,nonneg))return false;
   if(v2&&(!["goals","assists","starts","cleanSheets","defensive","matchCount","shots"].every(k=>nullable(w[k],count))||!nullable(w.positionAtMatch,v=>positions.includes(String(v)))||!nullable(w.venue,v=>v==="H"||v==="A")||(w.matchCount!==1&&w.venue!==null)))return false;
  }
 }
 if(clubs.size!==20||!unique([...clubs.values()]))return false;
 const teams=new Set(clubs.values()),known=(v:unknown)=>str(v)&&teams.has(v);
 const fixtures=value.fixtures??[], probs=value.teamChances??[];
 if(!Array.isArray(fixtures)||!Array.isArray(probs))return false;
 const matches=new Map<string,Row>();const keys=new Set<string>();let lastGW=0,lastId="";
 for(const f of fixtures){if(!rec(f)||!gw(f.gw)||!known(f.home)||!known(f.away)||f.home===f.away||value.nextGameweek===null||f.gw<Number(value.nextGameweek)||f.gw>Math.min(38,Number(value.nextGameweek)+4))return false;
  if(v2){if(!str(f.matchId)||matches.has(f.matchId)||lastGW>f.gw||(lastGW===f.gw&&f.matchId<lastId))return false; matches.set(f.matchId,f);lastGW=f.gw;lastId=f.matchId;}
  const k=[f.gw,f.home,f.away].join("|");if(keys.has(k))return false;keys.add(k);
 }
 const sides=new Map<string,Row[]>();for(const c of probs){if(!rec(c)||!gw(c.gw)||!known(c.team)||!known(c.opponent)||c.team===c.opponent||typeof c.atHome!=="boolean"||!num(c.cleanSheet)||!num(c.toScore)||c.cleanSheet<0||c.cleanSheet>1||c.toScore<0||c.toScore>1)return false;
  if(v2){if(!str(c.matchId))return false;const f=matches.get(c.matchId);if(!f||f.gw!==c.gw||f[c.atHome?"home":"away"]!==c.team||f[c.atHome?"away":"home"]!==c.opponent)return false;const a=sides.get(c.matchId)||[];a.push(c);sides.set(c.matchId,a);}
 }
 for(const pair of sides.values()){if(pair.length!==2||pair[0].atHome===pair[1].atHome||Math.abs(Number(pair[0].toScore)+Number(pair[1].cleanSheet)-1)>1e-6||Math.abs(Number(pair[1].toScore)+Number(pair[0].cleanSheet)-1)>1e-6)return false;}
 if(v2){const cover=value.fixtureCoverage;if(!rec(cover)||!Array.isArray(value.results))return false;
  const next=value.nextGameweek;const window=typeof next==="number"?Array.from({length:Math.min(5,39-next)},(_,i)=>next+i):[];
  if(Object.keys(cover).length!==window.length||window.some(n=>cover[n]!=="complete"&&cover[n]!=="unknown"))return false;
  const rid=new Set<string>();for(const r of value.results){if(!rec(r)||!gw(r.gw)||!done.includes(r.gw)||!str(r.matchId)||rid.has(r.matchId)||matches.has(r.matchId)||!known(r.home)||!known(r.away)||r.home===r.away||!nullable(r.homeScore,count)||!nullable(r.awayScore,count))return false;rid.add(r.matchId);}
 }
 return true;
}
export function chooseSeason(local:unknown,remote:unknown):Dataset|null{
 const a=validSeason(local)?local:null,b=validSeason(remote)?remote:null;if(!a||!b)return a??b;
 const delta=Date.parse(b.updatedAt)-Date.parse(a.updatedAt);return delta>0||(!delta&&b.schemaVersion===2&&a.schemaVersion!==2)?b:a;
}
