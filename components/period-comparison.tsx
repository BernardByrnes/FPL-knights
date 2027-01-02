"use client";
import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { bestPlayerIds } from "@/lib/comparison-metrics";
import { comparisonForPeriod, defaultComparisonKeys, leaderSummary, type CompareMode, type ModeSelections } from "@/lib/period-comparison";
import { number } from "@/lib/metrics";
import { formatEAT } from "@/lib/time";
import type { DatasetView, Player, ProjectionView } from "@/lib/types";
import { ProjectionComparison } from "./projections";
import styles from "./period-comparison.module.css";
export { defaultComparisonSelections, seasonDefaults } from "@/lib/period-comparison";
export type { CompareMode, ModeSelections } from "@/lib/period-comparison";
const colors=["#c0fb55","#e8b35b","#65c8b7","#b59cf2"], tip={background:"#191d22",border:"1px solid #353941"};
const range=(g:number[])=>!g.length?"No rounds":g.length===1?"GW"+g[0]:"GW"+g[0]+"–GW"+g.at(-1);
export default function PeriodComparison({players,data,projection,mode,onMode,selections,onSelection}:{
  players:Player[];data:DatasetView;projection:ProjectionView|null;mode:CompareMode;onMode:(m:CompareMode)=>void;
  selections:ModeSelections;onSelection:(m:CompareMode,keys:string[])=>void;
}){
  const model=useMemo(()=>comparisonForPeriod(players,data.completedGameweeks,projection,mode),[players,data.completedGameweeks,projection,mode]);
  const {metrics,history,historicalWeeks,future}=model;
  const available=metrics.map(m=>m.key);
  const selected=(selections[mode]??defaultComparisonKeys(mode,available)).filter(k=>available.includes(k));
  const leaders=leaderSummary(players,metrics,selected,mode);
  const trendWeeks=mode==="season"?historicalWeeks.slice(-6):historicalWeeks;
  const trend=trendWeeks.map(gw=>({gw:"GW"+gw,...Object.fromEntries(players.map(p=>["p"+p.id,p.weeks.find(w=>w.gw===gw)?.points??null]))}));
  const observed=mode==="season"?"Season snapshot · GW"+data.snapshotGameweek:"Checked "+range(historicalWeeks);
  const forecast=future.length?range(future)+" · "+future.length+" forecast "+(future.length===1?"round":"rounds"):"Forecast unavailable";
  const stat=(p:Player,key:string)=>metrics.find(m=>m.key===key)?.get(p)??null;
  if(!players.length)return null;
  return <>
    <section className="panel" aria-label="Comparison controls">
      <div className={styles.controls}><span className="kicker">Comparison period</span>
        <div className={styles.modes} role="group" aria-label="Comparison period">
          {(["season","last3","last5","last8","next"] as const).map((m,i)=><button key={m} type="button" aria-pressed={mode===m}
            disabled={m==="next" && !future.length} onClick={()=>onMode(m)}>
            {["Season","Last 3","Last 5","Last 8",future.length?"Next "+future.length:"Next (unavailable)"][i]}</button>)}
        </div>
      </div>
      <fieldset className="metric-picker"><legend>Choose statistics to compare</legend>
        <p>Only selected statistics appear below. ↑ Higher is better · ↓ Lower is better.</p>
        <div className="metric-actions"><button onClick={()=>onSelection(mode,available)}>Select all</button><button onClick={()=>onSelection(mode,[])}>Clear statistics</button></div>
        <div className="metric-options">{metrics.map(m=><label key={m.key}><input type="checkbox" aria-label={m.label} checked={selected.includes(m.key)}
          onChange={()=>onSelection(mode,selected.includes(m.key)?selected.filter(k=>k!==m.key):[...selected,m.key])}/><span>{m.label} <small>{m.direction==="lower"?"↓":"↑"}</small></span></label>)}</div>
      </fieldset>
    </section>
    <section className="panel comparison"><div className="panel-head"><div>
      <span className="kicker">{mode==="next"?forecast:observed}</span><h2>The numbers, side by side</h2>
      <p>{players.length<2?"Add another player to highlight the best values.":"Highlighted numbers lead the selected players for that statistic. Ties at displayed precision share the lead; unavailable values are excluded."}</p>
      {!selected.length&&<p className="metric-empty" role="status">Choose at least one statistic above to build your comparison.</p>}
    </div></div>
    <p className="muted">{mode==="season" ? observed+". Advanced rates: "+range(historicalWeeks)+" ("+historicalWeeks.length+" checked rounds). "+forecast+"."
      :mode==="next"?forecast+"; estimates, not observed points.":range(historicalWeeks)+" · "+historicalWeeks.length+" checked calendar rounds, including zero-minute weeks."}
      {mode!=="next" && mode!=="season" ? "" : projection?" Updated "+formatEAT(projection.updatedAt)+".":""}</p>
    {leaders.length>0&&<ul className={styles.leaders} aria-label="Leaders by selected metric">{leaders.map(l=><li key={l.key}><small>{l.label}</small><strong>{l.players.map(p=>p.name+" ("+p.team+")").join(" · ")}</strong></li>)}</ul>}
    <div className="comparison-scroll" data-player-count={players.length} tabIndex={0} role="region" aria-label="Player comparison results">
      <table role="table" aria-label="Player statistics"><thead role="rowgroup"><tr role="row"><th className="comparison-metric-heading" scope="col" role="columnheader">METRIC</th>{players.map((p,i)=><th key={p.id} scope="col" role="columnheader"><span style={{color:colors[i]}}>●</span> {p.name}</th>)}</tr></thead>
      <tbody role="rowgroup">{metrics.filter(m=>selected.includes(m.key)).map(m=>{
        const winners=bestPlayerIds(players,m);
        return <tr key={m.key} role="row" data-metric={m.key}><th role="rowheader" scope="row">{m.label} <small className="metric-direction" title={m.direction==="lower"?"Lower is better":"Higher is better"}>{m.direction==="lower"?"↓":"↑"}</small>{m.help&&<span className="help" title={m.help} aria-label={m.help} tabIndex={0}>ⓘ</span>}</th>{players.map(p=>{const best=winners.includes(p.id), v=m.get(p);return <td key={p.id} role="cell" data-player-id={p.id} className={best?"best-metric":""}><span>{m.format?m.format(v):number(v,m.digits)}</span>{best&&<small className="best-label">{winners.length>1?"Tied best":"Best"}</small>}</td>})}</tr>;
      })}</tbody></table>
    </div>
    {mode!=="next"&&<details className={styles.sample}><summary>Samples and missing values</summary>
      <p>{range(historicalWeeks)}. Period rates use verified observations only. DEF reaches DEFCON at 10, MID/FWD at 12. Goalkeepers have no DEFCON hit rate. Conversion requires apportioned verified shots.</p>
      {players.map(p=>{const s=history.get(p.id)!;return <p key={p.id}><strong>{p.name} ({p.team})</strong>: {s.knownRounds}/{s.roundCount} weeks recorded · {number(s.minutes,0)} min · {number(s.appearances,0)} appearances ({number(s.homeAppearances,0)} home, {number(s.awayAppearances,0)} away) · {number(s.starts,0)} starts ({number(s.startPoints,0)} points) · {number(s.sixties,0)} at 60+ min · {number(s.successes,0)} DEFCON hits · {number(s.shots,0)} verified shots. A dash means unavailable: {s.reason}</p>})}
    </details>}
    </section>
    {mode!=="last3"&&mode!=="last5"&&mode!=="last8"&&projection&&selected.includes("projectedPoints")&&<ProjectionComparison players={players} data={projection}/>}
    {mode!=="next"&&<div className="compare-charts">
      {selected.includes("points")&&<section className="panel chart-panel"><div className="panel-head"><div><span className="kicker">Observed form · {range(trendWeeks)}</span><h2>Points by gameweek</h2><p>Observed weekly points, {mode==="season"?"last six checked rounds":"selected calendar window"}. Gaps mean missing observations.</p></div></div>
        <div className="chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={trend}><CartesianGrid stroke="#30353b" vertical={false}/><XAxis dataKey="gw"/><YAxis width={25}/><Tooltip contentStyle={tip}/><Legend/>{players.map((p,i)=><Line key={p.id} dataKey={"p"+p.id} name={p.name+" ("+p.team+")"} stroke={colors[i]} strokeWidth={2} connectNulls={false} isAnimationActive={false}/>)}</LineChart></ResponsiveContainer></div></section>}
      {(selected.includes("xg")||selected.includes("xa"))&&<section className="panel chart-panel"><div className="panel-head"><div><span className="kicker">Attacking output · {observed}</span><h2>Expected involvement</h2><p>xG and xA in the selected observed period.</p></div></div><div className="chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={players.map(p=>({name:p.name,xG:stat(p,"xg"),xA:stat(p,"xa")}))}><CartesianGrid stroke="#30353b" vertical={false}/><XAxis dataKey="name"/><YAxis width={25}/><Tooltip contentStyle={tip}/><Legend/>{selected.includes("xg")&&<Bar dataKey="xG" isAnimationActive={false} fill={colors[0]}/>} {selected.includes("xa")&&<Bar dataKey="xA" isAnimationActive={false} fill={colors[2]}/>}</BarChart></ResponsiveContainer></div></section>}
    </div>}
    {mode!=="next"&&selected.includes("value")&&<section className="panel chart-panel value-chart"><div className="panel-head"><div><span className="kicker">Value · {observed}</span><h2>Points per £million</h2><p>Observed points in this period divided by current price.</p></div></div><div className="chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={players.map(p=>({name:p.name+" ("+p.team+")",value:stat(p,"value")}))}><CartesianGrid stroke="#30353b" vertical={false}/><XAxis dataKey="name"/><YAxis width={25}/><Tooltip contentStyle={tip}/><Legend/><Bar dataKey="value" name="Points / £m" fill={colors[0]} isAnimationActive={false}/></BarChart></ResponsiveContainer></div></section>}
  </>;
}
