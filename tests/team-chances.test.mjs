import { expect, test } from "vitest";
import { estimateTeamChances } from "../scripts/team-chances.mjs";

const history = Array.from({ length: 3 }, () => ({
 home: "ARS", away: "BRE", homeXg: 2, awayXg: 0.5,
}));
const fixture = { gw: 14, home: "ARS", away: "BRE" };

test("gives each opponent complementary scoring and clean-sheet chances", () => {
 const [home, away] = estimateTeamChances(history, [fixture]);
 expect(home).toMatchObject({ gw: 14, team: "ARS", opponent: "BRE", atHome: true });
 expect(away).toMatchObject({ gw: 14, team: "BRE", opponent: "ARS", atHome: false });
 expect(home.toScore).toBeGreaterThan(away.toScore);
 expect(home.cleanSheet).toBeCloseTo(1 - away.toScore);
 expect(away.cleanSheet).toBeCloseTo(1 - home.toScore);
});

test("omits estimates when venue data is insufficient", () => {
 const missing = { home: "ARS", away: "BRE", homeXg: null, awayXg: 0.5 };
 expect(estimateTeamChances([history[0], history[1], missing], [fixture])).toEqual([]);
 expect(estimateTeamChances(history, [{ ...fixture, home: "LEE" }])).toEqual([]);
});
