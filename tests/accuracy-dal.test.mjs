import { test, expect, afterEach, vi } from "vitest";
import { writeFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { scratch } from "./history-support.mjs";
import { scoreCaptures } from "../lib/accuracy-summary.mjs";

const season="2026-2027", limit=1024*1024, url="https://approved.invalid/report/summary.json";
const safeSummary=()=>scoreCaptures([],{season,updatedAt:new Date(Date.now()-60000).toISOString(),sourceCommit:"a".repeat(40),
  completedGameweeks:[1],players:[],results:[]});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.restoreAllMocks();});
async function reader(remote="") {
  vi.resetModules();vi.stubEnv("FK_ACCURACY_SUMMARY_URL",remote);vi.stubEnv("FK_HISTORY_DIR","");
  return (await import("../lib/accuracy-dal.mjs")).readAccuracySummary;
}
test("A24.DAL.local: missing, bounded validated aggregate only, wrong season/version, corrupt file and symlink",async()=>scratch(async dir=>{
  const read=await reader();const out=join(dir,"summary.json");
  const f=vi.fn(()=>{throw Error("No network expected");});vi.stubGlobal("fetch",f);
  expect(await read(season)).toBeNull();
  vi.stubEnv("FK_HISTORY_DIR",dir);
  expect(await read(season)).toBeNull();
  const valid=safeSummary();
  await writeFile(out,JSON.stringify(valid));
  const view=await read(season);
  expect(view).toEqual({schema:1,season,asOf:valid.asOf,evaluation:valid.evaluation,cohorts:[],rounds:[{gw:1,status:"missed"}]});
  expect(await read("2027-2028")).toBeNull();
  for(const payload of [{...valid,rawArchive:[{privateId:123}]},{...valid,schema:999},{...valid,asOf:Date.now()+1000}]){
    await writeFile(out,JSON.stringify(payload));expect(await read(season)).toBeNull();
  }
  await writeFile(out,"broken");expect(await read(season)).toBeNull();
  await writeFile(out," ".repeat(limit+1));expect(await read(season)).toBeNull();
  const wrong=join(dir,"alias-store");
  await symlink(dir,wrong,process.platform==="win32"?"junction":"dir");
  vi.stubEnv("FK_HISTORY_DIR",wrong);expect(await read(season)).toBeNull();expect(f).not.toHaveBeenCalled();
}));
test("A24.DAL.remote: configured HTTPS, fixed address, no redirects, bounded cached render data",async()=>{
  const read=await reader(url);
  const fetcher=vi.fn(async()=>Response.json(safeSummary()));
  vi.stubGlobal("fetch",fetcher);
  const first=await read(season);expect(first?.rounds).toEqual([{gw:1,status:"missed"}]);
  expect(first).not.toHaveProperty("sourceRevision");
  expect(first).not.toHaveProperty("outcomeDigest");
  expect(first).not.toHaveProperty("inputDigest");
  expect(await read(season)).toEqual(first);expect(fetcher).toHaveBeenCalledTimes(1);
  const [target,options]=fetcher.mock.calls[0];
  expect(target.href).toBe(url);
  expect(options).toMatchObject({method:"GET",credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",signal:expect.any(AbortSignal)});
  const t=Date.now()+300001;vi.spyOn(Date,"now").mockReturnValue(t);
  expect((await read(season))?.asOf).not.toEqual(first.asOf);expect(fetcher).toHaveBeenCalledTimes(2);
});
test("A24.DAL.remote negatives: reject insecure endpoint, redirect, leaked shape, declared and streaming oversize",async()=>{
  const fake=vi.fn();vi.stubGlobal("fetch",fake);
  for(const invalid of ["http://approved.invalid/summary","https://user:secret@approved.invalid/summary",url+"#fragment",":no"]){
    const read=await reader(invalid);expect(await read(season)).toBeNull();
  }
  expect(fake).not.toHaveBeenCalled();
  const read=await reader(url);
  fake.mockImplementationOnce(async()=>Response.redirect("https://other.invalid/report",302));
  expect(await read(season)).toBeNull();
  fake.mockImplementationOnce(async()=>Response.json({...safeSummary(),roster:[1]}));
  expect(await read(season)).toBeNull();
  fake.mockImplementationOnce(async()=>new Response("{}",{headers:{"Content-Length":String(limit+1)}}));
  expect(await read(season)).toBeNull();
  const cancel=vi.fn();
  fake.mockImplementationOnce(async()=>new Response(new ReadableStream({
    start(controller){controller.enqueue(new Uint8Array(limit));controller.enqueue(new Uint8Array(1));},
    cancel,
  })));
  expect(await read(season)).toBeNull();expect(cancel).toHaveBeenCalledOnce();
  expect(fake.mock.calls.map(([target])=>target.href)).toEqual([url,url,url,url]);
});
test("A24.DAL.timeout: call aborts at the real five-second boundary, no retry",async()=>{
  const read=await reader(url);
  const fetcher=vi.fn((_target,{signal})=>new Promise((resolve,reject)=>{
    signal.addEventListener("abort",()=>reject(signal.reason),{once:true});
  }));
  vi.stubGlobal("fetch",fetcher);
  const started=performance.now();
  expect(await read(season)).toBeNull();
  expect(performance.now()-started).toBeGreaterThanOrEqual(4900);
  expect(fetcher).toHaveBeenCalledOnce();
},10000);
