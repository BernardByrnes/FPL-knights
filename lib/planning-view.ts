import type { DatasetView, ProjectionView, Player } from "./types";
import { completeCell, fit, legalRoster, type PlanInput, type PlanningPlayer } from "./planning-lineup";

export interface PlannerTeam {
  ids: number[];
  sell10: Record<number, number | null>;
  bank10: number | null;
  ft: number | null;
  financeGW: number | null;
  revision: number | string;
  preview?: boolean;
}
export interface PlannerData {
  input: PlanInput;
  roster: PlanningPlayer[];
  players: Map<number, Player>;
  revision: string;
  forecastRevision: string;
}
export function marketPrice10(price: number | null): number | null {
  if (price === null || !Number.isFinite(price) || price <= 0) return null;
  const tenths = Math.round(price * 10);
  return Number.isSafeInteger(tenths) && Math.abs(tenths - price * 10) < 1e-7 ? tenths : null;
}
export function forecastWindow(data: DatasetView, projection: ProjectionView | null): number[] {
  const start = data.nextGameweek;
  if (start === null || !Number.isInteger(start) || start < 1 || start > 38 || !projection) return [];
  const offered = new Set(projection.gameweeks);
  const weeks: number[] = [];
  for (let g = start; g < start + 5 && g <= 38 && offered.has(g); g++) weeks.push(g);
  return weeks;
}
const numeric = (v: number | null | undefined) => v != null && Number.isFinite(v) ? v : null;
export function planningView(
  data: DatasetView & { revision?: string },
  projection: (ProjectionView & { revision?: string }) | null,
  team: PlannerTeam | null,
): PlannerData {
  const gw = forecastWindow(data, projection);
  const rows = new Map(projection?.rows.map(row => [row.id, row]));
  const players = new Map(data.players.map(p => [p.id, p]));
  const normalized = data.players.map(p => {
    const row = rows.get(p.id);
    return { id: p.id, team: p.team, position: p.position, status: p.status, chanceNext: p.chanceNext,
      price10: marketPrice10(p.price), sell10: team?.sell10[p.id] ?? null,
      points: gw.map(g => numeric(row?.weeks[g]?.points)),
      minutes: gw.map(g => numeric(row?.weeks[g]?.minutes)),
    };
  });
  const owned = team?.ids.slice() ?? [];
  const byId = new Map(normalized.map(p => [p.id, p]));
  const roster = owned.flatMap(id => byId.has(id) ? [byId.get(id)!] : []);
  const forecastRevision = projection?.revision ?? projection?.updatedAt ?? "";
  // This revision is ephemeral and never logged or sent to a server.
  const revision = JSON.stringify([data.season, data.nextGameweek, data.revision ?? data.updatedAt, data.updatedAt, data.deadline, forecastRevision, projection?.updatedAt, gw,
    team?.revision, owned, team?.bank10, team?.ft, team?.financeGW, team?.preview, roster.map(p => p.sell10)]);
  return { input: { season: data.season, gw, players: normalized, owned, bank10: team?.bank10,
    ft: team?.ft, financeGW: team?.financeGW }, roster, players, revision, forecastRevision };
}
export function restrictWindow(input: PlanInput, count: number): PlanInput {
  return { ...input, gw: input.gw.slice(0, count), players: input.players.map(p => ({
    ...p, points: p.points.slice(0, count), minutes: p.minutes.slice(0, count),
  })) };
}
export function namedLineupIssue(view: PlannerData, wk: number): string {
  const names = (ps: PlanningPlayer[]) => ps.map(p => {
    const row = view.players.get(p.id);
    return row ? row.name + " (" + row.team + ")" : "Player #" + p.id;
  }).join(", ");
  if (!legalRoster(view.roster)) {
    const unknown = view.input.owned?.filter(id => !view.players.has(id)) ?? [];
    return unknown.length ? "No forecast for unavailable squad IDs: " + unknown.join(", ") + ". Edit the squad."
      : "A legal 15-player squad with the correct positions and club limits is required.";
  }
  const missing = view.roster.filter(p => !completeCell(p, wk));
  if (missing.length) return "Missing projected points or minutes: " + names(missing) + ". A verified zero is kept as data.";
  const unavailable = view.roster.filter(p => !fit(p, wk));
  return "No complete fit XI." + (unavailable.length ? " Unavailable: " + names(unavailable) + "." : "");
}
export function cashConfirmed(input: PlanInput): boolean {
  return input.gw.length > 0 && input.financeGW === input.gw[0] &&
    Number.isInteger(input.bank10) && input.bank10! >= 0 && input.bank10! <= 9999;
}
export function transferFundsConfirmed(input: PlanInput): boolean {
  return cashConfirmed(input) && Number.isInteger(input.ft) && input.ft! >= 0 && input.ft! <= 5;
}
export function salesConfirmed(view: PlannerData): boolean {
  return legalRoster(view.roster) && view.roster.every(p => Number.isSafeInteger(p.sell10) && p.sell10! > 0 &&
    p.price10 !== null && p.sell10! <= p.price10);
}
export function budgetFromSales(view: PlannerData): number | null {
  if (!cashConfirmed(view.input) || !salesConfirmed(view)) return null;
  const total = view.roster.reduce((n, p) => n + p.sell10!, view.input.bank10!);
  return total > 0 && total <= 9999 ? total : null;
}
export function estimatedSales(input: PlanInput): PlanInput {
  const owned = new Set(input.owned);
  return { ...input, players: input.players.map(p => owned.has(p.id) ? { ...p, sell10: p.price10 } : p) };
}
export function parseBank10(raw: string): number {
  const v = raw.trim();
  if (!/^[0-9]{1,3}(?:\.[0-9])?$/.test(v)) return NaN;
  const cents = Math.round(Number(v) * 10);
  return cents >= 0 && cents <= 9999 ? cents : NaN;
}
export function parseBudget10(raw: string): number {
  const value = parseBank10(raw);
  return value > 0 ? value : NaN;
}
