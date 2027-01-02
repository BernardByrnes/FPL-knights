/** One representation of scheduled fixtures for the planner, player surfaces and recommendations. */
export type FixtureMode = "overall" | "attack" | "defence";
type Coverage = "complete" | "unknown";
type Probabilities = { toScore?: number | null; cleanSheet?: number | null };
type FixtureInput = { gw: number; home: string; away: string; matchId?: string };
type ChanceInput = Probabilities & { gw: number; team: string; opponent: string; atHome: boolean; matchId?: string };
export type FixtureSource = {
  fixtures?: readonly FixtureInput[];
  teamChances?: readonly ChanceInput[];
  fixtureCoverage?: Readonly<Record<number, Coverage>>;
};
export type ClubMatch = {
  matchId?: string; gw: number; opponent: string; atHome: boolean;
  toScore: number | null; cleanSheet: number | null;
};
export type ClubWeek = {
  gw: number; team: string; state: "scheduled" | "blank" | "unknown"; coverage: Coverage; matches: ClubMatch[];
};

function probability(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}
export function ease(match: Probabilities | null | undefined, mode: FixtureMode = "overall"): number | null {
  const attack = probability(match?.toScore);
  const defence = probability(match?.cleanSheet);
  if (mode === "attack") return attack;
  if (mode === "defence") return defence;
  return attack !== null && defence !== null ? (attack + defence) / 2 : null;
}
export function grade(p: number | null | undefined): 1 | 2 | 3 | 4 | 5 | null {
  if (probability(p) === null || p == null) return null;
  return p >= 0.8 ? 1 : p >= 0.6 ? 2 : p >= 0.4 ? 3 : p >= 0.2 ? 4 : 5;
}
/** Positive = easier later. The fifth week does not enter either mean. */
export function swing(values: readonly (number | null | undefined)[]): number | null {
  const [a, b, c, d] = [0, 1, 2, 3].map(i => probability(values[i]));
  if (a == null || b == null || c == null || d == null) return null;
  return (c + d) / 2 - (a + b) / 2;
}
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const validGw = (gw: number) => Number.isInteger(gw) && gw >= 1 && gw <= 38;

export function fixtureWeek(data: FixtureSource, team: string, gw: number): ClubWeek {
  const coverage = validGw(gw) && data.fixtureCoverage?.[gw] === "complete" ? "complete" : "unknown";
  const rows = (data.fixtures ?? []).filter(f => validGw(gw) && f.gw === gw && f.home !== f.away && (f.home === team || f.away === team));
  const chances = (data.teamChances ?? []).filter(c => c.gw === gw && c.team === team);
  const matches = rows.map(f => {
    const atHome = f.home === team;
    const opponent = atHome ? f.away : f.home;
    // v2 IDs are opaque. v1 rows may join on their unique directed fixture only.
    const candidates = chances.filter(c => c.atHome === atHome && c.opponent === opponent && c.matchId === f.matchId);
    const unique = f.matchId != null || rows.filter(r => r.home === f.home && r.away === f.away).length === 1;
    const model = unique && candidates.length === 1 ? candidates[0] : undefined;
    return {
      gw, matchId: f.matchId, opponent, atHome,
      toScore: probability(model?.toScore), cleanSheet: probability(model?.cleanSheet),
    };
  }).sort((a, b) => compare(a.matchId ?? "", b.matchId ?? "") ||
    compare(a.opponent, b.opponent) || Number(b.atHome) - Number(a.atHome));
  return { gw, team, coverage, state: matches.length ? "scheduled" : coverage === "complete" ? "blank" : "unknown", matches };
}

export function fixtureLabel(data: FixtureSource, team: string, gw: number): string {
  const week = fixtureWeek(data, team, gw);
  return week.state === "scheduled" ? week.matches.map(m => m.opponent + (m.atHome ? " (H)" : " (A)")).join(" · ")
    : week.state === "blank" ? "Blank" : "Unknown";
}
export function weekEase(week: ClubWeek, mode: FixtureMode = "overall"): number | null {
  if (week.coverage !== "complete" || !week.matches.length) return null;
  let sum = 0;
  for (const match of week.matches) {
    const value = ease(match, mode);
    if (value === null) return null;
    sum += value;
  }
  return sum / week.matches.length;
}
export function clubSwing(data: FixtureSource & { nextGameweek: number | null }, team: string): number | null {
  const first = data.nextGameweek;
  if (first == null || !validGw(first) || first + 3 > 38) return null;
  return swing([0, 1, 2, 3].map(offset => weekEase(fixtureWeek(data, team, first + offset))));
}
export function rankSwings<T extends { team: string; delta: number | null }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.delta === null || b.delta === null) return (a.delta === null ? 1 : 0) - (b.delta === null ? 1 : 0) || compare(a.team, b.team);
    return b.delta - a.delta || compare(a.team, b.team);
  });
}
