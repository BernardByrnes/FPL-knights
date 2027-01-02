import { describe, expect, it } from "vitest";
import { clubSwing, ease, fixtureLabel, fixtureWeek, grade, rankSwings, swing, weekEase } from "../lib/fixtures";
import type { FixtureSource } from "../lib/fixtures";

const doubles: FixtureSource = {
  fixtureCoverage: { 18: "complete", 19: "unknown", 20: "complete" },
  fixtures: [
    { gw: 18, matchId: "b", home: "BHA", away: "ARS" },
    { gw: 18, matchId: "a", home: "ARS", away: "CHE" },
    { gw: 19, matchId: "c", home: "ARS", away: "AVL" },
    { gw: 20, matchId: "d", home: "NEW", away: "MCI" },
  ],
  teamChances: [
    { gw: 18, matchId: "a", team: "ARS", opponent: "CHE", atHome: true, toScore: 0.8, cleanSheet: 0.8 },
    { gw: 18, matchId: "b", team: "ARS", opponent: "BHA", atHome: false, toScore: 0.2, cleanSheet: 0.2 },
    { gw: 19, matchId: "c", team: "ARS", opponent: "AVL", atHome: true, toScore: 1, cleanSheet: 0 },
  ],
};

describe("fixture difficulty model", () => {
  it("grades unrounded boundaries and rejects invalid probabilities", () => {
    expect([0, 0.19999, 0.2, 0.39999, 0.4, 0.59999, 0.6, 0.79999, 0.8, 1].map(grade))
      .toEqual([5, 5, 4, 4, 3, 3, 2, 2, 1, 1]);
    expect([NaN, Infinity, -0.01, 1.01, null, undefined].map(grade)).toEqual(Array(6).fill(null));
  });
  it("inverts attack and defence; missing estimates do not become zero", () => {
    const a = { toScore: 0.8, cleanSheet: 0.2 }, b = { toScore: 0.2, cleanSheet: 0.8 };
    expect([ease(a, "attack"), ease(b, "attack")]).toEqual([0.8, 0.2]);
    expect([ease(a, "defence"), ease(b, "defence")]).toEqual([0.2, 0.8]);
    expect([ease(a), ease(b)]).toEqual([0.5, 0.5]);
    expect(ease({ toScore: 0, cleanSheet: null })).toBeNull();
    expect(ease({ toScore: 0, cleanSheet: null }, "attack")).toBe(0);
    expect(ease({ toScore: 1, cleanSheet: 1 })).toBe(1);
  });
  it("averages every fixture, independent of feed order", () => {
    const reversed = { ...doubles, fixtures: [...doubles.fixtures!].reverse(), teamChances: [...doubles.teamChances!].reverse() };
    expect(fixtureWeek(doubles, "ARS", 18)).toEqual(fixtureWeek(reversed, "ARS", 18));
    expect(fixtureLabel(reversed, "ARS", 18)).toBe("CHE (H) · BHA (A)");
    expect(weekEase(fixtureWeek(doubles, "ARS", 18))).toBe(0.5);
  });
  it("does not infer the second leg or assign it the first leg's value", () => {
    const missing = { ...doubles, teamChances: doubles.teamChances!.filter(c => c.matchId !== "a") };
    const week = fixtureWeek(missing, "ARS", 18);
    expect(week.matches).toHaveLength(2);
    expect(week.matches[0].toScore).toBeNull();
    for (const mode of ["overall", "attack", "defence"] as const) expect(weekEase(week, mode)).toBeNull();
  });
  it("only labels verified absence Blank; a partial slate retains a known opponent", () => {
    expect(fixtureLabel(doubles, "ARS", 20)).toBe("Blank");
    expect(fixtureLabel(doubles, "CHE", 19)).toBe("Unknown");
    expect(fixtureLabel(doubles, "ARS", 19)).toBe("AVL (H)");
    expect(weekEase(fixtureWeek(doubles, "ARS", 19))).toBeNull();
    expect(weekEase(fixtureWeek(doubles, "ARS", 20))).toBeNull();
    expect(fixtureLabel({}, "ARS", 19)).toBe("Unknown");
    expect(fixtureLabel({ fixtures: doubles.fixtures }, "ARS", 20)).toBe("Unknown");
  });
  it("refuses mismatched IDs and ambiguous rows; allows uniquely joined legacy estimates", () => {
    const fixture = { gw: 18, home: "ARS", away: "CHE" };
    const chance = { gw: 18, team: "ARS", opponent: "CHE", atHome: true, toScore: 0, cleanSheet: 1 };
    const legacy = { fixtures: [fixture], teamChances: [chance] };
    expect(fixtureWeek(legacy, "ARS", 18).matches[0].toScore).toBe(0);
    expect(fixtureWeek({ ...legacy, fixtures: [{ ...fixture, matchId: "a" }] }, "ARS", 18).matches[0].toScore).toBeNull();
    expect(fixtureWeek({ ...legacy, teamChances: [{ ...chance, matchId: "b" }] }, "ARS", 18).matches[0].toScore).toBeNull();
    expect(fixtureWeek({ ...legacy, teamChances: [chance, chance] }, "ARS", 18).matches[0].toScore).toBeNull();
  });
  it("compares two-week means and ignores the fifth round; missing offsets invalidate the swing", () => {
    expect(swing([0.25, 0.25, 0.75, 0.75, 0])).toBe(0.5);
    expect(swing([0.75, 0.75, 0.25, 0.25, 1])).toBe(-0.5);
    for (const values of [[0, 0, NaN, 0], [0, 0, null, 0], [1, 1, 1], [0, 0, 0, 1.1]]) expect(swing(values)).toBeNull();
    expect(swing([0, 0, 0, 0])).toBe(0);
  });
  it("ranks improvement first, unknowns last, and ties by team code, without mutating inputs", () => {
    const rows = [{ team: "TOT", delta: null }, { team: "MCI", delta: 0.5 }, { team: "ARS", delta: 0.5 }, { team: "AVL", delta: -0.5 }, { team: "NEW", delta: null }];
    expect(rankSwings(rows).map(r => r.team)).toEqual(["ARS", "MCI", "AVL", "NEW", "TOT"]);
    expect(rankSwings([...rows].reverse())).toEqual(rankSwings(rows));
    expect(rows[0].team).toBe("TOT");
  });
  it("uses only four checked team-weeks for fixture beneficiaries and end-of-season windows", () => {
    const rounds = [35, 36, 37, 38];
    const data = { nextGameweek: 35, fixtures: rounds.map(gw => ({ gw, home: "ARS", away: "CHE", matchId: String(gw) })),
      fixtureCoverage: Object.fromEntries(rounds.map(gw => [gw, "complete" as const])),
      teamChances: rounds.map((gw, i) => ({ gw, team: "ARS", opponent: "CHE", atHome: true, matchId: String(gw),
        toScore: i < 2 ? 0.25 : 0.75, cleanSheet: i < 2 ? 0.25 : 0.75 })) };
    expect(clubSwing(data, "ARS")).toBe(0.5);
    expect(clubSwing({ ...data, fixtureCoverage: { ...data.fixtureCoverage, 37: "unknown" } }, "ARS")).toBeNull();
    expect(clubSwing({ ...data, nextGameweek: 38 }, "ARS")).toBeNull();
    expect(clubSwing({ ...data, nextGameweek: null }, "ARS")).toBeNull();
  });
});
