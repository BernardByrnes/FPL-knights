"use client";
import { useState } from "react";
import { LineChart,Line,XAxis,YAxis,CartesianGrid,Tooltip,Legend,ResponsiveContainer } from "recharts";
import { chartColors } from "./chart-theme";
import type { Fixture,Player,ProjectionView } from "@/lib/types";
import { formatEAT } from "@/lib/time";
import { money,number } from "@/lib/metrics";
import { projectionTotal } from "@/lib/projections";
import TransferFinder from "./transfer-finder";
import { PlayerFlags, fixtureLabel, Kit } from "./player-context";
export function ProjectionComparison({players,data}:{players:Player[];data:ProjectionView}){
 const colors=chartColors;
 const rows=data.gameweeks.map(gw=>({gw:`GW${gw}`,...Object.fromEntries(players.map(p=>[`p${p.id}`,data.rows.find(r=>r.id===p.id)?.weeks[gw]?.points??null]))}));
 return <section className="panel value-chart"><div className="panel-head"><div><span className="kicker">FORECAST · GW{data.gameweeks[0]}–{data.gameweeks.at(-1)}</span><h2>Projected points by gameweek</h2><p>Forecasts are estimates, separate from observed points. Gaps mean unavailable data.</p></div></div><div className="chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={rows}><CartesianGrid stroke="#40574b" vertical={false}/><XAxis dataKey="gw"/><YAxis width={30}/><Tooltip contentStyle={{background:"#182922",border:"1px solid #61786a"}}/><Legend/>{players.map((p,i)=><Line key={p.id} name={`${p.name} (${p.team})`} dataKey={`p${p.id}`} stroke={colors[i]} strokeDasharray={[undefined,"6 3","2 3","8 3 2 3"][i]} strokeWidth={2} isAnimationActive={false} connectNulls={false}/>)}</LineChart></ResponsiveContainer></div><p className="muted">Updated {formatEAT(data.updatedAt)}</p></section>
}
export default function ProjectionsPanel({data,players,selected,onCompare,stale,fixtures,showFinder,onToggleFinder,onComparePair}:{
 data:ProjectionView|null;players:Player[];selected:number[];onCompare:(p:Player)=>void;stale:boolean;
 fixtures:Fixture[];showFinder:boolean;onToggleFinder:()=>void;onComparePair:(outgoing:Player,incoming:Player)=>void;
}){
 const [query,setQuery]=useState("");const [club,setClub]=useState("");const [position,setPosition]=useState("");const [maxPrice,setMaxPrice]=useState("");const [sort,setSort]=useState("total");const [limit,setLimit]=useState(30);
 if(!data)return <section className="panel empty"><h2>Projections are temporarily unavailable</h2><p>The upcoming forecast could not be verified. Historical statistics still work; forecasts will be retried automatically.</p></section>;
 const lookup=new Map(players.map(p=>[p.id,p]));const matched=data.rows.filter(r=>lookup.has(r.id));
 const candidates=matched.map(row=>{const p=lookup.get(row.id)!;const total=projectionTotal(row,data.gameweeks,"points");const minutes=projectionTotal(row,data.gameweeks,"minutes");return {row,p,total,minutes,value:total!=null&&p.price?total/p.price:null}}).filter(({p})=>`${p.name} ${p.fullName}`.toLowerCase().includes(query.toLowerCase())&&(!club||p.team===club)&&(!position||p.position===position)&&(!maxPrice||p.price!=null&&p.price<=Number(maxPrice))).sort((a,b)=>{const av=sort.startsWith("gw")?a.row.weeks[Number(sort.slice(2))]?.points:sort==="value"?a.value:sort==="minutes"?a.minutes:a.total;const bv=sort.startsWith("gw")?b.row.weeks[Number(sort.slice(2))]?.points:sort==="value"?b.value:sort==="minutes"?b.minutes:b.total;return av==null?(bv==null?a.p.id-b.p.id:1):bv==null?-1:bv-av||a.p.id-b.p.id});
 const horizon=data.gameweeks.length;
 const showingTransfers=sort==="bought"||sort==="sold";
 const sortValue=(entry:typeof candidates[number])=>sort==="bought"?entry.p.transfersIn:entry.p.transfersOut;
 if(showingTransfers)candidates.sort((a,b)=>(sortValue(b)??-1)-(sortValue(a)??-1)||a.p.id-b.p.id);
 return <><section className="panel forecast-intro"><h2>GW{data.gameweeks[0]}–GW{data.gameweeks.at(-1)} · {horizon}-week forecast</h2><div className="forecast-meta"><span>{matched.length} matched players</span><span>Updated {formatEAT(data.updatedAt)}</span></div>{stale&&<p className="warning">This forecast is over 48 hours old. Check the update date before making decisions.</p>}{horizon<5&&<p className="warning">Only {horizon} gameweeks remain in the season. Totals cover this exact window.</p>}{matched.length<data.rows.length&&<p className="warning">{data.rows.length-matched.length} unknown player IDs excluded.</p>}</section>
 <div className="forecast-tools">
  <button className={showFinder?"outline-button":"primary"} onClick={onToggleFinder} aria-expanded={showFinder}>
   {showFinder?"Close Transfer Finder":"Find a replacement"}
  </button>
 </div>
 {showFinder&&<TransferFinder data={data} players={players} fixtures={fixtures} onCompare={onComparePair}/>}
 <section className="panel projections-panel"><div className="filters"><label className="search"><input aria-label="Search projections" placeholder="Search projected players..." value={query} onChange={e=>setQuery(e.target.value)}/></label><select aria-label="Projection club" value={club} onChange={e=>setClub(e.target.value)}><option value="">All clubs</option>{[...new Set(players.map(p=>p.team))].sort().map(t=><option key={t}>{t}</option>)}</select><select aria-label="Projection position" value={position} onChange={e=>setPosition(e.target.value)}><option value="">All positions</option>{["Goalkeeper","Defender","Midfielder","Forward"].map(p=><option key={p}>{p}</option>)}</select><label className="projection-price">Max price (£m)<input aria-label="Projection maximum price" type="number" min="0" step=".1" value={maxPrice} onChange={e=>setMaxPrice(e.target.value)}/></label><select aria-label="Projection sort" value={sort} onChange={e=>setSort(e.target.value)}><option value="total">Projected points total</option><option value="value">Projected points / £m</option><option value="minutes">Expected minutes total</option>{players.some(p=>p.transfersIn!=null)&&<><option value="bought">Most transferred in</option><option value="sold">Most transferred out</option></>}{data.gameweeks.map(g=><option value={`gw${g}`} key={g}>GW{g} projected points</option>)}</select></div><p className="candidate-count">{candidates.length} players · Estimated points and minutes; — means unavailable.</p>
 <div className="projection-list"><div className="projection-table-head"><span>PLAYER</span><span>PRICE</span>{data.gameweeks.map(g=><span key={g}>GW{g}</span>)}<span>TOTAL xPTS</span><span>xPTS / £m</span><span>COMPARE</span></div>{candidates.slice(0,limit).map(({row,p,total,minutes,value})=><article className="projection-row" key={p.id}><div className="projection-player"><Kit player={p}/><div><strong>{p.name}</strong>
 <small>{p.team} · {p.position}{p.ownership!=null&&` · ${p.ownership}% owned`}</small>
 {showingTransfers&&<small>{sortValue({row,p,total,minutes,value})?.toLocaleString("en-GB")??"—"} transfers {sort==="bought"?"in":"out"}</small>}
 <PlayerFlags player={p}/></div></div><span className="projection-current-price">{money(p.price)}</span><div className="projection-weeks">{data.gameweeks.map(g=><div key={g}><small>GW{g}</small><b>{number(row.weeks[g]?.points,2)}</b><span>{number(row.weeks[g]?.minutes,0)} min</span>{fixtures.length>0&&<span className="projection-opponent">{fixtureLabel(fixtures,p.team,g)}</span>}</div>)}</div><div className="projection-total"><small>{horizon}-GW total</small><b>{number(total,2)}</b><span>{number(minutes,0)} expected min</span></div><div className="projection-value"><small>xPts / £m</small><b>{number(value,2)}</b></div><button className="primary" disabled={selected.includes(p.id)||selected.length>=4} onClick={()=>onCompare(p)}>{selected.includes(p.id)?"Selected":"Compare +"}</button></article>)}</div>{!candidates.length&&<p className="empty">No players match these filters.</p>}{candidates.length>limit&&<button className="panel-link" onClick={()=>setLimit(limit+30)}>Show 30 more players</button>}</section></>;
}
