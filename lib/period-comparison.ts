import { bestPlayerIds, comparisonMetrics, type ComparisonMetric } from "./comparison-metrics";
import { money } from "./metrics";
import { periodStats, type PeriodStats } from "./periods";
import { projectionTotal } from "./projections";
import type { Player, ProjectionView } from "./types";

export type CompareMode = "season" | "last3" | "last5" | "last8" | "next";
export type ModeSelections = Partial<Record<CompareMode,string[]>>;
export const defaultComparisonSelections: ModeSelections = {};
export const seasonDefaults = ["price","points","xg","xa","form","value","projectedPoints"];
const advanced = [
  ["homePpg","Home points per appearance",2], ["awayPpg","Away points per appearance",2],
  ["pointsPerStart","Points per start",2], ["conversionPct","Shot conversion (%)",1],
  ["xg90","xG per 90",2], ["xa90","xA per 90",2], ["xgi90","xGI per 90",2],
  ["minutesPerAppearance","Minutes per appearance",1], ["sixtyPct","60+ minute rate (%)",1],
  ["defconPct","DEFCON success rate (%)",1],
] as const;
const leaders = [["Attack","xgi90"],["Consistency","sixtyPct"],["Defence","defconPct"],["Value","value"],["Forecast","projectedPoints"]] as const;
export function leaderSummary(players: Player[], metrics: ComparisonMetric[], selected: readonly string[], mode: CompareMode) {
  return leaders.flatMap(([label,key])=>{
    const target = key === "value" && mode==="next" ? "projectionValue" : key;
    const m=metrics.find(row=>row.key===target && selected.includes(target));
    if (!m) return [];
    const ids=bestPlayerIds(players,m);
    return ids.length ? [{label,key:target,players:players.filter(p=>ids.includes(p.id))}] : [];
  });
}
export function defaultComparisonKeys(mode: CompareMode, available: string[]) {
  const keys = mode==="next" ? [...seasonDefaults,"projectedMinutes","meanProjectedMinutes","projectionValue",...available.filter(k=>k.startsWith("week:"))] : seasonDefaults;
  return available.filter(k=>keys.includes(k));
}
export function comparisonForPeriod(players: Player[], completed: readonly number[], projection: ProjectionView|null, mode: CompareMode) {
  const future = projection?.gameweeks ?? [], length = mode === "season" ? completed.length : mode === "last3" ? 3 : mode === "last5" ? 5 : mode==="last8" ? 8 : 0;
  const historicalWeeks = length ? completed.slice(-length) : [];
  const history = new Map(players.map(p=>[p.id,periodStats(p,completed,length)]));
  const forecasts = new Map(projection?.rows.map(r=>[r.id,r]) ?? []);
  const numberMetric = (key:string,label:string,digits:number,get:ComparisonMetric["get"],help?:string):ComparisonMetric =>
    ({key,label,digits,get,direction:"higher",help});
  const getTotal = (p:Player,key:"points"|"minutes")=>projectionTotal(forecasts.get(p.id),future,key);
  const forecastMetrics: ComparisonMetric[] = [
    numberMetric("projectedPoints",future.length ? "Next "+future.length+" GW projected points" : "Projected points",2,p=>getTotal(p,"points")),
    numberMetric("projectedMinutes",future.length ? "Next "+future.length+" GW expected minutes" : "Expected minutes",1,p=>getTotal(p,"minutes")),
    numberMetric("projectionValue","Projected points per £m",2,p=>{const points=getTotal(p,"points");return points!==null && p.price!==null && p.price>0 ? points/p.price : null;}),
    numberMetric("meanProjectedMinutes","Mean expected minutes per GW",1,p=>{const minutes=getTotal(p,"minutes");return minutes!==null && future.length ? minutes/future.length : null;}),
  ];
  const price:ComparisonMetric = {key:"price",label:"Price",digits:1,get:p=>p.price,direction:"lower",format:money};
  const adv = advanced.map(([key,label,digits])=>numberMetric(key,label,digits,p=>history.get(p.id)?.[key] ?? null));
  let metrics:ComparisonMetric[];
  if (mode==="next") {
    metrics=[price,...forecastMetrics,...future.map(gw=>numberMetric("week:"+gw,"GW"+gw+" projected points",2,p=>forecasts.get(p.id)?.weeks[gw]?.points ?? null))];
  } else if (mode==="season") {
    metrics=[...comparisonMetrics.map(m=>forecastMetrics.find(f=>f.key===m.key)??m),forecastMetrics[3],...adv];
  } else {
    metrics=[...comparisonMetrics.filter(m=>["points","ppg","per90","minutes","starts","goals","assists","xg","xa","xgi","cleanSheets","defensive","value"].includes(m.key))
      .map(m=>({...m,label:m.key==="ppg"?"Points per appearance":m.label,help:undefined,
        get:(p:Player)=>{const s=history.get(p.id);const v=s?.[m.key as keyof PeriodStats];return typeof v==="number"?v:null;}})),...adv];
  }
  return { metrics, future, historicalWeeks, history };
}
