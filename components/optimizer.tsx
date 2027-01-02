"use client";

import { useMemo, useState } from "react";
import { money, number } from "../lib/metrics";
import { cents, chooseLineup, formations, formationName, type PlanningPlayer } from "../lib/planning-lineup";
import { activeWeeks, optimizerIssue, type Mode, type OptOptions, type OptPlan } from "../lib/optimizer-validation";
import { budgetFromSales, parseBudget10, type PlannerData } from "../lib/planning-view";
import { normalizeName } from "./player-context";
import PlannerLineup from "./planner-lineup";
import type { PlannerStudioProps } from "./planner-studio";
import styles from "./planner-studio.module.css";
import { usePlannerJob } from "./use-planner-job";

const modes: { id: Mode; name: string; detail: string }[] = [
  {id:"bestXI", name:"Best XI", detail:"Find a 15-player squad for one gameweek. The projected XI and its captain determine the primary score."},
  {id:"freeHit", name:"Free Hit", detail:"Temporary one-gameweek scenario. Exit to see your original squad. No chip is activated."},
  {id:"wildcard", name:"Wildcard", detail:"Build one fixed roster for up to five gameweeks. Choose a new XI and captain each week; no later transfers."},
];
type Props = PlannerStudioProps & { view: PlannerData; panelActive: boolean };

