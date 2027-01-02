import { describe, expect, it } from "vitest";
import { changeRoster, inspectDraft, openDraft, revokeFinance } from "../lib/team-editor-draft";
import { confirmedFinance } from "../lib/team";
import type { TeamRow } from "../lib/local-store";

const positions = ["Goalkeeper", "Defender", "Midfielder", "Forward"];
const players = Array.from({ length: 16 }, (_, i) => ({
  id: i + 1, team: "C" + i % 5, position: positions[i < 2 ? 0 : i < 7 ? 1 : i < 12 ? 2 : 3], price: 5.2,
}));
const ids = players.slice(0, 15).map(p => p.id);
const saved: TeamRow = {
  ids, bank10: 16, ft: 2, sell10: Object.fromEntries(ids.map(id => [id, 50])),
  financeGW: 20, financeAt: 100, season: "2026-2027", schemaVersion: 1, revision: 12, savedAt: 100,
};
describe("My Team controlled drafts", () => {
  it("preserves the revision and ID order without copying metadata into the submitted value", () => {
    const draft = openDraft(saved), result = inspectDraft(draft, players);
    expect(draft.expectedRevision).toBe(12);
    expect(draft.ids).not.toBe(saved.ids);
    expect(draft.bank).toBe("1.6");
    expect(result).toMatchObject({ valid: true, complete: true });
    expect(confirmedFinance(result.value, players, 20)).toBe(true);
    expect(confirmedFinance(result.value, players, 21)).toBe(false);
    expect(Object.keys(result.value).sort()).toEqual(["bank10", "financeAt", "financeGW", "ft", "ids", "sell10"]);
  });
  it("does not estimate omitted finance and reports bad money independently of formation", () => {
    const emptyFinance = inspectDraft(changeRoster(openDraft(null), ids), players);
    expect(emptyFinance).toMatchObject({ valid: true, complete: false, value: { bank10: null, ft: null, sell10: {} } });
    const invalid = inspectDraft({ ...openDraft(saved), ids: ids.slice(0, -1), bank: "5.55", ft: "7", sales: { 1: "5.3", 2: "0", 3: "4.0" } }, players);
    expect(invalid.fields).toMatchObject({ bank: expect.any(String), ft: expect.any(String), 1: expect.any(String), 2: expect.any(String) });
    expect(invalid.value.sell10).toEqual({ 3: 40 });
    expect(invalid.errors).toContain("Select exactly 15 players.");
    expect(invalid.valid).toBe(false);
  });
  it("manual swap retains only continuing receipts and revokes confirmation; imported squad clears every field", () => {
    const draft = openDraft(saved), swapped = [...ids.slice(0,-1), 16];
    const next = changeRoster(draft, swapped);
    expect(next).toMatchObject({ ids: swapped, bank: "1.6", ft: "2", financeGW: null, financeAt: null, expectedRevision: 12 });
    expect(next.sales[15]).toBeUndefined();
    expect(next.sales[16]).toBeUndefined();
    expect(next.sales[1]).toBe("5.0");
    expect(changeRoster(draft, swapped, true)).toMatchObject({ ids: swapped, bank: "", ft: "", sales: {}, financeGW: null, financeAt: null, expectedRevision: 12 });
  });
  it("blocks stale sale prices after refresh, and preserves underlying draft values when reconfirming", () => {
    const draft = openDraft(saved);
    const newer = [{ ...players[0], price: 4.9 }, ...players.slice(1)];
    expect(inspectDraft(draft, newer).fields[1]).toMatch(/higher than the current market price/);
    expect(confirmedFinance(inspectDraft(draft, players).value, newer, 20)).toBe(false);
    expect(revokeFinance(draft)).toMatchObject({ bank: "1.6", ft: "2", financeGW: null, financeAt: null });
  });
});
