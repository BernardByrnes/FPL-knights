/** A half-open 48h admission window. All timestamps are observed UTC epoch milliseconds. */
export const HISTORY_WINDOW_MS = 48 * 60 * 60 * 1000;
export function captureDecision(input: {
  deadline: number; sourceAt: number; observedAt: number; previousAt: number | null;
}): "reject" | "keep" | "write" {
  const { deadline, sourceAt, observedAt, previousAt } = input;
  const time = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  if (!time(deadline) || !time(sourceAt) || !time(observedAt) ||
      (previousAt !== null && (!time(previousAt) || previousAt > observedAt)) ||
      observedAt >= deadline || deadline - observedAt > HISTORY_WINDOW_MS ||
      sourceAt > observedAt || observedAt - sourceAt > HISTORY_WINDOW_MS) return "reject";
  return previousAt === null || sourceAt > previousAt ? "write" : "keep";
}

export const HISTORY_MODEL = "fk1-points-minutes-v1";
export const HISTORY_SELECTOR = "fk1-origin-picks-v1";
export const ORIGIN_ROLES = ["Goalkeeper", "Defender", "Midfielder", "Forward"] as const;
export type OriginRole = typeof ORIGIN_ROLES[number];
export type Capture = {
  schema: 1; season: string; originGW: number; targets: number[]; deadline: number;
  seasonAt: number; sourceAt: number; seasonRevision: string; sourceRevision: string;
  model: string; selector: string;
  roster: { id: number; position: OriginRole; points: (number|null)[]; minutes: (number|null)[] }[];
  fixtures: { gw: number; matchId: string; home: string; away: string; homeP: number|null; awayP: number|null }[];
  selection: { home: number[]|null; homeCaptain: number|null; captains: number[]|null; defenders: number[]|null };
  coverage: { players: number; matched: number; unknownFixtures: number[]; missing: string[] };
};
