// Helpers used by the real CSV producer. Unknowns are not zeros.
export const text=v=>v==null?'':String(v).trim();
export function numeric(v,label){if(!text(v))return null;const n=Number(v);if(!Number.isFinite(n))throw Error('Invalid '+label);return n;}
export function whole(v,label){const n=numeric(v,label);if(n===null)return null;const q=Math.round(n);if(q<0||Math.abs(n-q)>1e-6)throw Error('Invalid count for '+label);return Math.max(0,q);}
export function xg(v,label){const n=numeric(v,label);if(n===null)return null;if(n< -1e-6)throw Error('Invalid '+label);return Math.max(0,n);}
export function leagueFixtures(input,gw,teamMap){
 const ids=new Set(),pairs=new Set();
 return input.filter(row=>row.tournament==='prem').map(row=>{
  const matchId=text(row.match_id),home=teamMap.get(Number(row.home_team))?.short_name,away=teamMap.get(Number(row.away_team))?.short_name;
  if(Number(row.gameweek)!==gw||!home||!away||home===away||!matchId||ids.has(matchId)||pairs.has(home+'|'+away))throw Error('Invalid or duplicate league fixture in GW'+gw);
  ids.add(matchId);pairs.add(home+'|'+away);return {gw,matchId,home,away,source:row};
 }).sort((a,b)=>a.matchId<b.matchId?-1:a.matchId>b.matchId?1:0);
}
export function coverage(fixtures,clubs,registry){
 if(!fixtures.length)return 'unknown';
 const represented=new Set(fixtures.flatMap(f=>[f.home,f.away]));
 if(registry){const key=f=>[f.matchId,f.home,f.away].join('|');const expected=new Set(registry.map(key));return expected.size===registry.length&&fixtures.length===registry.length&&fixtures.every(f=>expected.has(key(f)))?'complete':'unknown';}
 return clubs.length===20&&clubs.every(c=>represented.has(c))?'complete':'unknown';
}
export function buildWeekContext(gw,people,matchStats,league,teams,current){
 const historic=new Map();
 for(const p of people){const id=Number(p.player_id);if(!Number.isInteger(id)||id<1||historic.has(id))throw Error('Invalid GW player identity '+gw);historic.set(id,p);}
 const matchById=new Map(league.map(f=>[f.matchId,f]));
 const statById=new Map();
 for(const m of matchStats){const k=Number(m.player_id)+'|'+text(m.match_id);if(statById.has(k)){statById.set(k,null);continue;}statById.set(k,m);}
 return (id,r)=>{
  const player=historic.get(id);const same=player&&(!text(player.player_code)||!text(current.get(id)?.player_code)||text(player.player_code)===text(current.get(id).player_code));
  const club=same?teams.get(Number(player.team_code))?.short_name:null;
  const matches=club?league.filter(f=>f.home===club||f.away===club):null;
  const one=matches?.length===1?matches[0]:null;
  const goals=whole(r.goals_scored,'goals'),minutes=whole(r.minutes,'minutes');
  const positionAtMatch=same&&['Goalkeeper','Defender','Midfielder','Forward'].includes(player.position)?player.position:null;
  let shots=null;
  if(minutes===0&&goals===0)shots=0;
  else if(one&&matchById.get(one.matchId)?.source?.player_stats_processed==='True'){
   const entry=statById.get(id+'|'+one.matchId);
   if(entry){try{const n=whole(entry.total_shots,'shots');if(n!==null&&minutes!==null&&goals!==null&&whole(entry.minutes_played,'match minutes')===minutes&&whole(entry.goals,'match goals')===goals&&goals<=n)shots=n;}catch{/* Optional, never replace a verified core observation. */}}
  }
  return {gw,points:numeric(r.event_points,'points'),minutes,xg:xg(r.expected_goals,'xg'),xa:xg(r.expected_assists,'xa'),goals,assists:whole(r.assists,'assists'),starts:whole(r.starts,'starts'),cleanSheets:whole(r.clean_sheets,'clean sheets'),defensive:whole(r.defensive_contribution,'defensive contributions'),matchCount:matches?.length??null,venue:one?(one.home===club?'H':'A'):null,shots,positionAtMatch};
 };
}
