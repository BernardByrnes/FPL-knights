/** T08–T10 production browser harness. Run against a freshly built, isolated candidate. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { plannerFixture } from "./planner-qa-fixture.mjs";
import { checkPlannerJourneys } from "./planner-browser.mjs";

const root = process.cwd();
const guide = process.env.FK_PLANNER_GUIDE;

const evidenceRoot = process.env.FK_QA_DIR ? resolve(process.env.FK_QA_DIR) : await mkdtemp(join(tmpdir(), "fk-planner-evidence-"));
await mkdir(evidenceRoot, {recursive:true});
const now = Date.now(), delay = ms => new Promise(r => setTimeout(r,ms));
const selectedCases = process.argv.slice(2).length ? process.argv.slice(2) : ["normal","missing","injury"];
const bind = server => new Promise((ok, fail) => {
  server.once("error",fail); server.listen(0,"127.0.0.1",() => ok(server.address().port));
});
const close = server => new Promise((ok,fail) => server.close(error => error ? fail(error) : ok()));
const failures = [];
for (const variant of selectedCases) {
  assert.ok(["normal","missing","injury"].includes(variant),"Unexpected planner fixture variant");
  const evidence = join(evidenceRoot, variant);
  await mkdir(evidence,{recursive:false});
  const input = await plannerFixture({guide, root, variant, now});
  const bytes = JSON.stringify(input);
  await writeFile(join(evidence,"inputs.json"),bytes);
  await writeFile(join(evidence,"fixture.json"),JSON.stringify({sha256:createHash("sha256").update(bytes).digest("hex"),
    variant, target:input.target, count:input.season.players.length, fixtureSource:input.fixtureSource}));
  const providerRequests = [];
  const provider = createServer(async (req,res) => {
    try {
      assert.equal(req.url,"/v1/published-picks");
      assert.equal(req.method,"POST");
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1024) throw Error("Unexpected provider request size.");
      }
      const body = JSON.parse(raw);
      assert.deepEqual(Object.keys(body).sort(),["entryId","season","throughGw"]);
      assert.equal(body.entryId,"12345");
      assert.equal(body.season,input.season.season);
      assert.equal(body.throughGw,36);
      providerRequests.push({method:req.method,fields:Object.keys(body).sort(),throughGw:body.throughGw});
      res.setHeader("Content-Type","application/json");
      res.end(JSON.stringify({season:input.season.season,gw:36,ids:input.ids}));
    } catch {
      res.statusCode = 400;
      res.end('{"error":"unexpected_request"}');
    }
  });
  const providerPort = await bind(provider);
  let server, exited, log = "", scratch;
  try {
    const reservation = createServer(), port = await bind(reservation);
    await close(reservation);
    const url = "http://127.0.0.1:" + port;
    scratch = await mkdtemp(join(tmpdir(),"fk-planner-next-"));
    await Promise.all([".next","public","package.json","next.config.ts","tsconfig.json"].map(name =>
      cp(resolve(root,name),join(scratch,name),{recursive:true,filter:src => !src.startsWith(resolve(root,".next/cache"))})));
    await symlink(resolve(root,"node_modules"),join(scratch,"node_modules"),process.platform === "win32" ? "junction" : "dir");
    const seasonPath=join(scratch,"public/data/season.json");
    const updateSeason=season => writeFile(seasonPath,JSON.stringify(season));
    await updateSeason(input.season);
    const env = {...process.env, NEXT_TELEMETRY_DISABLED:"1", FK_QA_DIR:evidence, FK_QA_URL:url,
      FK_TEAM_PROVIDER_ENABLED:"1", FK_TEAM_PROVIDER_ORIGIN:"https://qa-only.fpl-provider.invalid",
      FK_PLANNER_PROVIDER_TARGET:"http://127.0.0.1:" + providerPort};
    server = spawn(process.execPath,["--import",resolve("scripts/planner-qa-preload.mjs"),
      resolve(root,"node_modules/next/dist/bin/next"),"start","-H","127.0.0.1","-p",String(port)],{cwd:scratch,env,windowsHide:true});
    server.stdout.on("data", b => log += b);
    server.stderr.on("data", b => log += b);
    exited = new Promise(ok => server.once("exit",ok));
    let ready = false;
    for (let i=0; i<90; i++) {
      if (server.exitCode !== null) throw Error("Local production server exited: " + log.slice(-1000));
      try { const r = await fetch(url,{signal:AbortSignal.timeout(10_000)}); await r.text(); if (r.status === 200) {ready=true;break;} }
      catch {}
      await delay(250);
    }
    assert.ok(ready,"Production server never reached 200");
    await checkPlannerJourneys({url,evidence,input,updateSeason});
    if (variant === "normal" && process.env.FK_PLANNER_TRACKING === "1") {
      const {checkTrackedApp} = await import("./qa-journeys-extra.mjs");
      await checkTrackedApp({url,evidence,input});
    }
    const labels = (await readFile(join(evidence,"calls.ndjson"),"utf8")).trim().split("\n").map(line => JSON.parse(line).label);
    for (const label of ["season","metadata","forecast"]) assert.ok(labels.includes(label),"Missing observed feed request "+label);
    assert.ok(providerRequests.length > 0, "Production team route did not reach the owned provider");
    await writeFile(join(evidence,"provider-adapter.json"),JSON.stringify(providerRequests,null,2));
    console.log(variant + ": controlled production Next planner journeys passed");
  } catch (error) {
    failures.push(error);
    console.error(variant + ": " + String(error?.stack ?? error));
  } finally {
    server?.kill();
    if (exited) {
      let timer;
      try { await Promise.race([exited,new Promise((_,reject) => {timer=setTimeout(() => reject(Error("Production QA server did not shut down")),5000);})]); }
      finally { clearTimeout(timer); }
    }
    await close(provider);
    await writeFile(join(evidence,"server.log"),log);
    if (scratch) {
      assert.equal(dirname(scratch),resolve(tmpdir()));
      assert.ok(basename(scratch).startsWith("fk-planner-next-"));
      await rm(scratch,{recursive:true});
    }
  }
}

if (failures.length) throw new AggregateError(failures,"Planner production journeys failed.");