export default function SquadOptimiser({ view, data, team, adviceReady, current, onProfile, panelActive }: Props) {
  const [mode, setMode] = useState<Mode>("bestXI");
  const [budget, setBudget] = useState("106.0");
  const [minutes, setMinutes] = useState("0");
  const [noDoubts, setNoDoubts] = useState(false);
  const [formation, setFormation] = useState("auto");
  const [lock, setLock] = useState<number[]>([]);
  const [exclude, setExclude] = useState<number[]>([]);
  const [query, setQuery] = useState("");
  const [useMarketBudget, setUseMarketBudget] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const key = JSON.stringify([view.revision, adviceReady, mode, budget, minutes, formation, noDoubts, lock, exclude]);
  const [snapshot, setSnapshot] = useState<{ key: string; plans: OptPlan[]; index: number; noSolution: boolean; noAlternative: boolean } | null>(null);
  const [gameweek, setGameweek] = useState(0);
  if (snapshot && snapshot.key !== key) setSnapshot(null);
  const job = usePlannerJob(key, panelActive && adviceReady, current);

  const persistedBudget = team?.preview ? null : budgetFromSales(view);
  const min = /^\d{1,2}$/.test(minutes) ? Number(minutes) : NaN;
  const options: OptOptions = { mode, budget10: parseBudget10(budget), formation, noDoubts, minMinutes: min, lock, exclude, avoid: [] };
  const issue = !adviceReady ? "A current forecast is unavailable. Your options and saved squad are unchanged."
    : optimizerIssue(view.input, options);
  const valid = snapshot?.key === key ? snapshot : null;
  const plans = valid?.plans ?? [];
  const plan = plans[valid?.index ?? 0];
  const weeks = activeWeeks(view.input, options);
  const visibleWeek = plan?.weeks.find(w => w.gw === gameweek) ?? plan?.weeks[0];
  const rawQuery = normalizeName(query);
  const matches = useMemo(() => rawQuery ? data.players.filter(p =>
    normalizeName([p.name, p.fullName, p.team, p.position, p.id].join(" ")).includes(rawQuery)).slice(0, 10) : [], [data.players, rawQuery]);
  const normalized = useMemo(() => new Map<number, PlanningPlayer>(view.input.players.map(p => [p.id, p])), [view]);
  const hold = plan && team && !team.preview
    ? weeks.reduce<number | null>((sum, _, index) => {
      if (sum === null) return null;
      const l = chooseLineup(view.roster, index, formation);
      return l ? sum + cents(l.score) : null;
    }, 0) : null;
  function reset() {
    job.cancel("");
    setSnapshot(null);
    setGameweek(0);
    setShowOriginal(false);
  }
  function toggle(set: (ids: number[]) => void, existing: number[], id: number) {
    reset();
    set(existing.includes(id) ? existing.filter(n => n !== id) : [...existing, id]);
  }
  function generate(alternative: boolean) {
    if (issue || job.busy || (alternative && (plans.length === 0 || plans.length >= 3))) return;
    const optionsForJob: OptOptions = { ...options, avoid: alternative ? plans.map(v => v.ids) : [] };
    setShowOriginal(false);
    // Preserve the last valid plan through an inconclusive alternative or a worker failure.
    job.run((jobs, fresh) => jobs.submit({kind:"strategy", input:view.input, options:optionsForJob, revision:key}, fresh).result,
      value => setSnapshot({
        key,
        plans: value ? (alternative ? [...plans, value] : [value]) : (alternative ? plans : []),
        index: value ? (alternative ? plans.length : 0) : (valid?.index ?? 0),
        noSolution: value === null && !alternative,
        noAlternative: value === null && alternative,
      }));
  }
  function chosen(kind: "Locked" | "Excluded", ids: number[], setter: (v: number[]) => void) {
    return <div className={styles.chips}><strong>{kind}</strong>
      {ids.length ? ids.map(id => {
        const p = view.players.get(id);
        const name = p ? p.name + " (" + p.team + ")" : "Player #" + id;
        return <button key={id} onClick={() => toggle(setter, ids, id)} aria-label={"Remove " + kind.toLowerCase() + " " + name}>{name} ×</button>;
      }) : <span className={styles.muted}>None</span>}
    </div>;
  }

  return <section className={"panel " + styles.section} aria-label="Squad optimiser">
    <h2>Squad optimiser</h2>
    <p className={styles.muted}>Local simulations only. Spend is for all 15 players at current market prices. Your saved squad, finances and chip availability are not changed.</p>
    <div aria-label="Optimiser mode" role="group" className={styles.actions}>
      {modes.map(m => <button key={m.id} aria-pressed={m.id === mode} onClick={() => {
        if (mode !== m.id) { reset(); setMode(m.id); }
      }}>{m.name}</button>)}
    </div>
    <p className={styles.muted}>{modes.find(m => m.id === mode)?.detail}
      {weeks.length ? " " + weeks.map(g => "GW" + g).join(", ") + "." : " No forecast weeks."}</p>
    <div className={styles.controls}>
      <label>Budget (£m)
        <input type="text" inputMode="decimal" value={budget} onChange={e => { reset(); setUseMarketBudget(false); setBudget(e.target.value); }}/>
      </label>
      <label>Minimum average xMins
        <input type="number" inputMode="numeric" min={0} max={90} value={minutes} onChange={e => { reset(); setMinutes(e.target.value); }}/>
      </label>
      <label>Formation
        <select aria-label="Formation" value={formation} onChange={e => { reset(); setFormation(e.target.value); }}>
          <option value="auto">Automatic</option>{formations.map(f => <option key={formationName(f)}>{formationName(f)}</option>)}
        </select>
      </label>
    </div>
    <div className={styles.actions}>
      <label className={styles.checkbox}><input type="checkbox" checked={noDoubts} onChange={e => { reset(); setNoDoubts(e.target.checked); }}/> Exclude doubtful</label>
      <button disabled={persistedBudget === null} onClick={() => {
        if (persistedBudget !== null) { reset(); setBudget((persistedBudget / 10).toFixed(1)); setUseMarketBudget(true); }
      }}>Use my budget</button>
    </div>
    <p className={styles.muted}>{useMarketBudget ? "Confirmed bank plus 15 confirmed sale values, used for a full rebuild at current market prices, not transfer legality."
      : persistedBudget === null ? "Use my budget requires a saved squad, confirmed bank and all sale values in this gameweek."
      : "The cap is hypothetical; Use my budget fills confirmed bank plus all sale values for a full rebuild."}</p>
    <fieldset className={styles.constraints}>
      <legend>Locks and exclusions</legend>
      <p className={styles.muted}>A lock reserves a roster place, not an automatic start. Search by player, club, position or ID.</p>
      <label>Search players for locks and exclusions
        <input type="search" value={query} onChange={e => setQuery(e.target.value)}/>
      </label>
      {rawQuery && !matches.length && <p className={styles.muted}>No players match.</p>}
      {!!matches.length && <ul className={styles.pairs}>{matches.map(p =>
        <li key={p.id} className={styles.constraintResult}>
          <span><strong>{p.name}</strong> · {p.team} · {p.position} · {money(p.price)}</span>
          <div className={styles.actions}>
            <button aria-pressed={lock.includes(p.id)} aria-label={"Lock " + p.name + " (" + p.team + ")"} onClick={() => toggle(setLock, lock, p.id)}>Lock</button>
            <button aria-pressed={exclude.includes(p.id)} aria-label={"Exclude " + p.name + " (" + p.team + ")"} onClick={() => toggle(setExclude, exclude, p.id)}>Exclude</button>
          </div>
        </li>)}</ul>}
      {chosen("Locked", lock, setLock)}{chosen("Excluded", exclude, setExclude)}
    </fieldset>
    {issue && <p className={styles.notice} role="status">{issue}</p>}
    <div className={styles.actions}>
      {!plans.length && <button className="primary" disabled={!!issue || job.busy} onClick={() => generate(false)}>Generate plan</button>}
      {!!plans.length && plans.length < 3 && <button className="primary" disabled={!!issue || job.busy || !!valid?.noAlternative}
        onClick={() => generate(true)}>Generate alternative</button>}
      {job.busy && <button onClick={() => job.cancel()}>Cancel calculation</button>}
      {plan && <button onClick={() => { reset(); setShowOriginal(true); }}>Exit simulation</button>}
      <button onClick={reset}>Reset simulation</button>
    </div>
    <p className={styles.status + (job.error ? " " + styles.error : "")} role="status" aria-live="polite">{job.message}</p>
    {valid?.noSolution && <p className={styles.notice} role="status">No feasible roster for these constraints. Your options are retained; try a higher cap or remove a restriction.</p>}
    {valid?.noAlternative && <p className={styles.notice} role="status">No further distinct roster was found. The last validated plan remains available.</p>}
    {showOriginal && <section className={styles.brief} aria-label="Original squad after simulation">
      <h3>Original squad</h3>
      <p className={styles.muted}>{team?.preview ? "The unsaved preview is still separate from your saved squad."
        : team ? "Your saved squad is unchanged." : "No saved squad on this device."}</p>
      {team && <ol className={styles.original}>{team.ids.map((id, i) => <li key={id + ":" + i}>
        <button onClick={() => onProfile(id)} disabled={!view.players.has(id)}>{view.players.get(id)?.name ?? "Unavailable #" + id} · {view.players.get(id)?.team ?? "—"}</button>
      </li>)}</ol>}
    </section>}
    {plan && visibleWeek && <section className={styles.brief} aria-label="Optimiser result">
      <h3>{modes.find(m => m.id === mode)?.name} · {plan.status}</h3>
      <p className={styles.muted}>{plan.optimal ? "All four objective passes proved optimal." : "Validated incumbent; no proof of optimality."}
        {mode === "freeHit" ? " Temporary one-gameweek view only." : ""}</p>
      <dl className={styles.metrics}>
        <div><dt>Projected XI total</dt><dd>{number(plan.score, 2)}</dd></div>
        <div><dt>Squad cost · cap</dt><dd>{money(plan.cost10 / 10)} · {money(options.budget10 / 10)}</dd></div>
        <div><dt>Unspent budget</dt><dd>{money((options.budget10 - plan.cost10) / 10)}</dd></div>
        {hold !== null && <><div><dt>Saved XI, same weeks and formation</dt><dd>{number(hold / 100, 2)}</dd></div>
          <div><dt>Projected difference (not net of transfers)</dt><dd>{cents(plan.score) > hold ? "+" : ""}{number((cents(plan.score) - hold) / 100, 2)}</dd></div></>}
      </dl>
      {hold === null && <p className={styles.muted}>No comparable saved XI available.</p>}
      {!!plans.length && <div className={styles.actions} aria-label="Generated squads">
        {plans.map((v, idx) => <button key={v.ids.join(",")} aria-pressed={idx === valid?.index}
          onClick={() => setSnapshot(old => old && { ...old, index: idx })}>Plan {idx + 1}</button>)}
      </div>}
      <ul className={styles.weekScores} aria-label="Strategy score by gameweek">{plan.weeks.map(w =>
        <li key={w.gw}>GW{w.gw}: <b>{number(w.score, 2)} xPts</b></li>)}</ul>
      <div className={styles.controls}><label>Optimiser gameweek
        <select aria-label="Optimiser gameweek" value={visibleWeek.gw} onChange={e => setGameweek(Number(e.target.value))}>
          {plan.weeks.map(w => <option key={w.gw} value={w.gw}>GW{w.gw}</option>)}
        </select>
      </label></div>
      <PlannerLineup lineup={visibleWeek} data={data} normalized={normalized} byId={view.players} week={visibleWeek.gw}
        index={view.input.gw.indexOf(visibleWeek.gw)} onProfile={onProfile}/>
    </section>}
  </section>;
}
