"use client";

import { useCallback, useId, useState, useSyncExternalStore } from "react";
import type { AccuracySummary } from "../lib/accuracy-reader.mjs";
import { formatEAT } from "../lib/time";
import styles from "./accuracy.module.css";

const positions=["All","Goalkeeper","Defender","Midfielder","Forward"] as const;
const bins=["0–<20%","20–<40%","40–<60%","60–<80%","80–100%"];
const delay=48*60*60*1000;

const display=(n:number|null,unit:string,precision=1)=>
  n===null?"—":(Math.abs(n)<0.5*10**-precision?0:n).toFixed(precision)+(unit==="%"?"%":unit?" "+unit:"");
const signed=(n:number|null,unit:string)=>n!==null&&n>=.05?"+"+display(n,unit):display(n,unit);
const percent=(n:number|null)=>display(n===null?null:n*100,"%",1);
const asDate=(n:number)=>formatEAT(new Date(n).toISOString());
const code=(row:{model:string;selector:string})=>row.model+" / "+row.selector;
function formatWindows(gws:readonly number[]){
  const groups:number[][]=[];
  for(const gw of gws){
    const group=groups.at(-1);
    if(group&&group.at(-1)===gw-1)group.push(gw);
    else groups.push([gw]);
  }
  return groups.map(group=>group.length===1?`GW${group[0]}`:`GW${group[0]}–GW${group.at(-1)}`).join(", ");
}
const subscribe=(notify:()=>void)=>{
  const timer=setInterval(notify,60_000);
  return ()=>clearInterval(timer);
};

