import { number } from "@/lib/metrics";
import type { Player, TeamChance } from "@/lib/types";

type RankingRow = {
 key: string | number;
 name: string;
 context: string;
 value: string;
 onSelect?: () => void;
};

function RankingTable({ title, period, rows }: { title: string; period: string; rows: RankingRow[] }) {
 return <section className="category-ranking">
  <header><h3>{title}</h3><span>{period}</span></header>
  {rows.length ? <table aria-label={title}>
   <colgroup><col className="category-rank-col"/><col/><col className="category-value-col"/></colgroup>
   <thead className="sr-only"><tr><th scope="col">Rank</th><th scope="col">Name</th><th scope="col">Value</th></tr></thead>
   <tbody>{rows.map(({ key, name, context, value, onSelect }, index) => {
    const identity = <><strong title={name}>{name}</strong><small>{context}</small></>;
    return <tr key={key}>
     <td className="category-rank">{index + 1}</td>
     <td className="category-identity">{onSelect ? <button onClick={onSelect}>{identity}</button> : identity}</td>
     <td className="category-value">{value}</td>
    </tr>;
   })}</tbody>
  </table> : <p className="ranking-empty">Data unavailable.</p>}
 </section>;
}

export default function OverviewRankings({ players, forecastGameweeks, teamChances, gameweek, onSelect }: {
 players: Player[];
 forecastGameweeks: readonly number[];
 teamChances?: TeamChance[];
 gameweek: number | null;
 onSelect: (player: Player) => void;
}) {
 function playerRows(metric: "projectedPoints" | "defensive", decimals: number): RankingRow[] {
  return players.flatMap(player => {
   const value = player[metric];
   return value == null || !Number.isFinite(value) ? [] : [{ player, value }];
  }).sort((a, b) => b.value - a.value || a.player.id - b.player.id).slice(0, 6).map(({ player, value }) => ({
   key: player.id, name: player.name, context: player.team, value: number(value, decimals), onSelect: () => onSelect(player),
  }));
 }

 function teamRows(metric: "cleanSheet" | "toScore"): RankingRow[] {
  return (teamChances ?? []).filter(row => row.gw === gameweek && Number.isFinite(row[metric]))
   .sort((a, b) => b[metric] - a[metric] || a.team.localeCompare(b.team)).slice(0, 6).map(row => ({
    key: `${row.team}-${row.opponent}-${row.atHome}`, name: row.team,
    context: `${row.opponent} (${row.atHome ? "H" : "A"})`, value: `${Math.round(row[metric] * 100)}%`,
   }));
 }

 const period = gameweek ? `GW${gameweek}` : "Next GW";
 const firstForecastWeek = forecastGameweeks[0];
 const lastForecastWeek = forecastGameweeks.at(-1);
 const forecastPeriod = firstForecastWeek == null ? "Upcoming" : firstForecastWeek === lastForecastWeek
  ? `GW${firstForecastWeek}`
  : `GW${firstForecastWeek}–${lastForecastWeek}`;
 return <section aria-labelledby="overview-rankings-title">
  <h2 className="overview-rankings-title" id="overview-rankings-title">Player rankings &amp; team chances</h2>
  <div className="category-grid">
   <RankingTable title="xPts" period={forecastPeriod} rows={forecastGameweeks.length?playerRows("projectedPoints", 2):[]}/>
   <RankingTable title="DEFCON" period="Season" rows={playerRows("defensive", 0)}/>
   <RankingTable title="Clean sheet" period={period} rows={teamRows("cleanSheet")}/>
   <RankingTable title="To score" period={period} rows={teamRows("toScore")}/>
  </div>
  <p className="muted team-chances-note">Team chances are xG model estimates per fixture.</p>
 </section>;
}
