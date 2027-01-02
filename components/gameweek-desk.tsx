import { useState } from "react";
import { ArrowLeftRight, ArrowRight, Crown, List, RefreshCw } from "lucide-react";
import type { Fixture, Player, ProjectionView } from "@/lib/types";
import type { Squad, SquadPick } from "@/lib/squad";
import { formatEAT } from "@/lib/time";
import { money, number } from "@/lib/metrics";
import { Kit, PlayerFlags } from "./player-context";
import { nextCaptains } from "@/lib/captains";
import { PickEvidence, knownOpponent, type PlayerActions, type FixtureText } from "./pick-evidence";
import styles from "./pick-evidence.module.css";

const pitchPositions = ["Goalkeeper", "Defender", "Midfielder", "Forward"];

function PitchMarkings() {
 return <svg className="pitch-lines" viewBox="0 0 800 460" fill="none" preserveAspectRatio="none" aria-hidden>
  <path d="M62 16H738L792 446H8ZM35 225H765"/>
  <ellipse cx="400" cy="225" rx="82" ry="51"/>
  <path d="M248 16 242 88H558L552 16M328 16 326 43H474L472 16M352 88Q400 125 448 88
   M222 446 231 357H569L578 446M316 446 319 416H481L484 446M345 357Q400 314 455 357
   M332 16V4H468V16M322 446V458H478V446M60 30Q80 29 81 16M719 16Q719 29 740 30
   M10 427Q35 427 35 446M765 446Q765 427 790 427"/>
  {[60,225,390].map(y=><ellipse key={y} cx="400" cy={y} rx="3" ry="2" fill="currentColor"/>)}
 </svg>;
}

