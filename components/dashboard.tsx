"use client";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowDownUp, Check, Database, Search, Shield, Swords, X } from "lucide-react";
import type { DatasetView, Player, ProjectionView } from "@/lib/types";
import type { Squad } from "@/lib/squad";
import GameweekDesk from "./gameweek-desk";
import ScoringTrends from "./scoring-trends";
import OverviewRankings from "./overview-rankings";
import WatchButton from "./watch-button";
import Watchlist from "./watchlist";
import MyTeamEditor from "./my-team";
import PlannerStudio, {type TrackPlan} from "./planner-studio";
import AccuracyPanel from "./accuracy";
import TrackedDecisions from "./tracked-decisions";
import type {AccuracySummary} from "@/lib/accuracy-reader.mjs";
import type {IdeaWeek} from "@/lib/local-idea";
import {confirmedFinance} from "@/lib/local-team-data";
import type {PlannerTeam} from "@/lib/planning-view";
import {usePersonal} from "@/lib/use-personal";
import HiddenGems from "./hidden-gems";
import type {GemCategory} from "@/lib/gems";
import FixturePlanner from "./fixture-planner";
import { clubSwing,fixtureLabel } from "@/lib/fixtures";
import { windowGws } from "@/lib/advice";
import Navigation, { Deadline, type Tab } from "./navigation";
import { PlayerFlags, Kit, normalizeName } from "./player-context";
import ProjectionsPanel from "./projections";
import { projectionTotal } from "@/lib/projections";
import PeriodComparison, {seasonDefaults,type CompareMode,type ModeSelections} from "./period-comparison";
import { useAdvice } from "@/lib/use-advice";
import { adviceLabel } from "@/lib/advice";
import { formatEAT } from "@/lib/time";
import { money, number, per90, value } from "@/lib/metrics";

