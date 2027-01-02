import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUpRight, CalendarDays, ChartNoAxesCombined, CircleHelp, Clock3, LayoutGrid, MoreHorizontal, Search, Shield, Swords, Users, X } from "lucide-react";
import { money } from "@/lib/metrics";
import { formatEAT } from "@/lib/time";
import type { Player } from "@/lib/types";
import { Kit, normalizeName } from "./player-context";

const links = [
 { id: "overview", label: "Overview", short: "Home", icon: LayoutGrid },
 { id:"team",label:"My Team",short:"My Team",icon:Shield },
 { id: "players", label: "Player explorer", short: "Players", icon: Users },
 { id: "compare", label: "Compare players", short: "Compare", icon: Swords },
 { id: "fixtures", label: "Fixtures", short: "Fixtures", icon: CalendarDays },
 { id: "projections", label: "Projections", short: "Projections", icon: ChartNoAxesCombined },
] as const;
export type Tab = typeof links[number]["id"];

function subscribe(update: () => void) {
 const id = setInterval(update, 15000);
 document.addEventListener("visibilitychange", update);
 return () => { clearInterval(id); document.removeEventListener("visibilitychange", update); };
}
const minute = () => Math.floor(Date.now() / 60000);

export function Deadline({ time, gw }: { time: string | null; gw: number | null }) {
 const now = useSyncExternalStore(subscribe, minute, () => 0);
 if (!time || !Number.isFinite(Date.parse(time))) return null;
 const left = Math.ceil(Date.parse(time) / 60000) - now;
 const days = Math.floor(left / 1440);
 const hours = Math.floor(left / 60) % 24;
 const remaining = left <= 0 ? "Closed" : `${days ? days + "d " : ""}${hours}h ${left % 60}m`;
 return <div className="deadline">
  <CalendarDays size={18} aria-hidden/>
  <span>{gw ? `GW${gw}` : "Next"} deadline</span>
  <time dateTime={time}>{formatEAT(time, true)}</time>
  {now > 0 && <b className={left <= 60 ? "due" : ""}><Clock3 size={14}/>{remaining}</b>}
 </div>;
}

