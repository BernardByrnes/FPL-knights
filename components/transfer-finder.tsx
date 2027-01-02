import { useState } from "react";
import { Search } from "lucide-react";
import { projectionTotal } from "@/lib/projections";
import { money, number } from "@/lib/metrics";
import type { Fixture, Player, ProjectionView } from "@/lib/types";
import { PlayerFlags, Kit, normalizeName } from "./player-context";
import { PickEvidence, knownOpponent, type PlayerActions, type FixtureText } from "./pick-evidence";
import { finderRanks } from "@/lib/finder-rank";
import styles from "./pick-evidence.module.css";

export default function TransferFinder({ players, data, fixtures, onCompare, completedGameweeks=[], onPlayer, onToggleWatch, watchedIds, fixtureText }: Omit<PlayerActions,'onCompare'> & {
 players: Player[];
 data: ProjectionView;
 fixtures: Fixture[]; completedGameweeks?:number[]; fixtureText?:FixtureText;
 onCompare: (outgoing: Player, incoming: Player) => void;
}) {
 const [query, setQuery] = useState("");
 const [outgoingId, setOutgoingId] = useState<number>();
 const [budget, setBudget] = useState("");
 const [horizon, setHorizon] = useState(Math.min(5, data.gameweeks.length));
 const [differentials, setDifferentials] = useState(false);
 const length = Math.min(horizon,data.gameweeks.length);
 const weeks = data.gameweeks.slice(0, length);
 const rows = new Map(data.rows.map(row => [row.id, row]));
 const outgoing = players.find(player => player.id === outgoingId);

 const shortlist = query.trim() && !outgoing ? players.filter(player =>
  normalizeName(`${player.name} ${player.fullName}`).includes(normalizeName(query))
 ).slice(0, 6) : [];
 const { baseline, replacements, hold: favourHold } = finderRanks(players,data,outgoing,budget.trim()?Number(budget):0,weeks,differentials);

 function renderResult(player: Player, points: number | null, hold = false) {
  const minutes = projectionTotal(rows.get(player.id), weeks, "minutes");
  const gain = points != null && baseline != null ? points - baseline : null;
  const priceDifference = !hold && player.price != null && outgoing?.price != null
   ? Number((player.price - outgoing.price).toFixed(1)) : null;
  return <li className="transfer-result" key={player.id}>
   <span className="transfer-identity"><Kit player={player}/><span><strong>{player.name}</strong>
    <small>{hold ? "Hold current player" : player.team} · {money(player.price)}
     {priceDifference ? ` (${priceDifference > 0 ? "+" : "−"}${money(Math.abs(priceDifference))})` : ""}
     {player.ownership != null && ` · ${number(player.ownership, 1)}% owned`}</small>
    <PlayerFlags player={player}/>
   </span></span>
   <span className="transfer-numbers"><strong>{number(points, 2)} xPts</strong><small>{number(minutes, 0)} expected min</small>
    {!hold && gain != null && <b className={gain > 0 ? "gain-positive" : gain < 0 ? "gain-negative" : ""}>
     {gain !== 0 && Math.abs(gain)<0.005 ? (gain>0?"+":"−")+"<0.01" : (gain>0?"+":"")+number(gain,2)} gross xPts vs hold
    </b>}
   </span>
   {fixtures.length > 0 && <span className="transfer-fixtures">{weeks.map(gw =>
    <small key={gw}>GW{gw} {knownOpponent(fixtures, player.team, gw, fixtureText)}</small>
   )}</span>}
   {!hold && outgoing && <button className="outline-button" onClick={() => onCompare(outgoing, player)}>Compare</button>}
   <PickEvidence player={player} completed={completedGameweeks} fixtures={fixtures} weeks={weeks} fixtureText={fixtureText} points={points} minutes={minutes}
     context={hold?"Holding keeps the existing player as the baseline.":number(points,2)+" xPts against "+number(baseline,2)+" for "+(outgoing?.name??"the current player")+
       ". This is a gross comparison; hit costs and free transfers require My Team."} actions={{onPlayer,onToggleWatch,watchedIds}}/>
  </li>;
 }

 return <section className="panel transfer-panel" aria-labelledby="transfer-title">
  <h2 id="transfer-title">Find a replacement</h2>
  <p className="muted">Compare same-position players by projected gain. Enter the most you can spend on the incoming player.</p>
  <div className="transfer-controls">
   {outgoing ? <button className="outline-button" onClick={() => { setOutgoingId(undefined); setQuery(""); }}>
    Change {outgoing.name}
   </button> : <label className="search"><Search size={16}/><input aria-label="Player to replace"
    value={query} onChange={event => setQuery(event.target.value)} placeholder="Search for a player to replace"/></label>}
   <label className="projection-price">Max budget (£m)<input type="number" min="3" max="25" step="0.1"
    value={budget} onChange={event => setBudget(event.target.value)}/></label>
   <label className="transfer-window">Forecast window<select value={length} onChange={event => setHorizon(Number(event.target.value))}>
    {[...new Set([1, 3, 5].map(length => Math.min(length, data.gameweeks.length)))].map(length =>
     <option key={length} value={length}>{length} {length === 1 ? "gameweek" : "gameweeks"}</option>)}
   </select></label>
   <label className="ownership-filter"><input type="checkbox" checked={differentials} onChange={event => setDifferentials(event.target.checked)}/>
    Under 10% owned</label>
  </div>
  {shortlist.length > 0 && <div className="search-results">
   {shortlist.map(player => <button key={player.id} onClick={() => {
    setOutgoingId(player.id);
    if (!budget && player.price != null) setBudget(player.price.toFixed(1));
   }}><span>{player.name} <small>{player.team} · {player.position}</small><PlayerFlags player={player}/></span><b>{money(player.price)}</b></button>)}
  </div>}
  {!outgoing && query.trim() && !shortlist.length && <p className="muted">No players match this search.</p>}
  {outgoing && <>
   {favourHold&&<p className={styles.hold} role="status">Favour holding {outgoing.name}: no qualifying alternative has more projected points over this window.</p>}
   <ul className="transfer-results">{renderResult(outgoing, baseline, true)}
    {replacements.map(({ player, points }) => renderResult(player, points))}
   </ul>
   {baseline == null ? <p className="muted">This player has an incomplete forecast for the selected window.</p>
    : !replacements.length && <p className="muted">No alternatives match this budget and filter.</p>}
  </>}
 </section>;
}