export default function AccuracyPanel({summary,now}:{summary:AccuracySummary|null;now?:number}) {
  const title=useId();
  const [lead,setLead]=useState(1);
  const [position,setPosition]=useState<(typeof positions)[number]>("All");
  const [model,setModel]=useState("");
  const stale=useSyncExternalStore(subscribe,
    useCallback(()=>Boolean(summary&&(now??Date.now())-summary.asOf>delay),[summary,now]),
    useCallback(()=>Boolean(summary&&now!==undefined&&now-summary.asOf>delay),[summary,now]));
  const cohort=summary?.cohorts.find(row=>code(row)===model)??summary?.cohorts[0];
  const metrics=cohort?.metrics.filter(row=>row.lead===lead&&row.role===position)??[];
  const chance=cohort?.cleanSheets.find(row=>row.lead===lead);
  const anyScored=summary?.cohorts.some(row=>row.metrics.some(cell=>cell.scored>0)||row.cleanSheets.some(cell=>cell.scored>0));
  const rounds=summary?.rounds??[];
  const captures=rounds.filter(r=>r.status!=="missed").slice().reverse();
  const missed=rounds.filter(r=>r.status==="missed");
  const states=[
    {label:"Scored gameweeks",total:rounds.filter(round=>round.status==="checked"&&[round.home,round.captain,round.defenders].some(v=>v.status==="scored")).length},
    {label:"Pending captures",total:rounds.filter(round=>round.status==="pending").length},
    {label:"Missed captures",total:missed.length},
  ];
  return <section className={`panel ${styles.panel}`} aria-labelledby={title}>
    <header className={styles.header}>
      <p className="kicker">Site-wide forecast evaluation</p>
      <h2 id={title}>Accuracy</h2>
      <p>Only forecasts saved before the verified deadline are scored. Personal simulations are tracked separately in My Team.</p>
    </header>
    {!anyScored&&<p className={styles.empty}>Waiting for the first scored forecast</p>}
    {summary&&<>
      <div className={styles.metadata}>
        <p>Season <strong>{summary.season}</strong> · Checked as of <time dateTime={new Date(summary.asOf).toISOString()}>{asDate(summary.asOf)}</time></p>
        {stale&&<p className={styles.warning}>Stale checked data: this summary is more than 48 hours old.</p>}
      </div>
      <dl className={styles.stateGrid}>{states.map(({label,total})=><div key={label}><dt>{label}</dt><dd>{total}</dd></div>)}</dl>
      {summary.cohorts.length>0&&<div className={styles.section}>
        <h3>Error and coverage</h3>
        <p>Coverage is scored out of eligible observations. Bias is forecast minus actual; positive means an overestimate. Clean-sheet probabilities are per team and fixture, independent of position.</p>
        <div className={styles.controls}>
          {summary.cohorts.length>1&&<label>Forecast model
            <select value={cohort?code(cohort):""} onChange={e=>setModel(e.target.value)}>
              {summary.cohorts.map(row=><option key={code(row)}>{code(row)}</option>)}
            </select>
          </label>}
          <label>Forecast lead
            <select value={lead} onChange={e=>setLead(Number(e.target.value))}>
              {[1,2,3,4,5].map(n=><option key={n} value={n}>{n} {n===1?"gameweek":"gameweeks"}</option>)}
            </select>
          </label>
          <label>Position
            <select value={position} onChange={e=>setPosition(e.target.value as typeof position)}>
              {positions.map(value=><option key={value} value={value}>{value==="All"?"All positions":value}</option>)}
            </select>
          </label>
        </div>
        {cohort&&<p className={styles.small}>Model and selector: <span>{code(cohort)}</span></p>}
        {metrics.length>0&&<p className={styles.scrollHint}>Scroll the table to see all columns.</p>}
        {metrics.length>0?<div className={styles.scroll} tabIndex={0} aria-label="Forecast point and minute error table" role="region">
          <table className={styles.table}>
            <caption>Point and minute error · Lead {lead} · {position==="All"?"All positions":position}</caption>
            <thead><tr>{["Metric","Scored / eligible","Mean absolute error","Bias","Missing forecast","Pending","Missing actual"].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
            <tbody>{metrics.map(m=>{
              const unit=m.metric==="points"?"pts":"min";
              return <tr key={m.metric}><th scope="row">{m.metric==="points"?"Points":"Minutes"}</th>
                <td>{m.scored} / {m.eligible}</td><td>{display(m.mae,unit)}</td><td>{signed(m.bias,unit)}</td>
                <td>{m.missingForecast}</td><td>{m.pending}</td><td>{m.missingActual}</td></tr>;
            })}</tbody>
          </table>
        </div>:<p className={styles.empty}>No point or minute observations for this selection.</p>}
        <h3>Clean-sheet calibration</h3>
        {chance?<div className={styles.section}>
          <p>Brier score <strong>{display(chance.brier,"",3)}</strong> · Scored <strong>{chance.scored} / {chance.eligible}</strong> · Missing forecast {chance.missingForecast} · Pending {chance.pending} · Missing actual {chance.missingActual}</p>
          <div className={styles.scroll} tabIndex={0} aria-label="Clean-sheet calibration table" role="region">
            <table className={`${styles.table} ${styles.calibration}`}>
              <caption>Forecast probability vs observed rate · Lead {lead}</caption>
              <thead><tr>{["Forecast band","Scored","Mean forecast","Observed rate"].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
              <tbody>{chance.bins.map((bin,i)=><tr key={bins[i]}><th scope="row">{bins[i]}</th><td>{bin.scored}</td><td>{percent(bin.meanForecast)}</td><td>{percent(bin.observedRate)}</td></tr>)}</tbody>
            </table>
          </div>
        </div>:<p className={styles.empty}>No clean-sheet observations for this lead.</p>}
      </div>}
      {rounds.length>0&&<section className={styles.section}>
        <h3>Pre-deadline picks vs checked scores</h3>
        <p>The home XI includes its captain twice. The recommended captain is doubled; defenders use the mean of the five frozen picks. No hindsight substitutions or official manager scoring.</p>
        {captures.length>0&&<ol className={styles.entries}>{captures.map(r=><li className={styles.entry} key={r.gw}>
          <h4>GW{r.gw}</h4>
          <p>{r.status==="pending"?"Pending checked results":"Checked results"} · Cutoff <time dateTime={new Date(r.cutoff).toISOString()}>{asDate(r.cutoff)}</time></p>
          <p className={styles.small}>{code(r)}</p>
          <dl className={styles.pickGrid}>{([
            ["Home XI",r.home],["Recommended captain",r.captain],["Top five defenders",r.defenders],
          ] as const).map(([label,pick])=><div key={label}>
            <dt>{label}</dt>
            <dd>{display(pick.forecast,"pts")} forecast / {display(pick.actual,"pts")} actual</dd>
            <dd className={styles.small}>{pick.status==="scored"?"1 / 1 scored":pick.status==="pending"?"0 / 1 · Pending":pick.status==="missing-actual"?"0 / 1 · Actual unavailable":"0 / 1 · Forecast unavailable"}</dd>
          </div>)}</dl>
        </li>)}</ol>}
        {missed.length>0&&<div className={styles.entry}>
          <h4>Missed gameweeks</h4>
          <p>No pre-deadline capture</p>
          <p>{formatWindows(missed.map(r=>r.gw))}</p>
        </div>}
      </section>}
    </>}
  </section>;
}
