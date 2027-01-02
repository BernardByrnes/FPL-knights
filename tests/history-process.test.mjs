import {test,expect} from "vitest";
import {base,invoke,scratch,winner,contents,status,filesDigest,success} from "./history-support.mjs";
test("A05.disabled: no configured store makes no network call",async()=>{
  const r=await invoke("");expect(r.code).toBe(0);expect(status(r)).toBe("disabled");expect(r.events).toEqual([]);
});
test("A05.race: cold CLI processes, identical + different revisions, equal-time quarantine, corrected cutoff",async()=>scratch(async dir=>{
  const sha=await filesDigest();
  const both=await Promise.all([invoke(dir),invoke(dir)]);both.forEach(r=>success(r));
  expect(both.map(status).sort()).toEqual(["captured","existing"]);expect((await contents(dir)).filter(n=>n.endsWith(".proof.json"))).toHaveLength(1);
  const v1=await winner(dir);expect(v1.capture.selection.home).toHaveLength(11);
  const newTime=base.sourceAt+60000;
  const pair=await Promise.all([invoke(dir,{sourceAt:newTime,revision:"c".repeat(40)}),invoke(dir,{sourceAt:newTime+60000,revision:"d".repeat(40)})]);pair.forEach(r=>success(r));
  expect((await winner(dir)).capture.sourceRevision).toBe("d".repeat(40));
  const conflict=await invoke(dir,{sourceAt:newTime+60000,revision:"d".repeat(40),points:9});success(conflict);
  expect(status(conflict)).toBe("conflict-quarantined");expect((await contents(dir)).some(n=>n.startsWith("conflict-"))).toBe(true);
  expect((await winner(dir)).capture.roster.some(r=>r.points[0]===9)).toBe(false);
  // Only a previously witnessed version before both cutoffs can win; moving later cannot reopen.
  const earlier=await invoke(dir,{deadline:base.now});success(earlier,false);expect(status(earlier)).toBe("closed-or-stale");expect(await winner(dir)).toBeNull();
  const moved=await invoke(dir,{deadline:base.deadline+3600000});success(moved,false);expect(status(moved)).toBe("closed-or-stale");expect(await winner(dir)).toBeNull();
  expect(await filesDigest()).toBe(sha);
}),80000);
test("A05.faults: partial publication and lost ACK preserve previous/one logical version",async()=>scratch(async dir=>{
  const first=await invoke(dir);success(first);const start=(await winner(dir)).digest;
  const update={sourceAt:base.sourceAt+300000,revision:"e".repeat(40)};
  const failed=await invoke(dir,{...update,fault:"before-proof"});expect(failed.events).toContain("injected-enospc");expect(failed.code).toBe(1);
  expect((await winner(dir)).digest).toBe(start);
  const lost=await invoke(dir,{...update,fault:"lost-ack"});expect(lost.events).toContain("durable-no-ack");expect(lost.code).toBe(83);
  const committed=(await winner(dir)).digest;expect(committed).not.toBe(start);
  const retry=await invoke(dir,update);success(retry);expect(status(retry)).toBe("existing");
  expect((await contents(dir)).filter(n=>n.endsWith(".proof.json"))).toHaveLength(2);expect((await winner(dir)).digest).toBe(committed);
}),80000);
test("A05.cancel + cutoff: process killed before rename has no scoreable record; late external reply rejected",async()=>scratch(async dir=>{
  const cancellation=await invoke(dir,{fault:"before-capture"},"capture",(e,p)=>{if(e==="ready-to-cancel")p.kill("SIGKILL")});
  expect(cancellation.events).toContain("ready-to-cancel");expect(await winner(dir)).toBeNull();
  const late=await invoke(dir,{delayed:true},"capture",(e,p)=>{if(e==="awaiting-release")p.send("release")});success(late);
  expect(late.events).toContain("awaiting-release");expect(status(late)).toBe("closed-or-stale");expect(await winner(dir)).toBeNull();
}),60000);
