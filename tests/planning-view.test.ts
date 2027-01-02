import { describe, expect, it } from "vitest";
import { planningView, budgetFromSales, estimatedSales, restrictWindow, parseBudget10 } from "../lib/planning-view";
import type { DatasetView, ProjectionView } from "../lib/types";
const data: DatasetView = { season: "s", updatedAt: "season-1", nextGameweek: 37, snapshotGameweek: 36,
  completedGameweeks: [], deadline: "cutoff", players: [{ id: 2, name: "Namesake", team: "A", position: "Goalkeeper", price: 5.5 },
    { id: 3, name: "Namesake", team: "B", position: "Goalkeeper", price: 5.0 }] as DatasetView["players"] };
const projections: ProjectionView = { updatedAt: "forecast-1", gameweeks: [38, 37, 39], rows: [
  { id: 3, weeks: { 37: { points: 0, minutes: 0 }, 38: { points: 5, minutes: null } } },
] };
describe("Planning production inputs", () => {
  it("A17 joins by ID, preserves zero and missing, and clamps at season end", () => {
    const view = planningView(data, projections, null);
    expect(view.input.gw).toEqual([37, 38]);
    expect(view.input.players.map(p => [p.id, p.price10, p.points, p.minutes])).toEqual([
      [2, 55, [null, null], [null, null]], [3, 50, [0, 5], [0, null]],
    ]);
    expect(planningView(data, { ...projections, gameweeks: [38] }, null).input.gw).toEqual([]);
  });
  it("A19 keeps receipts absent, estimates only in a copy and revises on changes", () => {
    const team = { ids: [2], sell10: { 2: null }, bank10: 4, ft: 0, financeGW: 37, revision: 1 };
    const view = planningView(data, projections, team);
    expect(view.input.players[0].sell10).toBeNull();
    expect(budgetFromSales(view)).toBeNull();
    expect(estimatedSales(view.input).players[0].sell10).toBe(55);
    expect(view.input.players[0].sell10).toBeNull();
    expect(restrictWindow(view.input, 1).players[1].points).toEqual([0]);
    expect(planningView(data, projections, { ...team, bank10: 5 }).revision).not.toBe(view.revision);
  });
  it("A19 invalidates superseded payloads even when source timestamps tie", () => {
    const first = planningView({ ...data, revision: "observed-1" }, { ...projections, revision: "forecast-1" }, null);
    const sameInstant = planningView({ ...data, revision: "observed-2" }, { ...projections, revision: "forecast-2" }, null);
    expect(first.revision).not.toBe(sameInstant.revision);
    expect(sameInstant.forecastRevision).toBe("forecast-2");
  });
  it("A21 accepts one decimal in editable money and refuses invalid drafts", () => {
    expect(["0.1", "75.4", "999.9", "106"].map(parseBudget10)).toEqual([1, 754, 9999, 1060]);
    expect(["", "0", "1.01", "1e2", "-5", "1000"].every(s => Number.isNaN(parseBudget10(s)))).toBe(true);
  });
});
