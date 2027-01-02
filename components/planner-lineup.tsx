"use client";

import { useState } from "react";
import { CircleHelp, LayoutList } from "lucide-react";
import { money, number } from "../lib/metrics";
import { fit, formationName, ROLES, type Lineup, type PlanningPlayer } from "../lib/planning-lineup";
import type { DatasetView, Player } from "../lib/types";
import { Kit, PlayerFlags } from "./player-context";
import styles from "./planner-studio.module.css";

function fixturesFor(data: DatasetView, team: string, gw: number) {
  const matches = data.fixtures?.filter(f => f.gw === gw && (f.home === team || f.away === team)) ?? [];
  if (matches.length) return matches.map(f => f.home === team ? f.away + " (H)" : f.home + " (A)").join(" · ");
  const coverage = (data as DatasetView & { fixtureCoverage?: Record<number, string> }).fixtureCoverage;
  return coverage?.[gw] === "complete" ? "Verified blank" : "Fixture unknown";
}
export { fixturesFor };

export function Risk({ player, normal, ix }: { player: Player; normal: PlanningPlayer; ix: number }) {
  const limited = normal.minutes[ix] !== null && normal.minutes[ix]! < 60;
  return <span className={styles.risk}>
    {!fit(normal, ix) && <small className={styles.caution}>Unavailable this GW</small>}
    {ix > 0 && !fit(normal, 0) && <small className={styles.caution}>Return uncertain</small>}
    <PlayerFlags player={player}/>
    {normal.chanceNext === 0 && normal.status === "a" && <small className={styles.caution}>0% next GW</small>}
    {limited && <small title="Low projected minutes can signal rotation">Minutes risk</small>}
  </span>;
}

export default function PlannerLineup({ lineup, data, byId, normalized, week, index, onProfile }: {
  lineup: Lineup;
  data: DatasetView;
  byId: Map<number, Player>;
  normalized: Map<number, PlanningPlayer>;
  week: number;
  index: number;
  onProfile: (id: number) => void;
}) {
  const [list, setList] = useState(false);
  const rows = ROLES.map(role => lineup.xi.filter(id => normalized.get(id)?.position === role));
  const form = formationName(rows.map(row => row.length));
  function pick(id: number, order?: number) {
    const player = byId.get(id), normal = normalized.get(id);
    if (!player || !normal) return null;
    const badge = id === lineup.captain ? "C" : id === lineup.vice ? "V" : "";
    const role = badge === "C" ? "Captain" : badge === "V" ? "Vice-captain"
      : order === 0 ? "Reserve goalkeeper" : order === undefined ? "" : "Outfield substitute " + order;
    return <li key={id} className={styles.playerSlot} data-player-id={id} data-role={role}>
      <button className={styles.pick} onClick={() => onProfile(id)} aria-label={
        [player.name, player.team, role, number(normal.points[index], 2) + " projected points"].filter(Boolean).join(", ")
      }>
        <span className={styles.playerKit}><Kit player={player}/>{badge && <small className={styles.armband} title={role}>{badge}</small>}</span>
        <strong>{player.name}</strong>
        <small>{player.team} · {money(player.price)}</small>
        {!!role && <small className={styles.role}>{role}</small>}
        <b>{number(normal.points[index], 2)} xPts</b>
        <small>{fixturesFor(data, player.team, week)} · {number(normal.minutes[index], 0)} xMins</small>
        <Risk player={player} normal={normal} ix={index}/>
      </button>
    </li>;
  }
  return <div className={styles.lineup} data-gw={week} aria-label={"GW" + week + " lineup"}>
    <div className={styles.lineupHead}>
      <div><h3>GW{week} · <span className={styles.formationBadge}>{form}</span></h3><p className={styles.muted}>Fixed XI; no simulated autosubs.</p></div>
      <div className={styles.lineupTotal}><strong>{number(lineup.score, 2)} xPts</strong><small>XI total · captain doubled</small></div>
      <button className={styles.viewToggle} aria-label={list ? "Show lineup pitch" : "Show lineup list"} aria-pressed={list} onClick={() => setList(v => !v)}>
        <LayoutList size={15} aria-hidden/> {list ? "Pitch" : "List"}
      </button>
    </div>
    <div className={list ? styles.list : styles.pitch} role="group" aria-label={list ? "Starting XI list" : "Starting XI pitch"}>
      {!list && <svg className={styles.markings} viewBox="0 0 800 460" preserveAspectRatio="none" fill="none" aria-hidden="true">
        <path d="M24 15H776V445H24ZM24 230H776M248 15V87H552V15M327 15V44H473V15M248 445V373H552V445M327 445V416H473V445"/>
        <ellipse cx="400" cy="230" rx="79" ry="48"/>
      </svg>}
      {rows.map((row, r) => <div className={styles.position} key={ROLES[r]}>
        {list && <h4>{ROLES[r]}{row.length > 1 ? "s" : ""}</h4>}
        <ul aria-label={ROLES[r] + " starters"}>{row.map(id => pick(id))}</ul>
      </div>)}
    </div>
    <h4 className={styles.benchTitle}>Bench · substitute order</h4>
    <ol className={styles.bench} aria-label="Bench in substitute order">{lineup.bench.map((id, order) => pick(id, order))}</ol>
    <p className={styles.explainer}><CircleHelp size={15} aria-hidden/> Individual xPts are before captain doubling. Fixtures and risk explain the pick, not an extra discount.</p>
  </div>;
}
