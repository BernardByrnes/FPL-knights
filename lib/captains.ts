import type { Player, ProjectionView } from "./types";
const finiteValue = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
type Availability = { status?: string; chanceNext?: number | null };
export function recommendationEligible(p: Availability): boolean {
  return (p.status === "a" || p.status === "d") && p.chanceNext !== 0;
}
export type CaptainCandidate = Availability & {
  id: number; xPts: number | null; xMins: number | null; ownership?: number | null;
};
/** Next-GW raw xPts before doubling; contextual evidence never alters this rank. */
export function rankCaptains<T extends CaptainCandidate>(pool: readonly T[], differentials = false): T[] {
  return pool.filter(p => recommendationEligible(p) && finiteValue(p.xPts) && finiteValue(p.xMins) && p.xMins > 0 &&
    (!differentials || (finiteValue(p.ownership) && p.ownership >= 0 && p.ownership < 10)))
    .sort((a, b) => b.xPts! - a.xPts! || b.xMins! - a.xMins! || a.id - b.id).slice(0, 5);
}

/** Join by numeric season ID only. No rolling totals or fallback to another week. */
export function nextCaptains(players: readonly Player[], projection: ProjectionView | null, nextGameweek: number | null, differentials=false) {
  if (!projection || nextGameweek === null || projection.gameweeks[0] !== nextGameweek) return [];
  const byId = new Map(players.map(p => [p.id, p]));
  return rankCaptains(projection.rows.flatMap(row => {
    const player = byId.get(row.id), forecast = row.weeks[nextGameweek];
    return player && forecast ? [{ id: player.id, player, status: player.status, chanceNext: player.chanceNext,
      ownership: player.ownership, xPts: forecast.points, xMins: forecast.minutes, points: forecast.points, minutes: forecast.minutes }] : [];
  }), differentials);
}
