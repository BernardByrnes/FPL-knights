"use client";

import { useMemo, useState } from "react";
import { chooseLineup, type PlanInput, type TransferChoice, type WeekLineup } from "../lib/planning";
import { namedLineupIssue, planningView, type PlannerData, type PlannerTeam } from "../lib/planning-view";
import type { DatasetView, ProjectionView } from "../lib/types";
import PlannerLineup from "./planner-lineup";
import TeamTransfers from "./team-transfers";
import SquadOptimiser from "./optimizer";
import styles from "./planner-studio.module.css";

export type TrackPlan = (ctx: {
  input: PlanInput; choice: TransferChoice; baseline: WeekLineup[]; forecastRevision: string;
}) => Promise<void> | void;
export interface PlannerStudioProps {
  section: "lineup" | "transfers" | "optimiser";
  active?: boolean;
  data: DatasetView;
  projections: ProjectionView | null;
  team: PlannerTeam | null;
  adviceReady: boolean;
  current: () => boolean;
  onEdit: () => void;
  onProfile: (id: number) => void;
  onCompare: (outId: number, inId: number) => void;
  onTrack?: TrackPlan;
  onFinder?: () => void;
}
type SectionProps = PlannerStudioProps & { view: PlannerData };

function LineupSection({ data, view, team, adviceReady, onEdit, onFinder, onProfile }: SectionProps) {
  const [selected, setSelected] = useState<number | null>(null);
  const week = selected !== null && view.input.gw.includes(selected) ? selected : view.input.gw[0];
  const index = view.input.gw.indexOf(week);
  const pick = useMemo(() => team && adviceReady && index >= 0 ? chooseLineup(view.roster, index) : null,
    [view, team, index, adviceReady]);
  const normalized = useMemo(() => new Map(view.input.players.map(p => [p.id, p])), [view]);
  return <section className={"panel " + styles.section} aria-label="Starting XI and bench">
    <h2>Starting XI and bench</h2>
    <p className={styles.muted}>{team?.preview ? "Unsaved preview. This roster has not replaced your saved squad."
      : "Pick from your own squad. All scores are estimates, not official manager points."}</p>
    <div className={styles.controls}>
      {!!view.input.gw.length && <label>Lineup gameweek
        <select aria-label="Lineup gameweek" value={week} onChange={e => setSelected(Number(e.target.value))}>
          {view.input.gw.map(g => <option key={g} value={g}>GW{g}</option>)}
        </select>
      </label>}
      <button onClick={onEdit}>Edit team</button>
    </div>
    {pick ? <PlannerLineup lineup={pick} data={data} byId={view.players} normalized={normalized} week={week} index={index} onProfile={onProfile}/>
      : <div className={styles.notice} role="status">
        <p>{!team ? "Save a legal 15-player squad or explicitly preview a valid squad to choose a lineup."
          : !adviceReady || index < 0 ? "A current forecast is unavailable. Your squad is unchanged."
          : namedLineupIssue(view, index)}</p>
        {team && onFinder && <button onClick={onFinder}>Open standalone Transfer Finder</button>}
      </div>}
  </section>;
}

export default function PlannerStudio(props: PlannerStudioProps) {
  const { data, projections, team, active = true, section } = props;
  const view = useMemo(() => planningView(data, projections, team), [data, projections, team]);
  return <div className={styles.studio} hidden={!active} data-planner-studio>
    <div hidden={section !== "lineup"}><LineupSection {...props} view={view}/></div>
    <div hidden={section !== "transfers"}><TeamTransfers {...props} view={view} panelActive={active && section === "transfers"}/></div>
    <div hidden={section !== "optimiser"}><SquadOptimiser {...props} view={view} panelActive={active && section === "optimiser"}/></div>
  </div>;
}
