"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import type {DatasetView,Player,ProjectionView} from "../lib/types";
import {watchBaseline,watchDiff,type LocalStore,type WatchRow} from "../lib/local-store";
import {PlayerFlags,normalizeName} from "./player-context";
import WatchButton from "./watch-button";
import s from "./watchlist.module.css";
type Props={data:DatasetView;projection:ProjectionView|null;rows:WatchRow[];store:LocalStore|null;onPlayer:(id:number)=>void;
  onToggle:(p:Player)=>Promise<void>|void;onChange:()=>Promise<void>|void;onExplore:()=>void};
const number=(v:number|null,unit="")=>v===null?"–":v+unit;
const signed=(v:number|null,unit="",money=false)=>v===null?"–":(v>0?"+":v<0?"−":"")+(money?"£":"")+(money?(Math.abs(v)/10).toFixed(1):Math.abs(v))+unit;
const statuses:Record<string,string>={a:"Available",d:"Doubtful",i:"Injured",s:"Suspended",u:"Unavailable",n:"Unavailable"};
const status=(v:string|null)=>v?(statuses[v]??v):"–";
export default function Watchlist({data,projection,rows,store,onPlayer,onToggle,onChange,onExplore}:Props){
  const [query,setQuery]=useState(""),[message,setMessage]=useState(""),[reviewing,setReviewing]=useState(false);
  const reviewInFlight=useRef(false);
  const byId=useMemo(()=>new Map(data.players.map(p=>[p.id,p])),[data.players]);
  const root=useRef<HTMLElement>(null),heading=useRef<HTMLHeadingElement>(null);
  const pendingFocus=useRef<{removed:number,target:number|null}|null>(null);
  const filtered=rows.filter(r=>{const p=byId.get(r.playerId);return normalizeName(p?[p.name,p.fullName,p.team,p.position].join(" "):"Unavailable "+r.playerId).includes(normalizeName(query));});
  useEffect(()=>{const f=pendingFocus.current;if(f&&!rows.some(r=>r.playerId===f.removed)){
    const btn=f.target?root.current?.querySelector<HTMLButtonElement>('[data-watch-focus="'+f.target+'"]'):null;
    (btn??heading.current)?.focus();pendingFocus.current=null;}},[rows]);
  async function remove(id:number){
    const ix=filtered.findIndex(x=>x.playerId===id);
    pendingFocus.current={removed:id,target:filtered[ix+1]?.playerId??filtered[ix-1]?.playerId??null};
    try{const player=byId.get(id);if(player)await onToggle(player);else{if(!store)throw Error();await store.removeWatch(id);}
      await onChange();setMessage("Player removed from this watchlist.");
    }catch{pendingFocus.current=null;setMessage("Removal failed. The player is still saved; retry Unwatch.");throw new Error("Removal failed");}
  }
  async function review(target:WatchRow[]){
    if(!store||reviewInFlight.current)return;
    const items=target.flatMap(row=>{const p=byId.get(row.playerId);return p?[{playerId:p.id,revision:row.revision,baseline:watchBaseline(p,data,projection)}]:[];});
    if(!items.length)return;reviewInFlight.current=true;setReviewing(true);setMessage("");
    try{const result=await store.reviewWatch(items,items[0].baseline.sourceRevision);await onChange();
      setMessage("Reviewed "+result.updated+" player"+(result.updated===1?"":"s")+"."+(result.conflicts.length?" Some rows changed. Review the refreshed rows and retry.":""));
    }catch{setMessage("Review failed. Previous baselines are unchanged; retry Mark reviewed.");}finally{reviewInFlight.current=false;setReviewing(false);}
  }
  return <section className={s.panel} ref={root} aria-label="Watchlist"><header className={s.header}><div><small>PLAYERS / ON THIS DEVICE</small>
    <h2 tabIndex={-1} ref={heading}>Watchlist <span>{rows.length}</span></h2></div></header>
    <p className={s.hint}>Changes are compared with your last review. Reloading never marks a player reviewed. Saved only in this browser; clearing site data removes your list.</p>
    {!store&&<p className={s.warning} role="status">Saving unavailable. Your saved list hasn’t been changed.</p>}
    {rows.length===0?<div className={s.empty}><p>No watched players yet. Star a player to follow their price, news and projections.</p><button className={s.action} onClick={onExplore}>Open Explorer</button></div>:<>
      <div className={s.controls}><label>Filter watchlist<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name or club"/></label>
        <button className={s.action} disabled={!store||!filtered.some(r=>byId.has(r.playerId))} aria-disabled={reviewing||!store||!filtered.some(r=>byId.has(r.playerId))} onClick={()=>review(filtered)}>Mark reviewed ({filtered.filter(r=>byId.has(r.playerId)).length} shown)</button></div>
      {filtered.length===0&&<p className={s.hint}>No matches. Clear the filter to see your saved players.</p>}
      <ul className={s.rows}>{filtered.map(row=>{const p=byId.get(row.playerId);
        if(!p)return <li key={row.playerId} className={s.card}><strong>Unavailable player #{row.playerId}</strong><p>Not in this season’s current data. No replacement was selected.</p>
          <button className={s.action} data-watch-focus={row.playerId} disabled={!store} onClick={()=>{void remove(row.playerId).catch(()=>{});}}>Unwatch unavailable player {row.playerId}</button></li>;
        const cur=watchBaseline(p,data,projection),d=watchDiff(row.baseline,cur), fields=[
          ["Current price",cur.price10===null?"–":"£"+(cur.price10/10).toFixed(1)+"m",signed(d.price10,"m",true)],
          ["Ownership",number(cur.ownership,"%"),signed(d.ownershipPp," pp")],
          ["Last 3 points",number(cur.lastThreePoints),signed(d.lastThreePoints)],
          ["Projected points",number(cur.xPts),d.newWindow?"New window":signed(d.xPts)],
          ["Projected minutes",number(cur.xMins),d.newWindow?"New window":signed(d.xMins)],
          ["Availability",status(cur.status),d.status?status(d.status[0])+" → "+status(d.status[1]):"Unchanged"],
        ];
        return <li key={p.id} className={s.card} data-watch-id={p.id}><div className={s.playerHead}>
          <button type="button" className={s.name} data-watch-focus={p.id} onClick={()=>onPlayer(p.id)}><strong>{p.name}</strong><small>{p.team} · {p.position}</small></button>
          <PlayerFlags player={p}/><WatchButton player={p} watched disabled={!store} onToggle={()=>remove(p.id)}/></div>
          <dl className={s.stats}>{fields.map(([label,value,change])=><div key={label}><dt>{label}</dt><dd>{value} <small>{change}</small></dd></div>)}</dl>
          <p className={s.detail}><b>News:</b> {d.news?(d.news[0]||"No news")+" → "+(d.news[1]||"No news"):(cur.news||"No news")}{cur.chanceNext!==null&&" · Chance next GW "+cur.chanceNext+"%"}</p>
          <p className={s.detail}><b>Next fixtures:</b> {d.fixtures?(d.fixtures[0].join("; ")||"–")+" → "+(d.fixtures[1].join("; ")||"–"):(cur.nextFixtures.join("; ")||"–")}</p>
          <button type="button" className={s.action} disabled={!store} aria-disabled={!store||reviewing} onClick={()=>review([row])} aria-label={"Mark "+p.name+" reviewed"}>Mark reviewed</button>
        </li>;})}</ul></>}
    <p role="status" aria-live="polite" className={s.feedback}>{message}</p>
  </section>;
}
