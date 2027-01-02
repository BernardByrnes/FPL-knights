import type { Player, Week } from "./types";

/** Additional observed fields are optional for snapshots written by the v1 producer. */
type ObservedWeek = Week & Partial<{
  goals: number | null; assists: number | null; starts: number | null;
  cleanSheets: number | null; defensive: number | null; matchCount: number | null;
  venue: string | null; shots: number | null; positionAtMatch: string | null;
}>;
type PeriodPlayer = Pick<Player, "position" | "price"> & { weeks: readonly ObservedWeek[] };
type SumField = "points"|"minutes"|"goals"|"assists"|"starts"|"cleanSheets"|"defensive"|"xg"|"xa";
export const finiteValue = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
function ratio(a: number | null, b: number | null, multiplier = 1) {
  return a !== null && b !== null && b > 0 ? a * multiplier / b : null;
}
function defensiveTarget(role: string | null | undefined) {
  switch (role?.trim().toLowerCase()) {
    case "defender": case "def": return 10;
    case "midfielder": case "mid": case "forward": case "fwd": return 12;
    default: return null;
  }
}
/** Checked calendar GWs, not the player's most recent appearances. Null means missing, not zero. */
export function periodStats(player: PeriodPlayer, completedGameweeks: readonly number[], n: number) {
  const gameweeks = Number.isInteger(n) && n > 0 ? completedGameweeks.slice(-n) : [];
  const byGw = new Map(player.weeks.map(week => [week.gw, week]));
  const weeks = gameweeks.map(gw => byGw.get(gw));
  const knownWeeks = weeks.filter((w): w is ObservedWeek => w !== undefined);
  const complete = gameweeks.length > 0 && knownWeeks.length === gameweeks.length;
  const sum = (key: SumField) => {
    if (!complete || knownWeeks.some(w => !finiteValue(w[key]))) return null;
    return knownWeeks.reduce((total, w) => total + (w[key] as number), 0);
  };
  const points = sum("points"), minutes = sum("minutes"), starts = sum("starts");
  const goals = sum("goals"), assists = sum("assists"), xg = sum("xg"), xa = sum("xa");
  const xgi = xg !== null && xa !== null ? xg + xa : null;
  const played = knownWeeks.filter(w => finiteValue(w.minutes) && w.minutes > 0);
  const singles = minutes !== null && played.every(w => w.matchCount === 1);
  const appearances = singles ? played.length : null;
  // Starts are verified observations, not inferred from positive recorded minutes.
  const startsKnown = singles && starts !== null && knownWeeks.every(w => w.starts === 0 || (w.starts === 1 && w.matchCount === 1));
  const started = knownWeeks.filter(w => w.starts === 1);
  const startPoints = startsKnown && started.every(w => finiteValue(w.points)) ? started.reduce((a, w) => a + w.points!, 0) : null;
  const sixties = singles ? played.filter(w => w.minutes! >= 60).length : null;
  const defconKnown = singles && played.every(w => finiteValue(w.defensive) && defensiveTarget(w.positionAtMatch ?? player.position) !== null);
  const successes = defconKnown
    ? played.filter(w => w.defensive! >= defensiveTarget(w.positionAtMatch ?? player.position)!).length : null;
  const venuesKnown = singles && played.every(w => w.venue === "H" || w.venue === "A");
  const venue = (where: "H"|"A") => {
    const matches = played.filter(w => w.venue === where);
    const count = venuesKnown ? matches.length : null;
    const total = venuesKnown && matches.every(w => finiteValue(w.points)) ? matches.reduce((a, w) => a + w.points!, 0) : null;
    return { count, ppg: ratio(total, count) };
  };
  const home = venue("H"), away = venue("A");
  const shots = singles && goals !== null && knownWeeks.every(w => (w.minutes === 0 && w.goals === 0)
    || (finiteValue(w.shots) && w.shots >= 0 && finiteValue(w.goals) && w.goals <= w.shots))
    ? knownWeeks.reduce((a, w) => a + (w.minutes === 0 && w.goals === 0 ? 0 : w.shots!), 0) : null;
  const reason = !gameweeks.length ? "No checked gameweeks." : !complete ? "A player-week record is missing." :
    !singles ? "Missing minutes or an unverified per-match split." : "A required observation or a positive denominator is missing.";
  return { gameweeks, knownRounds: knownWeeks.length, roundCount: gameweeks.length, complete, reason,
    points, minutes, goals, assists, starts, cleanSheets: sum("cleanSheets"), defensive: sum("defensive"),
    xg, xa, xgi, appearances, startPoints, shots, sixties, successes, homeAppearances: home.count, awayAppearances: away.count,
    xg90: ratio(xg, minutes, 90), xa90: ratio(xa, minutes, 90), xgi90: ratio(xgi, minutes, 90), per90: ratio(points, minutes, 90),
    value: ratio(points, player.price), ppg: ratio(points, appearances), minutesPerAppearance: ratio(minutes, appearances),
    pointsPerStart: ratio(startPoints, startsKnown ? starts : null), sixtyPct: ratio(sixties, appearances, 100),
    defconPct: ratio(successes, appearances, 100), conversionPct: ratio(goals, shots, 100),
    homePpg: home.ppg, awayPpg: away.ppg,
  };
}
export type PeriodStats = ReturnType<typeof periodStats>;
