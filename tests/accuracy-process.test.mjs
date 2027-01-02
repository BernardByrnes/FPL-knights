import {join} from "node:path";
import {readFile} from "node:fs/promises";
import {test,expect} from "vitest";
import {validSummary} from "../lib/accuracy-summary.mjs";
import {base,invoke,scratch,status,success} from "./history-support.mjs";
test("A24.cli: capture, close, checked score, correct, failed publication, deterministic cold replay",async()=>scratch(async dir=>{
  const captured=await invoke(dir);success(captured);
  const params={score:true,now:base.deadline+86400000,seasonAt:base.deadline+86000000};
  async function score(args){const r=await invoke(dir,args,"score");expect(r.code).toBe(0);expect(r.events).toEqual(["season"]);return r}
  const initial=await score(params);expect(status(initial)).toBe("scored");
  const path=join(dir,"summary.json"),before=await readFile(path,"utf8"),summary=JSON.parse(before);
  expect(validSummary(summary,"2026-2027",params.now)).toBe(true);expect(summary.rounds.find(r=>r.gw===20)?.status).toBe("checked");
  expect(summary.cohorts[0].metrics.some(r=>r.scored>0)).toBe(true);
  expect(before).not.toMatch(/"roster"|"players"|"xi"|"teamId"|"sourceUrl"|"captains"|"ids"/);
  await score(params);expect(await readFile(path,"utf8")).toBe(before);
  const corrected={...params,correction:4,seasonAt:params.seasonAt+1};
  const failed=await invoke(dir,{...corrected,fault:"before-summary"},"score");expect(failed.events).toContain("injected-summary");expect(failed.code).toBe(1);expect(await readFile(path,"utf8")).toBe(before);
  const bad=await invoke(dir,{...params,correction:7},"score");expect(bad.code).toBe(1);expect(await readFile(path,"utf8")).toBe(before);
  await score(corrected);const after=JSON.parse(await readFile(path,"utf8"));
  expect(after.inputDigest).toBe(summary.inputDigest);expect(after.outcomeDigest).not.toBe(summary.outcomeDigest);expect(after.cohorts[0].metrics.find(r=>r.lead===1&&r.role==="All"&&r.metric==="points").scored).toBe(summary.cohorts[0].metrics.find(r=>r.lead===1&&r.role==="All"&&r.metric==="points").scored);
}),80000);