export default function Navigation({ tab, go, players, onPlayer, count, updated, stale }: {
 tab: Tab; go: (tab: Tab) => void; players: Player[]; onPlayer: (player: Player) => void;
 count: number; updated: string; stale: boolean;
}) {
 const [search, setSearch] = useState(false);
 const [more,setMore]=useState(false); const chosenFromMore=useRef(false);
 const [query, setQuery] = useState("");
 const term = normalizeName(query);
 const results = search ? players.filter(p => !term || normalizeName(`${p.name} ${p.fullName} ${p.team}`).includes(term))
  .sort((a,b) => Number(normalizeName(b.name).startsWith(term))-Number(normalizeName(a.name).startsWith(term)) ||
   (b.points ?? -Infinity)-(a.points ?? -Infinity)).slice(0,8) : [];
 useEffect(() => {
  function shortcut(e: KeyboardEvent) {
   if (e.defaultPrevented || e.isComposing || document.querySelector('[role="dialog"]')) return;
   if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("input,textarea,select"))) return;
   if ((e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) {
    e.preventDefault();
    setSearch(true);
   }
  }
  document.addEventListener("keydown", shortcut);
  return () => document.removeEventListener("keydown", shortcut);
 }, []);
 function pick(player: Player) {
  setSearch(false);
  setQuery("");
  onPlayer(player);
 }
 const tabs = (mobile: boolean) => <nav className={mobile ? "mobile-nav" : "main-nav"} aria-label={mobile ? "Mobile navigation" : "Analysis"}>
  {links.filter(n=>!mobile || (n.id!=="fixtures"&&n.id!=="projections")).map(n => <button key={n.id} aria-current={tab === n.id ? "page" : undefined}
   className={tab === n.id ? "active" : ""} onClick={() => go(n.id)}>
   <n.icon size={17} aria-hidden/><span>{mobile ? n.short : n.label}</span>
   {n.id === "compare" && count > 0 && <b aria-hidden>{count}</b>}
  </button>)}
  {mobile&&<Dialog.Root open={more} onOpenChange={setMore}><Dialog.Trigger aria-label="More" aria-current={tab==="fixtures"||tab==="projections"?"page":undefined} className={tab==="fixtures"||tab==="projections"?"active":""}><MoreHorizontal aria-hidden/><span>More</span></Dialog.Trigger>
   <Dialog.Portal><Dialog.Overlay className="overlay"/><Dialog.Content className="dialog more-sheet" onCloseAutoFocus={e=>{if(chosenFromMore.current){e.preventDefault();chosenFromMore.current=false;}}}>
    <Dialog.Title>More analysis</Dialog.Title><Dialog.Description className="sr-only">Choose an analysis destination.</Dialog.Description>
    <button className="outline-button" onClick={()=>{chosenFromMore.current=true;setMore(false);go("fixtures")}}>Fixtures</button>
    <button className="outline-button" onClick={()=>{chosenFromMore.current=true;setMore(false);go("projections")}}>Projections</button>
    <Dialog.Close className="dialog-close" aria-label="Close"><X size={20}/></Dialog.Close>
   </Dialog.Content></Dialog.Portal></Dialog.Root>}
 </nav>;
 return <>
  <header className="masthead"><div className="mast-inner">
   <button className="brand" onClick={() => go("overview")} aria-label="FPL Knights home">
    <svg aria-hidden viewBox="0 0 48 48"><path fill="currentColor" d="M30 9 37 2l-1 12 9 13-4 7-13-5c-3 2-5 4-6 6l10 7H5l5-12 13-12-10 4 5-10-10 5C12 8 21 5 30 9ZM16 14 3 35l3-14zm-8 2 4-9 11-3Z"/><path fill="#0c0f12" d="m31 17 6 2-3 2Z"/></svg>
    <span>FPL <b>Knights</b></span>
   </button>
   {tabs(false)}
   <div className="utilities">
    <Dialog.Root open={search} onOpenChange={open=>{setSearch(open);if(!open)setQuery("")}}>
     <Dialog.Trigger className="quick-search" aria-label="Find a player"><Search size={17}/><span>Find a player</span><kbd>/</kbd></Dialog.Trigger>
     <Dialog.Portal><Dialog.Overlay className="overlay"/><Dialog.Content className="dialog search-dialog">
      <Dialog.Title>Find a player</Dialog.Title>
      <Dialog.Description className="sr-only">Search by player name or club code. Enter opens the first result.</Dialog.Description>
      <label className="search"><Search size={18}/><input aria-label="Player name or club code" value={query}
       onChange={e=>setQuery(e.target.value)} placeholder="Name or club code" autoComplete="off"
       onKeyDown={e=>{
        if(e.key==="Enter" && !e.nativeEvent.isComposing && results[0]) {
         // Suppress the native click on the newly focused profile action.
         e.preventDefault();
         pick(results[0]);
        }
       }}/></label>
      <div className="quick-results">
       <p className="kicker">{term ? "Matches" : "Season leaders"}</p>
       {results.map(p=><button key={p.id} onClick={()=>pick(p)}><Kit player={p}/><span><strong>{p.name}</strong>
        <small>{p.team} · {p.position}</small></span><b>{money(p.price)}</b><ArrowUpRight size={15}/></button>)}
       {!results.length && <p role="status" className="muted">No matches. Try a surname or a club code such as ARS.</p>}
      </div>
      <Dialog.Close className="dialog-close" aria-label="Close"><X size={20}/></Dialog.Close>
     </Dialog.Content></Dialog.Portal>
    </Dialog.Root>
    <Dialog.Root>
     <Dialog.Trigger className="guide-trigger" aria-label="Dashboard guide and data status"><CircleHelp size={21}/></Dialog.Trigger>
     <Dialog.Portal><Dialog.Overlay className="overlay"/><Dialog.Content className="dialog guide">
      <Dialog.Title>Dashboard guide</Dialog.Title>
      <Dialog.Description>Player data checked twice daily. Last update {formatEAT(updated)}.</Dialog.Description>
      {stale && <p className="warning">Player data is over 48 hours old.</p>}
      <h3>Projected points (xPts)</h3><p>Forecasts estimate future returns. The squad total doubles the captain’s points and excludes the bench. Individual player values are shown before doubling.</p>
      <h3>Season statistics</h3><p>Points and minutes are recorded results. xG and xA measure expected goals and assists. DEFCON counts defensive contributions.</p>
      <h3>Historical periods and fixtures</h3><p>Season totals can include a provisional round. Last 3, 5 or 8 uses checked rounds only. DEFCON success means at least 10 contributions for a defender, 12 for a midfielder or forward. Fixtures show modelled probabilities, not official difficulty. H and A mean home and away; a blank is confirmed, while a dash means unknown.</p>
      <h3>Plan a transfer</h3><p>Standalone Finder compares buy-price assumptions. In My Team, enter actual sale prices, bank and free transfers, then compare holding with up to two simultaneous moves. A move beyond your free transfers costs four points. No transfer or chip is executed.</p>
      <h3>Your device and your records</h3><p>Squads, watch baselines and tracked ideas stay in this browser. Anyone using its profile can see them. Remove a star, clear your squad, or remove one tracked decision separately. Clearing site data can remove all three. Accuracy evaluates only forecasts captured privately before the deadline.</p>
      <Dialog.Close className="dialog-close" aria-label="Close"><X size={20}/></Dialog.Close>
     </Dialog.Content></Dialog.Portal>
    </Dialog.Root>
   </div>
  </div></header>
  {tabs(true)}
 </>;
}
