import type { DatasetView, Player, ProjectionView } from "./types";

export type WatchBaseline = {
  price10: number | null; status: string | null; news: string | null; chanceNext: number | null;
  lastThreePoints: number | null; lastThreeGws: number[]; ownership: number | null; nextFixtures: string[];
  xPts: number | null; xMins: number | null; window: number[]; observedAt: number | null;
  forecastAt: number | null; sourceRevision: string;
};
export const sameWindow = (a: number[], b: number[]) => a.length === b.length && a.every((v,i)=>v===b[i]);
const finiteOrNull = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : null;
const sumKnown = (values: (number | null | undefined)[]) =>
  values.length && values.every(n=>finiteOrNull(n)!==null) ? Math.round(values.reduce<number>((s,n)=>s+n!,0)*100)/100 : null;
const stamp = (v: string | undefined) => { const n=v?Date.parse(v):NaN; return Number.isFinite(n) ? n : null; };

/** Snapshot the exact same observed/forecast periods displayed on Watchlist. No speculative zero filling. */
export function watchBaseline(player: Player, data: DatasetView, projections: ProjectionView | null, requestedWindow?: readonly number[]): WatchBaseline {
  const window = [...(requestedWindow ?? projections?.gameweeks ?? [])].slice(0,5);
  const gws=[...data.completedGameweeks].sort((a,b)=>a-b).slice(-3);
  const seen=new Map(player.weeks.map(w=>[w.gw,w]));
  const row=projections?.rows.find(r=>r.id===player.id);
  const future = window.length ? window : (data.nextGameweek ? Array.from({length:Math.min(5,39-data.nextGameweek)},(_,i)=>data.nextGameweek!+i) : []);
  return {
    price10:player.price!=null && Number.isFinite(player.price) ? Math.round(player.price*10) : null,
    status:player.status??null,news:player.news??null,chanceNext:finiteOrNull(player.chanceNext),
    lastThreeGws:gws,lastThreePoints:sumKnown(gws.map(gw=>seen.get(gw)?.points)),ownership:finiteOrNull(player.ownership),
    nextFixtures:(data.fixtures || []).filter(f=>future.includes(f.gw)&&(f.home===player.team||f.away===player.team))
      .sort((a,b)=>a.gw-b.gw).map(f=>"GW"+f.gw+" "+(f.home===player.team?f.away+" (H)":f.home+" (A)")),
    xPts:sumKnown(window.map(gw=>row?.weeks[gw]?.points)),xMins:sumKnown(window.map(gw=>row?.weeks[gw]?.minutes)),window,
    observedAt:stamp(data.updatedAt),forecastAt:stamp(projections?.updatedAt),
    sourceRevision:(data.revision??data.updatedAt)+"|"+(projections?.revision??projections?.updatedAt??"none")+"|"+window.join(","),
  };
}
const diff=(a:number|null,b:number|null)=>a===null || b===null ? null : Math.round((b-a)*100)/100;
export function watchDiff(before:WatchBaseline,now:WatchBaseline){
  const comparable=sameWindow(before.window,now.window);
  return {price10:diff(before.price10,now.price10),ownershipPp:diff(before.ownership,now.ownership),
    lastThreePoints:diff(before.lastThreePoints,now.lastThreePoints),
    xPts:comparable?diff(before.xPts,now.xPts):null,xMins:comparable?diff(before.xMins,now.xMins):null,newWindow:!comparable,
    status:before.status===now.status?null:[before.status,now.status] as const,news:before.news===now.news?null:[before.news,now.news] as const,
    chanceNext:before.chanceNext===now.chanceNext?null:[before.chanceNext,now.chanceNext] as const,
    fixtures:JSON.stringify(before.nextFixtures)===JSON.stringify(now.nextFixtures)?null:[before.nextFixtures,now.nextFixtures] as const};
}
