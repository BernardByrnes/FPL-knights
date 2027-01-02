import { oneBookingFromBan } from "@/lib/discipline";
import { money, number } from "@/lib/metrics";
import { periodStats } from "@/lib/periods";
import type { Fixture, Player } from "@/lib/types";
import styles from "./pick-evidence.module.css";

export type PlayerActions = { onPlayer?: (p:Player)=>void; onCompare?: (p:Player)=>void;
  onToggleWatch?: (p:Player)=>void; watchedIds?: ReadonlySet<number>; canCompare?: (p:Player)=>boolean };
export type FixtureText = (team:string, gw:number)=>string;
/** When a verified coverage-aware label was not supplied, absence is unknown, not a blank. */
export function knownOpponent(fixtures: Fixture[], team: string, gw:number, resolver?:FixtureText) {
  return resolver?.(team,gw) ?? (fixtures.filter(f=>f.gw===gw && (f.home===team || f.away===team))
    .map(f=>f.home===team?f.away+" (H)":f.home+" (A)").join(" · ") || "Unknown");
}
export function PickActions({player,onPlayer,onCompare,onToggleWatch,watchedIds,canCompare}:PlayerActions & {player:Player}) {
  const starred=watchedIds?.has(player.id)??false;
  return <div className={styles.actions}>
    {onPlayer&&<button type="button" onClick={()=>onPlayer(player)} aria-label={"View profile for "+player.name}>Profile</button>}
    {onCompare&&<button type="button" onClick={()=>onCompare(player)} disabled={canCompare?!canCompare(player):false} aria-label={"Compare "+player.name}>Compare</button>}
    {onToggleWatch&&<button type="button" aria-label={(starred?"Remove ":"Add ")+player.name+(starred?" from watchlist":" to watchlist")}
      aria-pressed={starred} onClick={()=>onToggleWatch(player)}>{starred?"★ Watching":"☆ Watch"}</button>}
  </div>;
}
const statuses:Record<string,string>={a:"Available",d:"Doubtful",i:"Injured",s:"Suspended",u:"Unavailable",n:"Unavailable"};
export function PickEvidence({player,completed,fixtures,weeks,fixtureText,context,points,minutes,actions}:{
  player:Player; completed:readonly number[]; fixtures:Fixture[];weeks:number[];fixtureText?:FixtureText;context:string;
  points:number|null|undefined;minutes:number|null|undefined;actions?:PlayerActions;
}){
  const period=periodStats(player,completed,3);
  const window=(g:readonly number[])=>g.length?"GW"+g[0]+(g.length>1?"–"+g[g.length-1]:""):"No checked rounds";
  const status=statuses[player.status??""]??"Unknown";
  const risk=oneBookingFromBan(player.yellowCards,player.clubMatchesPlayed);
  return <details className={styles.evidence}><summary>Why this pick?</summary>
    <p>{context}</p>
    <dl><div><dt>Forecast · {weeks.length?window(weeks):"unavailable"}</dt>
      <dd>{number(points,2)} xPts · {number(minutes,1)} xMins · current {money(player.price)} · {number(player.ownership,1)}% owned</dd></div>
      <div><dt>Near-term fixtures</dt><dd>{weeks.length?weeks.slice(0,3).map(gw=>"GW"+gw+" "+knownOpponent(fixtures,player.team,gw,fixtureText)).join(" · "):"Unavailable"}</dd></div>
      <div><dt>Observed · {window(period.gameweeks)} ({period.knownRounds}/{period.roundCount} rounds)</dt>
        <dd>{number(period.xg,2)} xG · {number(period.xa,2)} xA · {number(period.xgi,2)} xGI · {number(period.defconPct,1)}% DEFCON hits</dd></div>
      <div><dt>Availability / discipline</dt><dd>{status}{player.chanceNext!=null?" · "+player.chanceNext+"% chance next GW":""} · {player.yellowCards!=null?player.yellowCards+" yellow cards":"cards unknown"}
        {risk?" · one booking from a ban":player.yellowCards==null || player.clubMatchesPlayed==null?" · booking risk unknown":""}{player.news?" · "+player.news:""}</dd></div>
    </dl>
    <p className="muted">A dash means unavailable evidence. Forecasts are estimates; no extra minutes, ownership or fixture multiplier is applied.</p>
    {actions&&<PickActions player={player} {...actions}/>}
  </details>;
}
