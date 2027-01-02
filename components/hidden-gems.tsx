"use client";
import { useMemo, useState } from "react";
import { gemCategories, gemRules, needsFreshGems, rankGems, type GemCategory } from "@/lib/gems";
import { money, number } from "@/lib/metrics";
import { projectionTotal } from "@/lib/projections";
import { formatEAT } from "@/lib/time";
import type { DatasetView, ProjectionView } from "@/lib/types";
import { Kit, PlayerFlags } from "./player-context";
import { PickActions, PickEvidence, type FixtureText, type PlayerActions } from "./pick-evidence";
import styles from "./pick-evidence.module.css";

export default function HiddenGems({data,projection,ready,swings,fixtureText,category:control,onCategory,...actions}:PlayerActions & {
  data:DatasetView;projection:ProjectionView|null;ready:boolean;swings?:Readonly<Record<string,number|null>>;fixtureText?:FixtureText;
  category?:GemCategory;onCategory?:(s:GemCategory)=>void;
}){
  const [local,setLocal]=useState<GemCategory>("differentials"), category=control??local;
  const choose=(s:GemCategory)=>{setLocal(s);onCategory?.(s);};
  const rows=useMemo(()=>rankGems(category,data.players,{completedGameweeks:data.completedGameweeks,projection,ready,swings}),[category,data,projection,ready,swings]);
  const weeks=ready&&projection?projection.gameweeks:[];
  return <section className={"panel "+styles.gems} aria-labelledby="gems-title">
    <span className="kicker">Player discovery</span><h2 id="gems-title">Hidden Gems</h2>
    <p className="muted">Threshold-based shortlists, not predictions of outperformance. Checked data updated {formatEAT(data.updatedAt)}.</p>
    <div className={styles.gemTabs} role="group" aria-label="Gem category">
      {(Object.keys(gemCategories) as GemCategory[]).map(k=><button key={k} type="button" aria-pressed={category===k} onClick={()=>choose(k)}>{gemCategories[k]}</button>)}
    </div>
    <h3>{gemCategories[category]}</h3><p className={styles.gemRule}>{gemRules[category]}</p>
    {!ready && !needsFreshGems(category)&&<p className="muted">Historical observations only. Current purchase advice is unavailable.</p>}
    <p role="status" aria-live="polite">{rows.length?rows.length+" qualifying "+(rows.length===1?"player":"players")+(rows.length===6?" shown (maximum 6).":"."):
      needsFreshGems(category)&&(!ready||!projection)?"This shortlist needs an open deadline and a fresh, complete forecast.":
      "No players meet this category’s thresholds with the available evidence."}</p>
    <ul className={styles.gemList}>{rows.map(({player,window,evidence,warning},i)=>{
      const forecast=projection?.rows.find(r=>r.id===player.id), xp=projectionTotal(forecast,weeks,"points"), xm=projectionTotal(forecast,weeks,"minutes");
      return <li key={player.id}><header className={styles.gemHeader}><Kit player={player}/><div><strong>{i+1}. {player.name}</strong><small>{player.team} · {player.position}</small></div></header>
        <p>{evidence}</p><small className={styles.gemMeta}>{window} · {money(player.price)} · {number(player.ownership,1)}% owned · {number(xm,1)} xMins across {weeks.length || "–"} forecast rounds</small>
        {warning&&<strong className={styles.captainTag}>Minutes warning, not a buy recommendation</strong>}
        <PlayerFlags player={player}/><PickActions player={player} {...actions}/>
        <PickEvidence player={player} completed={data.completedGameweeks} fixtures={data.fixtures??[]} weeks={weeks} fixtureText={fixtureText} points={xp} minutes={xm}
          context={"Rank "+(i+1)+" in "+gemCategories[category]+". "+evidence+" ("+window+"). "+(warning?"Reduced minutes are a risk signal only.":gemRules[category])}/>
      </li>;
    })}</ul>
  </section>;
}