export default function GameweekDesk({ squad, projection, players, nextGameweek, fixtures, onPlayer, onPlan, onForecast, completedGameweeks=[], onCompare, onToggleWatch, watchedIds, canCompare, fixtureText }: PlayerActions & {
 squad: Squad | null;
 projection: ProjectionView | null;
 players: Player[];
 nextGameweek: number | null;
 fixtures: Fixture[];
 onPlayer: (player: Player) => void;
 completedGameweeks?: number[]; fixtureText?:FixtureText;
 onPlan: () => void;
 onForecast: () => void;
}) {
 const [list, setList] = useState(false);
 const [differentials,setDifferentials] = useState(false);
 const byId = new Map(players.map(player => [player.id, player]));
 const starters = squad?.picks.filter(pick => pick.starter) ?? [];
 const bench = (squad?.picks.filter(pick => !pick.starter) ?? []).sort((a, b) => {
  const goalkeeper = (pick: SquadPick) => Number(byId.get(pick.id)?.position === "Goalkeeper");
  return goalkeeper(b) - goalkeeper(a) || b.points - a.points;
 });
 const rows = pitchPositions.map(position => starters.filter(pick => byId.get(pick.id)?.position === position));
 const captain = starters.find(pick => pick.captain);
 const vice = starters.filter(pick => pick !== captain).sort((a, b) => b.points - a.points)[0];
 const leaders = nextCaptains(players,projection,nextGameweek,differentials);

 function renderPick(pick: SquadPick) {
  const player = byId.get(pick.id);
  if (!player) return null;
  const role = pick.captain ? "Captain" : pick === vice ? "Vice-captain" : "";
  return <button key={pick.id} className="pitch-player" onClick={() => onPlayer(player)}
   aria-label={`${player.name}, ${player.team}, ${number(pick.points, 2)} projected points${role ? ", " + role : ""}`}>
   <span className="pitch-kit"><Kit player={player}/>{role && <span className={pick.captain ? "captain-mark" : "captain-mark vice"}>{pick.captain ? "C" : "V"}</span>}</span>
   <span className="nameplate">
    <strong title={player.name}>{player.name}</strong>
    <span className="list-meta">{player.team} · {money(player.price)}</span>
    {list && pick.starter && nextGameweek && <span className="list-opponent">{knownOpponent(fixtures, player.team, nextGameweek,fixtureText)}</span>}
    <b>{number(pick.points, 2)}<span> xPts</span></b>
   </span>
  </button>;
 }

 return <div className="gameweek-desk">
  <section className="panel squad-panel" aria-labelledby="squad-title">
   <div className="squad-heading">
    <div>
     <div className="squad-identity"><h2 id="squad-title">{nextGameweek ? `Gameweek ${nextGameweek}` : "Gameweek preview"}</h2>
      {squad && <span className="formation">{rows.slice(1).map(row=>row.length).join("-")}</span>}
     </div>
     <p className="squad-subtitle">{squad?.optimal ? "Best projected squad" : "Projected squad"}</p>
    </div>
    {squad && <div className="squad-totals">
     <div><b>{number(squad.points, 2)}</b><small>XI xPts<span> · captain included</span></small></div>
     <div><b>{money(squad.cost)}</b><small>Squad<span> · £{squad.budget}m cap</span></small></div>
    </div>}
   </div>
   {squad ? <>
    <div className={list ? "pitch is-list" : "pitch"} role="group" aria-label="Starting XI">
     <button className="view-toggle" onClick={()=>setList(!list)} aria-label={list ? "Show pitch" : "Show squad list"}>
      {list ? <svg viewBox="0 0 20 16" width="17" height="15" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="1" y="1" width="18" height="14" rx="1"/><path d="M10 1V15"/><circle cx="10" cy="8" r="3"/></svg> : <List size={16}/>}
      {list ? "Pitch" : "List"}
     </button>
     {!list && <PitchMarkings/>}
     {rows.map((row, index) => <div className="pitch-row" key={pitchPositions[index]}>
      {list && <h3>{pitchPositions[index]}{row.length>1?"s":""}</h3>}{row.map(renderPick)}
     </div>)}
    </div>
    <div className="squad-bench"><h3>Bench</h3><div>{bench.map(renderPick)}</div></div>
    {projection && <p className="squad-note"><RefreshCw size={12}/> Forecast updated {formatEAT(projection.updatedAt)}</p>}
   </> : <div className="pitch-unavailable"><PitchMarkings/><p>{projection
     ? "A valid squad could not be generated from this forecast."
     : "The next squad will appear when forecasts are available."}</p></div>}
  </section>
  <aside className="desk-tools" aria-label="Gameweek tools">
   <section className="panel transfer-hero">
    <ArrowLeftRight size={24} aria-hidden/>
    <h2>Transfer Finder</h2>
    <p>Find a better pick for your budget.</p>
    <button className="primary" onClick={onPlan} disabled={!projection} aria-label="Open Transfer Finder">
     {projection ? "Find a replacement" : "Awaiting forecast"} <ArrowRight size={16}/>
    </button>
   </section>
   <section className="panel captain-picks" aria-label="Captain picks">
    <header><Crown size={21}/><h2>Captain picks</h2>{nextGameweek && <small>GW{nextGameweek}</small>}</header>
    {projection&&nextGameweek&&<label className={styles.captainFilter}><input type="checkbox" checked={differentials} onChange={e=>setDifferentials(e.target.checked)}/> Differential picks only (under 10%)</label>}
    {leaders.length ? <>
     <div className="pick-columns"><span>Player</span><span>Fixture</span><span>xPts</span></div>
     <ol style={{gridAutoRows:"auto"}}>{leaders.map(({player, points, minutes},i)=><li key={player.id} style={{flexDirection:"column"}}>
      <button onClick={()=>onPlayer(player)}>
       <span className="pick-rank">{i+1}</span><Kit player={player}/>
       <span className="pick-name"><strong>{player.name}</strong><small>{player.team} · {money(player.price)}</small>
       <span className={styles.captainTag}>{i===0?"Best projected":"Alternative"}{player.ownership!=null && player.ownership<10?" · Differential":""}</span></span>
       <span className="opponent">{nextGameweek && knownOpponent(fixtures,player.team,nextGameweek,fixtureText)}</span>
       <b>{number(points,2)}</b>
      </button>
      <div className={styles.captainInfo}><PlayerFlags player={player}/><PickEvidence player={player} completed={completedGameweeks} fixtures={fixtures} weeks={nextGameweek?[nextGameweek]:[]}
        fixtureText={fixtureText} context={"Rank "+(i+1)+" by next-GW xPts before doubling. Ties use higher xMins then lower player ID."}
        points={points} minutes={minutes} actions={{onPlayer,onCompare,onToggleWatch,watchedIds,canCompare}}/></div>
     </li>)}</ol>
    </> : <p className="muted">No eligible captain candidates match the current forecast and ownership filter.</p>}
    <button className="all-projections" onClick={onForecast}>View all projections <ArrowRight size={16}/></button>
   </section>
  </aside>
 </div>;
}
