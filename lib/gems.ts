import { recommendationEligible } from "./captains";
import { periodStats, finiteValue } from "./periods";
import { projectionTotal } from "./projections";
import type { Player, ProjectionView } from "./types";

export const gemCategories = {
  differentials: "Differentials", budget: "Budget gems", sleeping: "Sleeping giants",
  creative: "Creative threats", emerging: "Emerging starters", defensive: "Defensive machines",
  fixtures: "Fixture beneficiaries", rotation: "Rotation risks",
} as const;
export type GemCategory = keyof typeof gemCategories;
export const gemRules: Record<GemCategory, string> = {
  differentials: "Under 10% owned, at least 4 xPts and 60 xMins per forecast round. Ranked by total xPts.",
  budget: "Up to £5m for goalkeepers/defenders or £6.5m for midfielders/forwards; at least 3 xPts and 60 xMins per round. Ranked by xPts per £m.",
  sleeping: "At least 180 minutes across the last 3 checked rounds and xG at least 1 above goals. Ranked by that gap.",
  creative: "At least 180 minutes across the last 3 checked rounds and xA at least 0.75 above assists. Ranked by that gap.",
  emerging: "At least two starts and 60 minutes per round across the last 3 checked rounds, up at least 20 minutes on the preceding 3.",
  defensive: "At least 3 appearances in the last 5 checked rounds, reaching the position-specific DEFCON threshold in at least 60% of appearances.",
  fixtures: "Fixture swing of at least +0.15 and at least 60 xMins per round. Ranked by fixture swing.",
  rotation: "A drop of at least 20 minutes from a baseline of at least 60: previous 3 to last 3, or last 3 to next GW. Warning only.",
};
export type GemContext = { completedGameweeks: readonly number[]; projection: ProjectionView | null;
  ready: boolean; swings?: Readonly<Record<string,number|null>> };
export type GemResult = { player: Player; score: number; evidence: string; window: string; warning: boolean };
const positions = new Set(["Goalkeeper","Defender","Midfielder","Forward"]);
const forwardOnly = new Set<GemCategory>(["differentials","budget","fixtures"]);
export const needsFreshGems = (category: GemCategory) => forwardOnly.has(category);
export function roundRange(weeks: readonly number[]): string {
  if (!weeks.length) return "No rounds";
  return weeks.length === 1 ? "GW" + weeks[0] : "GW" + weeks[0] + "–" + weeks[weeks.length-1];
}
const consecutive = (gws: readonly number[], length: number) => gws.length === length && gws.every((g,i)=>i===0 || g===gws[i-1]+1);
export function rankGems(category: GemCategory, players: readonly Player[], context: GemContext): GemResult[] {
  const { completedGameweeks: checked, projection, ready, swings } = context;
  if (forwardOnly.has(category) && (!ready || !projection)) return [];
  const rows = new Map(projection?.rows.map(row => [row.id, row]) ?? []);
  const future = projection?.gameweeks ?? [], n = future.length, result: GemResult[] = [];
  const prev3 = checked.slice(-6,-3), last3 = checked.slice(-3), last5 = checked.slice(-5);
  const history3 = consecutive(last3,3), history6 = consecutive(checked.slice(-6),6);
  const futureRange = roundRange(future), recentRange = roundRange(last3);
  for (const p of players) {
    if (!positions.has(p.position) || (category !== "rotation" && !recommendationEligible(p))) continue;
    const row = rows.get(p.id);
    const add = (score:number, evidence:string, window:string) => {
      if (finiteValue(score)) result.push({player:p,score,evidence,window,warning:category==="rotation"});
    };
    if (category === "differentials" || category === "budget" || category === "fixtures") {
      const mins = projectionTotal(row, future, "minutes");
      if (mins === null || !n || mins/n < 60) continue;
      if (category === "fixtures") {
        const swing = swings?.[p.team];
        if (finiteValue(swing) && swing >= 0.15) add(swing, "+" + swing.toFixed(2) + " fixture swing; " + (mins/n).toFixed(1) + " xMins/GW", futureRange);
        continue;
      }
      const pts = projectionTotal(row, future, "points");
      if (pts === null) continue;
      if (category === "differentials" && finiteValue(p.ownership) && p.ownership >= 0 && p.ownership < 10 && pts/n >= 4)
        add(pts, pts.toFixed(2) + " xPts; " + p.ownership.toFixed(1) + "% owned", futureRange);
      if (category === "budget" && finiteValue(p.price) && p.price > 0 && p.price <= (p.position === "Goalkeeper" || p.position === "Defender" ? 5 : 6.5) && pts/n >= 3)
        add(pts/p.price, (pts/p.price).toFixed(2) + " xPts/£m; " + (mins/n).toFixed(1) + " xMins/GW", futureRange);
    } else if (category === "defensive") {
      if (!consecutive(last5,5)) continue;
      const s = periodStats(p,checked,5);
      if (s.appearances !== null && s.appearances >= 3 && s.defconPct !== null && s.defconPct >= 60)
        add(s.defconPct, s.successes + "/" + s.appearances + " qualifying appearances (" + s.defconPct.toFixed(1) + "%)",roundRange(last5));
    } else {
      if (!history3) continue;
      const s = periodStats(p,checked,3);
      if (s.minutes === null) continue;
      if (category === "sleeping" && s.minutes >= 180 && s.xg !== null && s.goals !== null && s.xg-s.goals >= 1)
        add(s.xg-s.goals,(s.xg-s.goals).toFixed(2) + " xG above goals; " + s.minutes + " minutes",recentRange);
      if (category === "creative" && s.minutes >= 180 && s.xa !== null && s.assists !== null && s.xa-s.assists >= 0.75)
        add(s.xa-s.assists,(s.xa-s.assists).toFixed(2) + " xA above assists; " + s.minutes + " minutes",recentRange);
      if (category !== "emerging" && category !== "rotation") continue;
      const prev = history6 ? periodStats(p,prev3,3).minutes : null;
      const current = s.minutes/3, previous = prev === null ? null : prev/3;
      const changeRange = roundRange(prev3) + " → " + recentRange;
      if (category === "emerging" && s.starts !== null && s.starts >= 2 && current >= 60 && previous !== null && current-previous >= 20)
        add(current-previous, s.starts + " starts; average minutes up " + (current-previous).toFixed(1),changeRange);
      if (category === "rotation") {
        const next = ready && n ? row?.weeks[future[0]]?.minutes : null;
        const declines: {delta:number, message:string, window:string}[] = [];
        if (previous !== null && previous >= 60 && previous-current >= 20)
          declines.push({delta:previous-current,message:"Observed average minutes fell from " + previous.toFixed(1) + " to " + current.toFixed(1),window:changeRange});
        if (current >= 60 && finiteValue(next) && current-next >= 20)
          declines.push({delta:current-next,message:"Next xMins " + next.toFixed(1) + " vs observed " + current.toFixed(1),window:recentRange+" → GW"+future[0]});
        const drop = declines.sort((a,b)=>b.delta-a.delta)[0];
        if (drop) add(drop.delta,drop.message,drop.window);
      }
    }
  }
  return result.sort((a,b)=>b.score-a.score || a.player.id-b.player.id).slice(0,6);
}
