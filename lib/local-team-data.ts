/** My Team: IDs preserve identity across refreshes; money is always integer tenths. */
export type TeamData = {
  ids: number[];
  sell10: Record<string, number | null>;
  bank10: number | null;
  ft: number | null;
  financeGW: number | null;
  financeAt: number | null;
};

export type TeamPlayer = { id: number; team: string; position: string; price?: number | null; price10?: number | null };
export const quotas: Readonly<Record<string, number>> = Object.freeze({
  Goalkeeper: 2, Defender: 5, Midfielder: 5, Forward: 3,
});
export const emptyTeam = (): TeamData => ({
  ids: [], sell10: {}, bank10: null, ft: null, financeGW: null, financeAt: null,
});

export function parseMoney10(value: string): number | null {
  const s = value.trim();
  if (!s) return null;
  if (!/^\d{1,3}(?:\.\d)?$/.test(s)) throw new Error("Enter 0 to 999.9 million, with at most one decimal place.");
  const [whole, tenths] = s.split(".");
  return Number(whole) * 10 + Number(tenths || 0);
}
export function market10(p: TeamPlayer | undefined): number | null {
  if (!p) return null;
  const n = p.price10 !== undefined ? p.price10 : p.price == null ? null : Math.round(p.price * 10);
  return n !== null && Number.isSafeInteger(n) && n > 0 ? n : null;
}
export const uniqueIds = (ids: unknown): ids is number[] =>
  Array.isArray(ids) && ids.every(n => Number.isSafeInteger(n) && n > 0) && new Set(ids).size === ids.length;
export function rosterErrors(ids: number[], players: readonly TeamPlayer[]): string[] {
  const errors: string[] = [];
  if (ids.length !== 15) errors.push("Select exactly 15 players.");
  if (!uniqueIds(ids)) errors.push("Player IDs must be unique and available.");
  const byId = new Map(players.map(p => [p.id, p]));
  const roles = new Map<string, number>(), clubs = new Map<string, number>();
  for (const id of ids) {
    const p = byId.get(id);
    if (!p || !Object.hasOwn(quotas, p.position) || !p.team) { errors.push("Repair unavailable player " + id + "."); continue; }
    roles.set(p.position, 1 + (roles.get(p.position) || 0));
    clubs.set(p.team, 1 + (clubs.get(p.team) || 0));
  }
  for (const [pos, n] of Object.entries(quotas))
    if ((roles.get(pos) || 0) !== n) errors.push("Select " + n + " in " + pos + ".");
  for (const [club, n] of clubs) if (n > 3) errors.push("Maximum three players from " + club + ".");
  return errors;
}

export function validateTeam(team: TeamData, players: readonly TeamPlayer[]): string[] {
  const errors = rosterErrors(team.ids, players);
  const byId = new Map(players.map(p => [p.id, p]));
  if (team.bank10 !== null && !(Number.isInteger(team.bank10) && team.bank10 >= 0 && team.bank10 <= 9999)) errors.push("Bank must be 0 to 999.9 million.");
  if (team.ft !== null && !(Number.isInteger(team.ft) && team.ft >= 0 && team.ft <= 5)) errors.push("Remaining free transfers must be 0 to 5.");
  for (const [key, price] of Object.entries(team.sell10)) {
    const id = Number(key), current = market10(byId.get(id));
    if (!team.ids.includes(id) || String(id) !== key) errors.push("Remove sale values for players not selected.");
    else if (price !== null && (!Number.isInteger(price) || price <= 0 || current === null || price > current))
      errors.push("Review actual sale value for player " + id + ": it must be positive and no higher than current market price.");
  }
  return errors;
}
export const confirmedFinance = (team: TeamData, players: readonly TeamPlayer[], targetGW: number) =>
  team.financeGW === targetGW && Number.isSafeInteger(team.financeAt) && (team.financeAt ?? 0) > 0 &&
  team.bank10 !== null && team.ft !== null && team.ids.every(id => team.sell10[id] != null) &&
  validateTeam(team, players).length === 0;

/** Discard sales for replaced players; the user must confirm finances again after roster edits. */
export function replaceIds(team: TeamData, ids: number[]): TeamData {
  return { ...team, ids: [...ids], sell10: Object.fromEntries(ids.filter(id => Object.hasOwn(team.sell10,id)).map(id => [id,team.sell10[id]])), financeGW: null, financeAt: null };
}
