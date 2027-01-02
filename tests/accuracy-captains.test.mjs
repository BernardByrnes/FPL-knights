import { expect, test } from "vitest";
import { base, invoke, scratch, status, success, winner } from "./history-support.mjs";

test("A24.selectors: exact dated home XI and production captain ranks are captured before cutoff",async()=>scratch(async dir=>{
  const run=await invoke(dir,{syntheticFixtures:true});
  success(run);expect(status(run)).toBe("captured");
  const proof=await winner(dir);
  const {capture}=proof;
  // Fixture has tied xPts=3 and xMins=70 only for legal synthetic candidates, all status a.
  // The independent captain tie-break is ascending player ID, capped at five.
  const expected=capture.roster.filter(row=>row.points[0]===3&&row.minutes[0]===70).map(row=>row.id).sort((a,b)=>a-b).slice(0,5);
  expect(expected).toHaveLength(5);
  expect(capture.selection.captains).toEqual(expected);
  expect(capture.selection.home).toHaveLength(11);
  expect(capture.selection.home).toContain(capture.selection.homeCaptain);
  expect(capture.selection.defenders).toHaveLength(5);
  expect(proof.committedAt).toBeLessThan(base.deadline);
  expect(capture.sourceRevision).toBe("a".repeat(40));
  expect(capture.seasonRevision).toBe("b".repeat(40));
  const score=await invoke(dir,{score:true,syntheticFixtures:true,now:base.deadline+86_400_000,seasonAt:base.deadline+86_000_000},"score");
  expect(score.code).toBe(0);
  expect(status(score)).toBe("scored");
}),30000);