const EMPTY_PLAYERS: Player[] = [];
const subscribeClock = (notify: () => void) => { const timer = setInterval(notify, 60_000); return () => clearInterval(timer); };
const clockHour = () => Math.floor(Date.now() / 3_600_000);
const serverHour = () => 0;
const colors=["#c0fb55","#e8b35b","#65c8b7","#b59cf2"];
const metricOptions=[{key:"points",label:"Total points"},{key:"form",label:"Recent form"},{key:"xg",label:"Expected goals"},{key:"xa",label:"Expected assists"},{key:"involvements",label:"Goal involvements"},{key:"defensive",label:"Defensive contributions"},{key:"value",label:"Points per £m"},{key:"price",label:"Price"},{key:"minutes",label:"Minutes"},{key:"starts",label:"Starts"},{key:"goals",label:"Goals"},{key:"assists",label:"Assists"},{key:"xgi",label:"Expected involvements"},{key:"cleanSheets",label:"Clean sheets"},{key:"ppg",label:"Points per game"},{key:"per90",label:"Points per 90"}] as const;
type Metric=typeof metricOptions[number]["key"];
function metric(p:Player,key:Metric):number|null { if(key==="value")return value(p); if(key==="per90")return per90(p); if(key==="involvements")return p.goals==null||p.assists==null?null:p.goals+p.assists; return p[key]; }
const shortPos=(p:string)=>({Goalkeeper:"GKP",Defender:"DEF",Midfielder:"MID",Forward:"FWD"}[p]||p);
function PlayerName({p,onClick}:{p:Player;onClick?:()=>void}){return <button className="player-name" onClick={onClick}><Kit player={p}/><span><strong>{p.name}</strong><small>{p.team} · {shortPos(p.position)}</small><PlayerFlags player={p}/></span></button>}
export default function Dashboard({data,projections,squad,accuracy}:{data:DatasetView|null;projections:ProjectionView|null;squad:Squad|null;accuracy:AccuracySummary|null}){
 const personal=usePersonal(data,projections);
 const advice=useAdvice(data,projections); const ready=advice.state==="ready";
 const liveData=useRef({data,projections,store:personal.store,revision:personal.team?.revision});
 useEffect(()=>{liveData.current={data,projections,store:personal.store,revision:personal.team?.revision}},[data,projections,personal.store,personal.team?.revision]);
 const router=useRouter();
 useEffect(()=>{const timer=setInterval(()=>router.refresh(),300_000);return ()=>clearInterval(timer)},[router]);
 const [showFinder,setShowFinder]=useState(false);
 const [teamSub,setTeamSub]=useState<"squad"|"lineup"|"transfers"|"tracked">("squad");
 const [planSection,setPlanSection]=useState<"lineup"|"transfers"|"optimiser">("lineup");
 const [projSub,setProjSub]=useState<"forecasts"|"optimiser"|"accuracy">("forecasts");
 const [returnPlan,setReturnPlan]=useState<"transfers"|"optimiser"|null>(null);
 const [editRequest,setEditRequest]=useState(0);
 const [preview,setPreview]=useState<{season:string;gw:number|null;datasetAt:string;forecastAt:string|null;team:PlannerTeam}|null>(null);
 const [playersSub,setPlayersSub]=useState<"explorer"|"gems"|"watch">("explorer"); const [gemCategory,setGemCategory]=useState<GemCategory>("differentials");
 const [tab,setTab]=useState<Tab>("overview");      const [detailPlayer,setDetail]=useState<Player|null>(null); const [selected,setSelected]=useState<number[]>([]); const [query,setQuery]=useState(""); const [explorerPage,setExplorerPage]=useState(1); const [pageSize,setPageSize]=useState(25); const [position,setPosition]=useState("All positions"); const [team,setTeam]=useState("All clubs"); const [sort,setSort]=useState<Metric>("points"); const [limits,setLimits]=useState({price:"",points:"",minutes:"",form:"",xg:"",xa:"",defensive:""}); const [compareSearch,setCompareSearch]=useState(""); const [compareMode,setCompareMode]=useState<CompareMode>("season"); const [modeSelections,setModeSelections]=useState<ModeSelections>({});
 function enableSeasonForecast(){setCompareMode("season");setModeSelections(prior=>({...prior,season:[...new Set([...(prior.season??seasonDefaults),"projectedPoints"])]}));}
 const nowHour=useSyncExternalStore(subscribeClock,clockHour,serverHour); const players=useMemo<Player[]>(()=>{const rows=new Map(projections?.rows.map(r=>[r.id,r])??[]);return (data?.players??EMPTY_PLAYERS).map(p=>{const row=rows.get(p.id);const total=projectionTotal(row,projections?.gameweeks??[],"points");return {...p,projectedPoints:total,projectedMinutes:projectionTotal(row,projections?.gameweeks??[],"minutes"),projectionValue:total!=null&&p.price?total/p.price:null}})},[data,projections]); const teams=useMemo(()=>[...new Set(players.map(p=>p.team))].sort(),[players]);
 const swings=useMemo(()=>Object.fromEntries(teams.map(t=>[t,data?clubSwing(data,t):null])),[teams,data]);
 const detail=players.find(p=>p.id===detailPlayer?.id);
 const filtered=useMemo(()=>players.filter(p=>normalizeName(`${p.name} ${p.fullName}`).includes(normalizeName(query))&&(position==="All positions"||p.position===position)&&(team==="All clubs"||p.team===team)&&Object.entries(limits).every(([key,val])=>!val || (key==="price" ? p.price!=null&&p.price<=Number(val) : p[key as keyof Player]!=null&&Number(p[key as keyof Player])>=Number(val)))).sort((a,b)=>(metric(b,sort)??-Infinity)-(metric(a,sort)??-Infinity)),[players,query,position,team,limits,sort]);
 const pageCount=Math.max(1,Math.ceil(filtered.length/pageSize));
 const currentPage=Math.min(explorerPage,pageCount);
 const pageStart=(currentPage-1)*pageSize;
 const pagedPlayers=filtered.slice(pageStart,pageStart+pageSize);
 function changePlayerPage(page:number){setExplorerPage(Math.max(1,Math.min(page,pageCount)));document.querySelector(".explorer")?.scrollIntoView({behavior:"smooth",block:"start"});}
 function pagination(location:"top"|"bottom"){return <nav className="player-pagination" aria-label={`Player pagination ${location}`}><div className="pagination-summary" role={location==="top"?"status":undefined}>Showing {filtered.length?pageStart+1:0}–{Math.min(pageStart+pageSize,filtered.length)} of {filtered.length} players</div>{location==="top"?<label>Per page <select aria-label="Players per page" value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setExplorerPage(1)}}>{[10,25,50,100].map(size=><option key={size} value={size}>{size}</option>)}</select></label>:<label>Page <select aria-label="Go to player page" disabled={!filtered.length} value={currentPage} onChange={e=>changePlayerPage(Number(e.target.value))}>{Array.from({length:pageCount},(_,i)=><option key={i+1} value={i+1}>{i+1} of {pageCount}</option>)}</select></label>}<div className="pagination-buttons"><button disabled={currentPage===1||!filtered.length} onClick={()=>changePlayerPage(currentPage-1)}>Previous</button><span>Page {currentPage} / {pageCount}</span><button disabled={currentPage===pageCount||!filtered.length} onClick={()=>changePlayerPage(currentPage+1)}>Next</button></div></nav>}
 const chosen=selected.map(id=>players.find(p=>p.id===id)).filter((p):p is Player=>!!p); const stale=!!data && nowHour>0 && nowHour-Date.parse(data.updatedAt)/3600000>48;
 function switchTab(id:Tab){setShowFinder(false);setTab(id);window.scrollTo({top:0,behavior:"instant"});requestAnimationFrame(()=>document.querySelector<HTMLElement>("#content h1")?.focus({preventScroll:true}));}
 if(!data)return <main className="empty-app"><Shield size={32}/><h1>FPL Knights</h1><h2>Waiting for the first data refresh</h2><p>Statistics will appear after the next successful data refresh.</p></main>;
 const profile=(id:number)=>{const p=players.find(p=>p.id===id);if(p)setDetail(p)};
 const watch=(p:Player)=><WatchButton player={p} watched={personal.watchedIds.has(p.id)} onToggle={personal.toggle} disabled={!personal.ready}/>;
 const fixtureText=(team:string,gw:number)=>fixtureLabel(data,team,gw);
 const switchTeam=(part:typeof teamSub)=>{setTeamSub(part);if(part==="lineup"||part==="transfers")setPlanSection(part);if(part!=="lineup")setPreview(null);};
 const switchProj=(part:typeof projSub)=>{setProjSub(part);if(part==="optimiser")setPlanSection("optimiser");};
 const editSquad=()=>{setPreview(null);setTeamSub("squad");setEditRequest(n=>n+1);switchTab("team");};
 const finder=()=>{if(advice.current()!=="ready")return;switchTab("projections");switchProj("forecasts");setShowFinder(true)};
 const validPreview=preview&&preview.season===data.season&&preview.gw===data.nextGameweek&&preview.datasetAt===(data.revision??data.updatedAt)+"|"+data.updatedAt&&preview.forecastAt===((projections?.revision??"")+"|"+(projections?.updatedAt??""));
 const planKind=tab==="team"&&(teamSub==="transfers"||teamSub==="lineup")?teamSub:tab==="projections"&&projSub==="optimiser"?"optimiser":planSection;
 const shownTeam=planKind==="lineup"&&validPreview?preview.team:personal.team;
 const showPlan=(tab==="team"&&(teamSub==="lineup"||teamSub==="transfers"))||(tab==="projections"&&projSub==="optimiser");
 const jumpCompare=(outId:number,inId:number)=>{setReturnPlan(planKind==="optimiser"?"optimiser":"transfers");setSelected([outId,inId]);enableSeasonForecast();switchTab("compare")};
 const track:TrackPlan=async({input,choice,baseline,forecastRevision})=>{
   const db=personal.store, saved=personal.team, target=data.nextGameweek, snap=liveData.current;
   const fresh=()=>advice.current()==="ready"&&liveData.current.data===snap.data&&liveData.current.projections===snap.projections&&liveData.current.store===db&&liveData.current.revision===saved?.revision;
   if(!db||!saved||!target||target!==input.gw[0]||!fresh()||forecastRevision!==(projections?.revision??projections?.updatedAt)||!confirmedFinance(saved,data.players,target))throw Error("This decision is no longer current.");
   const committed=await db.readTeam();
   if(!committed||committed.revision!==saved.revision||!fresh()||!confirmedFinance(committed,data.players,target))throw Error("Your squad changed. Calculate again.");
   const fixed=({gw,xi,captain,score}:IdeaWeek):IdeaWeek=>({gw,xi:[...xi],captain,score});
   await db.trackIdea({targetGW:target,horizon:input.gw.length,decisionAt:Date.now(),deadline:Date.parse(data.deadline??""),forecastRevision,original:baseline.map(fixed),proposed:choice.weeks.map(fixed),out:[...choice.out],in:[...choice.in],hit:choice.hit},{confirmed:true,targetGW:target,forecastRevision});
   await personal.refresh();
 };
 const canCompare=(p:Player)=>selected.length<4&&!selected.includes(p.id);
 function addComparison(p:Player){if(!canCompare(p))return;setSelected([...selected,p.id]);enableSeasonForecast();switchTab("compare")}
 const [startYear,endYear]=data.season.split("-");
 const seasonLabel=`${startYear}/${endYear.slice(-2)}`;
 const hasFilters = !!query || team!=="All clubs" || position!=="All positions" || Object.values(limits).some(Boolean);
 function clearFilters(){
  setQuery("");setPosition("All positions");setTeam("All clubs");setExplorerPage(1);
  setLimits({price:"",points:"",minutes:"",form:"",xg:"",xa:"",defensive:""});
 }
 return <div className="app">
 <a href="#content" className="skip-link">Skip to content</a>
 <Navigation tab={tab} go={switchTab} players={players} onPlayer={setDetail} count={chosen.length} updated={data.updatedAt} stale={stale}/>
 <main className="main" id="content">
 <div className={"content "+tab+"-view"}>
  <div className="page-heading">
   <div className="title-line">
    <h1 tabIndex={-1}>{tab==="overview"?"Season overview":tab==="players"?"Player explorer":tab==="projections"?"Points projections":tab==="fixtures"?"Fixture planner":tab==="team"?"My Team":"Player comparison"}</h1>
    {tab==="overview"&&<span className="season-tag">{seasonLabel}</span>}
   </div>
   <Deadline time={data.deadline} gw={data.nextGameweek}/>
  </div>
  {personal.message&&<div className="local-feedback" role="status">{personal.message}{!personal.store&&personal.ready&&<button onClick={personal.retry}>Retry storage</button>}<button aria-label="Dismiss storage message" onClick={()=>personal.setMessage("")}>×</button></div>}
  {stale&&<p className="data-warning" role="status">Player data may be stale. Last update {formatEAT(data.updatedAt)}.</p>}
 {data.nextGameweek===null?<p role="status">Season complete. Historical results remain available.</p>:!ready&&<p role="status" className="data-warning">{advice.state!=="ready"&&adviceLabel[advice.state]}</p>}
 {tab==="overview"&&<>
 <GameweekDesk onToggleWatch={personal.toggle} watchedIds={personal.watchedIds} fixtureText={fixtureText} completedGameweeks={data.completedGameweeks} onCompare={addComparison} canCompare={canCompare} fixtures={data.fixtures??[]} squad={ready?squad:null} projection={ready?projections:null} players={players} nextGameweek={data.nextGameweek}
  onPlayer={setDetail} onPlan={finder} onForecast={()=>{switchProj("forecasts");switchTab("projections")}}/>
 <OverviewRankings players={players} forecastGameweeks={ready?(projections?.gameweeks ?? []):[]}
  teamChances={ready?data.teamChances?.filter(c=>c.gw===data.nextGameweek):[]} gameweek={data.nextGameweek} onSelect={setDetail}/>
 <div className="overview-grid"><ScoringTrends players={players} completedGameweeks={data.completedGameweeks}/></div><div className="source-strip"><Database size={16}/><span>Observed statistics · Updated {formatEAT(data.updatedAt)}</span></div></>}
 {tab==="team"&&<div className="decision-segments" role="group" aria-label="My Team tools"><button aria-pressed={teamSub==="squad"} onClick={()=>switchTeam("squad")}>Squad</button><button aria-pressed={teamSub==="lineup"} onClick={()=>switchTeam("lineup")}>Lineup</button><button aria-pressed={teamSub==="transfers"} onClick={()=>switchTeam("transfers")}>Transfers</button><button aria-pressed={teamSub==="tracked"} onClick={()=>switchTeam("tracked")}>Tracked decisions</button></div>}
 <MyTeamEditor key={data.season} data={data} store={personal.store} saved={personal.team} onSaved={()=>{setPreview(null);void personal.refresh()}} editRequest={editRequest} active={tab==="team"&&teamSub==="squad"&&personal.ready} onPreviewLineup={ids=>{setPreview({season:data.season,gw:data.nextGameweek,datasetAt:(data.revision??data.updatedAt)+"|"+data.updatedAt,forecastAt:(projections?.revision??"")+"|"+(projections?.updatedAt??""),team:{ids:[...ids],sell10:{},bank10:null,ft:null,financeGW:null,revision:"preview:"+ids.join(","),preview:true}});switchTeam("lineup")}}/>
 {showPlan&&planKind==="lineup"&&preview&&!validPreview&&<p className="data-warning" role="status">The dataset changed. This unsaved lineup preview expired. Open Squad and preview again.</p>}
 {tab==="projections"&&<div className="decision-segments" role="group" aria-label="Projection tools"><button aria-pressed={projSub==="forecasts"} onClick={()=>switchProj("forecasts")}>Forecasts</button><button aria-pressed={projSub==="optimiser"} onClick={()=>switchProj("optimiser")}>Optimiser</button><button aria-pressed={projSub==="accuracy"} onClick={()=>switchProj("accuracy")}>Accuracy</button></div>}
 <PlannerStudio section={planKind} active={showPlan} data={data} projections={projections} team={shownTeam} adviceReady={ready&&!(planKind==="lineup"&&preview&&!validPreview)} current={()=>advice.current()==="ready"} onEdit={editSquad} onProfile={profile} onCompare={jumpCompare} onFinder={finder} onTrack={personal.store&&personal.team?track:undefined}/>
 {tab==="projections"&&projSub==="accuracy"&&<AccuracyPanel summary={accuracy}/>}
 {tab==="team"&&teamSub==="tracked"&&<TrackedDecisions data={data} ideas={personal.ideas} ready={personal.ready} error={personal.ready&&!personal.store?"Saving unavailable. Reopen device storage to restore your tracked decisions.":null} onDelete={async row=>{if(!personal.store)throw Error("Saving unavailable");await personal.store.removeIdea(row.targetGW,row.ideaId);await personal.refresh();}}/>}
 {tab==="compare"&&returnPlan&&<button className="outline-button" onClick={()=>{const back=returnPlan;setReturnPlan(null);if(back==="optimiser"){switchProj("optimiser");switchTab("projections")}else{switchTeam("transfers");switchTab("team")}}}>Back to {returnPlan==="optimiser"?"optimiser":"transfers"}</button>}
 {tab==="team"&&!personal.ready&&<p role="status">Loading your squad…</p>}
 {tab==="fixtures"&&<FixturePlanner data={data}/>}
 {tab==="projections"&&projSub==="forecasts"&&<ProjectionsPanel renderWatch={watch} onToggleWatch={personal.toggle} watchedIds={personal.watchedIds} fixtureText={fixtureText} completedGameweeks={data.completedGameweeks} onPlayer={setDetail} data={projections} players={players} selected={selected}
  fixtures={data.fixtures??[]} showFinder={ready&&showFinder} adviceReady={ready} onToggleFinder={()=>{if(advice.current()==="ready")setShowFinder(!showFinder)}}
  onComparePair={(outgoing,incoming)=>{setSelected([outgoing.id,incoming.id]);enableSeasonForecast();switchTab("compare")}} stale={!ready} onCompare={p=>{if(selected.length>=4||selected.includes(p.id))return;setSelected([...selected,p.id]);enableSeasonForecast();switchTab("compare")}}/>}
 {tab==="players"&&<div className="decision-segments" role="group" aria-label="Player tools"><button aria-pressed={playersSub==="explorer"} onClick={()=>setPlayersSub("explorer")}>Explorer</button><button aria-pressed={playersSub==="gems"} onClick={()=>setPlayersSub("gems")}>Hidden Gems</button><button aria-pressed={playersSub==="watch"} onClick={()=>setPlayersSub("watch")}>Watchlist ({personal.watch.length})</button></div>}
 {tab==="players"&&playersSub==="watch"&&(personal.ready?<Watchlist data={data} projection={projections} store={personal.store} rows={personal.watch} onPlayer={profile} onToggle={personal.toggle} onChange={personal.refresh} onExplore={()=>setPlayersSub("explorer")}/>:<p role="status">Loading your watchlist…</p>)}
 {tab==="players"&&playersSub==="gems"&&<HiddenGems onToggleWatch={personal.toggle} watchedIds={personal.watchedIds} data={data} projection={projections} ready={ready} category={gemCategory} onCategory={setGemCategory} swings={swings} fixtureText={fixtureText} onPlayer={setDetail} onCompare={addComparison} canCompare={canCompare}/>}
 {tab==="players"&&playersSub==="explorer"&&<><section className="panel explorer"><div className="panel-head"><div><h2>Season statistics <span className="count">{filtered.length}</span></h2><p>Filter and sort observed player results.</p></div>{hasFilters&&<button className="clear-filters" onClick={clearFilters}><X size={14}/>Clear filters</button>}</div><div className="filters"><label className="search"><Search size={17}/><input placeholder="Search players..." value={query} onChange={e=>{setQuery(e.target.value);setExplorerPage(1)}} aria-label="Search players"/></label><select value={team} onChange={e=>{setTeam(e.target.value);setExplorerPage(1)}} aria-label="Club"><option>All clubs</option>{teams.map(t=><option key={t}>{t}</option>)}</select><select value={position} onChange={e=>{setPosition(e.target.value);setExplorerPage(1)}} aria-label="Position"><option>All positions</option>{["Goalkeeper","Defender","Midfielder","Forward"].map(p=><option key={p}>{p}</option>)}</select><select value={sort} onChange={e=>{setSort(e.target.value as Metric);setExplorerPage(1)}} aria-label="Sort by">{metricOptions.map(x=><option key={x.key} value={x.key}>Sort: {x.label}</option>)}</select></div><details className="advanced"><summary><ArrowDownUp size={14}/> Advanced filters</summary><div className="filter-fields">{Object.entries(limits).map(([key,val])=><label key={key}>{key==="price"?"Max price (£m)":`Min ${key}`}<input type="number" min="0" step="any" value={val} onChange={e=>{setLimits({...limits,[key]:e.target.value});setExplorerPage(1)}}/></label>)}</div></details>{pagination("top")}<div className="player-table"><div className="player-table-header"><span>PLAYER</span><span>PRICE</span><span>POINTS</span><span>MIN</span><span>FORM</span><span>xG</span><span>xA</span><span>DEF</span></div>{pagedPlayers.map(p=><div className="player-table-row" key={p.id}><div className="watchable-name"><PlayerName p={p} onClick={()=>setDetail(p)}/>{watch(p)}</div><span data-label="Price">{money(p.price)}</span><strong data-label="Points">{number(p.points,0)}</strong><span data-label="Minutes">{number(p.minutes,0)}</span><span data-label="Form">{number(p.form)}</span><span data-label="xG">{number(p.xg,2)}</span><span data-label="xA">{number(p.xa,2)}</span><span data-label="Def. contrib.">{number(p.defensive,0)}</span></div>)}{!filtered.length&&<p className="empty">No players match these filters.</p>}</div>{pagination("bottom")}</section></>}
 {tab==="compare"&&<><section className="panel compare-picker"><div className="panel-head"><div><h2>Select players <span className="count">{chosen.length} / 4</span></h2><p>Choose two to four players to see how they stack up.</p></div></div><label className="search"><Search size={17}/><input value={compareSearch} onChange={e=>setCompareSearch(e.target.value)} placeholder="Search by player name..." aria-label="Search players to compare"/></label>{compareSearch&&<div className="search-results">{players.filter(p=>!selected.includes(p.id)&&normalizeName(`${p.name} ${p.fullName}`).includes(normalizeName(compareSearch))).slice(0,8).map(p=><button key={p.id} disabled={selected.length>=4} onClick={()=>{setSelected([...selected,p.id]);setCompareSearch("")}}><span>{p.name}<small>{p.team} · {shortPos(p.position)}</small><PlayerFlags player={p}/></span><b>{money(p.price)} +</b></button>)}{selected.length>=4&&<p>Remove a player to add another.</p>}</div>}<div className="selection-grid">{chosen.map((p,i)=><div className="selection" key={p.id} style={{borderColor:colors[i]}}><button aria-label={`Remove ${p.name}`} onClick={()=>setSelected(selected.filter(id=>id!==p.id))}><X size={16}/></button><Kit player={p}/><b>{p.name}</b><span className="selection-watch">{watch(p)}</span><small>{p.team} · {shortPos(p.position)} · {money(p.price)}</small><PlayerFlags player={p}/></div>)}{Array.from({length:Math.max(0,2-chosen.length)},(_,i)=><button className="selection vacant" key={i} onClick={()=>document.querySelector<HTMLInputElement>(".compare-picker input")?.focus()}><span>+</span><small>Add a player</small></button>)}</div></section>{!chosen.length?<div className="empty-compare"><Swords size={30}/><h3>Your comparison starts here</h3><p>Select a player to choose your comparison statistics.</p></div>:<PeriodComparison players={chosen} data={data} projection={projections} mode={compareMode} onMode={setCompareMode} selections={modeSelections} onSelection={(m,keys)=>setModeSelections(old=>({...old,[m]:keys}))}/>}</>}
 <footer><span>FPL Knights <span className="footer-dot">●</span> Football analytics</span><span>Independent analysis · Not affiliated with the Premier League</span></footer></div></main>
 <Dialog.Root open={!!detail} onOpenChange={open=>{if(!open)setDetail(null)}}><Dialog.Portal><Dialog.Overlay className="overlay"/><Dialog.Content className="dialog detail-dialog">{detail&&<><Kit player={detail}/><span className="kicker">Season profile</span><Dialog.Title>{detail.fullName}</Dialog.Title><Dialog.Description>{detail.team} · {detail.position} · {money(detail.price)}</Dialog.Description>
 <div className="profile-utilities"><PlayerFlags player={detail}/>{watch(detail)}</div>{detail.status && detail.status!=="a" && detail.news && <p>{detail.news}</p>}<div className="detail-grid">{[["Points",detail.points],["Minutes",detail.minutes],["Goals",detail.goals],["Assists",detail.assists],["xG",detail.xg],["xA",detail.xa],["Defensive contributions",detail.defensive],["Starts",detail.starts],["Yellow cards",detail.yellowCards??null]].map(([label,n])=><div key={String(label)}><small>{label}</small><b>{number(n as number|null, label==="xG"||label==="xA"?2:0)}</b></div>)}</div><h3>Recent gameweeks</h3><div className="week-list">{detail.weeks.slice(-6).map(w=><span key={w.gw}>GW{w.gw}<b>{number(w.points,0)} {w.points===1?"pt":"pts"}</b><small>{number(w.minutes,0)} min</small></span>)}</div>{data.nextGameweek ? <>
 <h3>Upcoming fixtures</h3>
 <div className="week-list upcoming">{windowGws(data.nextGameweek).map(gw=>{
  const points=projections?.rows.find(r=>r.id===detail.id)?.weeks[gw]?.points;
  return <span key={gw}>GW{gw}<b>{fixtureLabel(data,detail.team,gw)}</b>{points!=null&&<small>{number(points,2)} xPts</small>}</span>
 })}</div>
 </>:<p className="muted footnote">Upcoming fixtures are unavailable.</p>}<button className="primary" disabled={selected.includes(detail.id)||selected.length>=4} onClick={()=>{setSelected([...selected,detail.id]);setDetail(null);switchTab("compare")}}><Check size={16}/> {selected.includes(detail.id)?"In comparison":selected.length>=4?"Comparison full":"Add to comparison"}</button></>}<Dialog.Close className="dialog-close" aria-label="Close"><X size={20}/></Dialog.Close></Dialog.Content></Dialog.Portal></Dialog.Root></div>
}