"use client";

import { useId, useState } from "react";
import { scoreTracked } from "../lib/accuracy";
import { formatEAT } from "../lib/time";
import styles from "./accuracy.module.css";

type TrackedWeek={gw:number;xi:number[];captain:number;score:number};
export type TrackedIdea = {
  season:string;ideaId:string;schemaVersion:1;revision:number;savedAt:number;
  targetGW:number;horizon:number;decisionAt:number;deadline:number;forecastRevision:string;
  original:TrackedWeek[];proposed:TrackedWeek[];out:number[];in:number[];hit:number;
};
type CheckedData={
  season:string;completedGameweeks:readonly number[];
  players:readonly {id:number;name?:string;weeks:readonly {gw:number;points:number|null}[]}[];
};
type Props={
  ideas:readonly TrackedIdea[];data:CheckedData;ready?:boolean;error?:string|null;
  onDelete:(row:TrackedIdea)=>Promise<void|boolean>;
};
const identity=(row:TrackedIdea)=>row.targetGW+":"+row.ideaId;
const stamp=(value:number)=>{
  const date=new Date(value);
  return Number.isFinite(date.getTime())?formatEAT(date.toISOString()):"Unavailable";
};
const signed=(points:number)=>(points>0?"+":"")+points+" pts";

export default function TrackedDecisions({ideas,data,ready=true,error,onDelete}:Props) {
  const title=useId();
  const [confirm,setConfirm]=useState<string|null>(null);
  const [deleting,setDeleting]=useState(false);
  const [notice,setNotice]=useState("");
  const current=ideas.filter(idea=>idea.season===data.season).slice().sort((a,b)=>b.decisionAt-a.decisionAt||b.targetGW-a.targetGW||a.ideaId.localeCompare(b.ideaId));
  const names=new Map(data.players.map(p=>[p.id,p.name]));
  const label=(id:number)=>names.get(id)??`Unavailable player (#${id})`;
  async function remove(row:TrackedIdea) {
    setDeleting(true);setNotice("");
    try {await onDelete(row);setConfirm(null);setNotice("Tracked idea removed.")}
    catch {setNotice("Could not remove this idea. It is still saved here. Try again.")}
    finally {setDeleting(false)}
  }
  return <section className={`panel ${styles.panel}`} aria-labelledby={title}>
    <header className={styles.header}>
      <p className="kicker">Personal simulation</p>
      <h2 id={title}>Tracked decisions</h2>
      <p>These are ideas, not transfers made. They are saved only in this browser and can be seen on this device. Clearing site data can remove them. They are not included in site-wide Accuracy.</p>
    </header>
    {error&&<p role="alert" className={styles.warning}>{error}</p>}
    {notice&&<p role="status" className={styles.metadata}>{notice}</p>}
    {!ready&&!error&&<p role="status" className={styles.empty}>Loading tracked ideas…</p>}
    {ready&&!error&&current.length===0&&<p className={styles.empty}>No tracked ideas this season. Track a recommendation before its deadline to see how it compares with holding.</p>}
    <ol className={styles.entries}>{current.map(row=>{
      const key=identity(row), result=scoreTracked(row,data);
      const window=row.horizon===1?`GW${row.targetGW}`:`GW${row.targetGW}–GW${row.targetGW+row.horizon-1}`;
      return <li className={styles.entry} key={key}>
        <h3>{window} · Tracked transfer idea</h3>
        <p>Saved {stamp(row.decisionAt)} · Decision cutoff {stamp(row.deadline)}</p>
        <p className={styles.small}>Frozen forecast revision: {row.forecastRevision.slice(0,12)}</p>
        <p><strong>Out:</strong> {row.out.map(label).join(", ")} · <strong>In:</strong> {row.in.map(label).join(", ")}</p>
        <dl className={styles.pickGrid}>
          {([
            ["Actual hold",result.status==="scored"?result.hold+" pts":"—"],
            ["Actual proposed",result.status==="scored"?result.proposed+" pts":"—"],
            ["Gross versus hold",result.status==="scored"?signed(result.gross):"—"],
            ["Hit",row.hit+" pts"],
            ["Actual net versus hold",result.status==="scored"?signed(result.net):"—"],
          ] as const).map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
        </dl>
        <p className={result.status==="scored"&&result.outcome==="win"?styles.positive:styles.small}>
          {result.status==="pending"?"Pending checked results for all target gameweeks.":result.status==="unavailable"?"Unavailable: one or more necessary actual scores could not be checked.":`Result: ${result.outcome}. The hit is deducted once.`}
        </p>
        <details className={styles.details}>
          <summary>See the saved lineups for {window}</summary>
          <div className={styles.lineups}>{([
            ["Hold",row.original],["Proposed",row.proposed]
          ] as const).map(([name,lineups])=><section key={name}>
            <h4>{name}</h4>
            {lineups.map(w=><div className={styles.lineup} key={w.gw}>
              <p><strong>GW{w.gw}</strong> · {w.score.toFixed(1)} projected pts</p>
              <p>Captain: {label(w.captain)}</p>
              <p>Starting XI: {w.xi.map(label).join(", ")}</p>
            </div>)}
          </section>)}</div>
        </details>
        {confirm===key?<div className={styles.actions}>
          <span>Remove only this tracked idea?</span>
          <button type="button" className="outline-button" disabled={deleting||!ready} onClick={()=>void remove(row)}>Confirm removal</button>
          <button type="button" className="outline-button" disabled={deleting} onClick={()=>setConfirm(null)}>Cancel</button>
        </div>:<button type="button" className={`outline-button ${styles.remove}`} disabled={deleting||!ready||Boolean(error)} onClick={()=>{setConfirm(key);setNotice("")}}>Remove tracked idea for {window}</button>}
      </li>;
    })}</ol>
  </section>;
}
