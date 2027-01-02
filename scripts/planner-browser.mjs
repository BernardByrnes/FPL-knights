import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";

const b = (scope,name) => scope.getByRole("button",{name,exact:true});
const region = (page,name) => page.getByRole("region",{name,exact:true});
const visible = locator => locator.waitFor({state:"visible"});
const restoreIds = [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15];
const lineup = page => region(page,"Starting XI and bench");
const transfers = page => region(page,"Personalised transfers");
const optimiser = page => region(page,"Squad optimiser");
const optResult = page => region(page,"Optimiser result");
const recommendation = page => page.getByRole("article",{name:"Top recommendation",exact:true});
const getXI = (scope, name = "Starting XI pitch") => scope.getByRole("group",{name,exact:true}).locator("[data-player-id]");
const ids = locator => locator.evaluateAll(nodes => nodes.map(n => Number(n.dataset.playerId)));
const heading = (scope,name) => scope.getByRole("heading",{name,exact:true});
const isVisible = async (scope,name) => visible(scope.getByText(name,{exact:true}));
const noOverflow = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
const readTeam = page => page.evaluate(async () => {
  const names = await indexedDB.databases();
  if (!names.some(x => x.name === "fpl-knights")) return null;
  return await new Promise((ok,fail) => {
    const req = indexedDB.open("fpl-knights");
    req.onerror = () => fail(req.error);
    req.onsuccess = () => {
      const db = req.result, trans = db.transaction("teams","readonly");
      const get = trans.objectStore("teams").get("2026-2027");
      trans.oncomplete = () => {db.close();ok(get.result ?? null);};
      trans.onerror = () => {db.close();fail(trans.error);};
    };
  });
});
async function nav(page,name) {
  const direct = b(page,name);
  if (name === "Projections" && !(await direct.count())) await b(page,"More").click();
  await direct.click();
}
async function toMyTeam(page,tab) {
  await nav(page,"My Team");
  const switcher = page.getByRole("group",{name:/My Team/});
  if (await switcher.count()) await b(switcher,tab).click();
  else if (await page.getByRole("tab",{name:tab,exact:true}).count()) await page.getByRole("tab",{name:tab,exact:true}).click();
  else await b(page,tab).click();
}
async function toOptimiser(page) {
  await nav(page,"Projections");
  if (await page.getByRole("tab",{name:"Optimiser",exact:true}).count()) await page.getByRole("tab",{name:"Optimiser",exact:true}).click();
  else await b(page,"Optimiser").click();
  await visible(heading(optimiser(page),"Squad optimiser"));
}
const squad = page => page.getByRole("list",{name:"Saved squad",exact:true});
const next = (page,url) => page.goto(url,{waitUntil:"domcontentloaded"});
function player(input,id) { const p = input.season.players.find(p => p.id === id); assert.ok(p); return p; }
function label(p) { return p.name + " (" + p.team + ")"; }
async function setFinance(page,input,bank) {
  const summary = page.getByText("Financial inputs (optional)",{exact:true});
  const open = await summary.evaluate(el => el.parentElement.open);
  if (!open) await summary.click();
  await page.getByLabel("Bank (£m)",{exact:true}).fill(bank);
  await page.getByLabel("Free transfers",{exact:true}).fill("0");
  for (const id of input.ids)
    await page.getByLabel("Actual sale price (£m) · " + label(player(input,id)),{exact:true}).fill("5.0");
  const confirm = b(page,"Confirm finances for GW37");
  if (!(await confirm.isDisabled())) await confirm.click();
  await visible(page.getByText(/^Financial inputs confirmed for GW37/));
}
async function saveManual(page,input) {
  await toMyTeam(page,"Squad");
  await b(page,"Build squad").click();
  for (const id of input.ids) {
    const p = player(input,id);
    await page.getByLabel("Search squad players",{exact:true}).fill(p.name);
    await b(page,"Add "+label(p)).click();
  }
  await setFinance(page,input,"0.4");
  await b(page,"Save team").click();
  await visible(squad(page));
  assert.deepEqual(await squad(page).locator("[data-team-player]").evaluateAll(nodes => nodes.map(n => Number(n.dataset.teamPlayer))),restoreIds);
  const verified = await readTeam(page);
  assert.deepEqual(verified?.ids,restoreIds);
  assert.equal(verified.bank10,4); assert.equal(verified.ft,0); assert.equal(verified.financeGW,37);
  return verified;
}
async function lookupPreview(page) {
  await toMyTeam(page,"Squad");
  const build = b(page,"Build squad"), edit = b(page,"Edit team");
  await visible(build.or(edit));
  if (await build.count()) await build.click();
  else await edit.click();
  await page.getByLabel("Team ID",{exact:true}).fill("12345");
  await b(page,"Look up team").click();
  const preview = region(page,"Published squad preview");
  await visible(preview);
  await b(preview,"Preview published lineup").click();
  await visible(lineup(page).getByText(/Unsaved preview/));
}

function trackNetwork(page,url) {
  const origin = new URL(url).origin, audit = {requests:[], errors:[], failures:[], wasm:[], moduleAssets:[], workers:[]};
  page.on("request",r => {
    const target = new URL(r.url()), method = r.method();
    if (target.protocol === "data:" || target.protocol === "blob:") return;
    if (target.origin !== origin) audit.failures.push("External browser request: "+target.origin);
    if (target.searchParams.has("entryId") || /12345/.test(target.pathname+target.search))
      audit.failures.push("Lookup ID appeared in a URL");
    if (method === "POST") {
      const payload = r.postDataJSON();
      if (target.pathname !== "/api/team-lookup" || JSON.stringify(payload) !== '{"entryId":"12345"}')
        audit.failures.push("Unexpected write or request payload");
      audit.requests.push({method,path:target.pathname,fields:Object.keys(payload??{})});
    } else if (method !== "GET" && method !== "HEAD") audit.failures.push("Unexpected method "+method);
  });
  page.on("response",r => {
    const asset=new URL(r.url()), descriptor={path:asset.pathname,status:r.status(),type:r.headers()["content-type"],sameOrigin:asset.origin === origin};
    if (asset.pathname.endsWith("/highs.wasm")) audit.wasm.push(descriptor);
    if (asset.pathname.startsWith("/vendor/highs-1.16.0/planner/")) audit.moduleAssets.push(descriptor);
  });
  page.on("worker",worker => audit.workers.push(worker.url()));
  page.on("pageerror",e => audit.errors.push(e.message));
  return audit;
}
async function supervise(page) {
  await page.addInitScript(() => {
    const control = {fault:"",held:null,started:0,terminated:0,seen:0,kinds:[],modules:0,csp:[]};
    window.fkPlannerQA = control;
    document.addEventListener("securitypolicyviolation",e => control.csp.push(e.violatedDirective));
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(url, options) {
        super(url, options);
        this.moduleWorker = options?.type === "module";
        this.planner = false;
      }
      set onmessage(callback) {
        if (!callback) {super.onmessage=callback;return;}
        super.onmessage = event => {
          if (this.planner && control.fault === "late") {
            control.fault = "";
            control.held = () => callback.call(this,event);
            control.seen++;
          } else callback.call(this,event);
        };
      }
      get onmessage() {return super.onmessage;}
      postMessage(value,transfer) {
        if (!this.planner && ["transfer","strategy"].includes(value?.job?.kind) &&
          typeof value.fingerprint === "string" && Number.isInteger(value.generation)) {
          this.planner=true;
          if(this.moduleWorker) control.modules++;
        }
        if (this.planner) {
          control.started++;
          control.kinds.push(value.job.kind);
          if (control.fault === "crash") {
            control.fault = "";
            setTimeout(() => this.onerror?.(new ErrorEvent("error",{message:"Injected worker fault"})),0);
          }
        }
        super.postMessage(value,transfer);
      }
      terminate() {
        if (this.planner) control.terminated++;
        super.terminate();
      }
    };
  });
}
const fault = (page,mode) => page.evaluate(mode => {window.fkPlannerQA.fault=mode;},mode);
const started = page => page.evaluate(() => window.fkPlannerQA.started);
const holdReply = page => page.waitForFunction(() => !!window.fkPlannerQA.held);
const release = page => page.evaluate(() => {
  const cb = window.fkPlannerQA.held;
  window.fkPlannerQA.held = null;
  if (!cb) throw Error("No native worker reply observed to replay");
  cb();
});
const metric = (scope,name) => scope.getByText(name,{exact:true}).locator("..").locator("dd").innerText();

async function checkLineup(page,evidence) {
  await toMyTeam(page,"Lineup");
  const panel = lineup(page);
  await visible(heading(panel,"Starting XI and bench"));
  await isVisible(panel,"71.00 xPts");
  assert.deepEqual(await ids(getXI(panel)),[1,3,4,5,8,9,10,11,13,14,15]);
  assert.deepEqual(await ids(panel.getByRole("list",{name:"Bench in substitute order",exact:true}).locator("[data-player-id]")),[2,6,12,7]);
  assert.equal(await panel.locator('[data-role="Captain"]').getAttribute("data-player-id"),"8");
  assert.equal(await panel.locator('[data-role="Vice-captain"]').getAttribute("data-player-id"),"13");
  await isVisible(panel,"3-4-3");
  await visible(panel.getByText(/^0\.00 xPts$/));
  await visible(panel.getByText(/Verified blank/).first());
  await b(panel,"Show lineup list").click();
  assert.deepEqual(await ids(getXI(panel,"Starting XI list")),[1,3,4,5,8,9,10,11,13,14,15]);
  await panel.getByLabel(/^Lineup gameweek/).selectOption("38");
  await isVisible(panel,"69.00 xPts");
  assert.equal(await panel.locator('[data-role="Captain"]').getAttribute("data-player-id"),"13");
  assert.equal(await panel.locator('[data-role="Vice-captain"]').getAttribute("data-player-id"),"9");
  await b(panel,"Show lineup pitch").click();
  for (const width of [320,390,768,1024,1440]) {
    await page.setViewportSize({width,height:width > 700 ? 1000 : 844});
    await noOverflow(page);
    await isVisible(panel,"3-4-3");
    const lastBench = panel.getByRole("list",{name:"Bench in substitute order",exact:true}).getByRole("button").last();
    await lastBench.scrollIntoViewIfNeeded();
    assert.ok(await lastBench.evaluate(el => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return !!hit && el.contains(hit) && r.width >= 44 && r.height >= 44;
    }), "Last bench player is unreachable at " + width + "px");
    await page.evaluate(() => scrollTo(0,0));
    await page.screenshot({path:join(evidence,"A17-lineup-"+width+".png")});
  }
}
async function checkTransfers(page,context,url,input,evidence) {
  await toMyTeam(page,"Transfers");
  const panel = transfers(page);
  await visible(heading(panel,"Personalised transfers"));
  await b(panel,"Calculate transfers").click();
  await visible(recommendation(page));
  const rec = recommendation(page);
  assert.equal(await metric(rec,"Hold total"),"140.00");
  assert.equal(await metric(rec,"Proposed total"),"146.00");
  assert.equal(await metric(rec,"Gross gain"),"+6.00");
  assert.equal(await metric(rec,"Transfer hit"),"4");
  assert.equal(await metric(rec,"Net vs hold"),"+2.00");
  assert.equal(await metric(rec,"Budget left"),"£0.0m");
  assert.equal(await rec.locator("[data-out][data-in]").getAttribute("data-out"),"15");
  assert.equal(await rec.locator("[data-out][data-in]").getAttribute("data-in"),"16");
  await rec.getByRole("button",{name:"Compare Planner 15 and Planner 16",exact:true}).click();
  assert.deepEqual(await page.locator(".selection-grid .selection:not(.vacant) > b").allTextContents(),["Planner 15","Planner 16"]);
  await page.getByRole("button",{name:/^Back to (transfer plan|transfers)$/}).click();
  await visible(rec);
  await b(rec,"Preview lineup").click();
  const preview = region(page,"Transfer lineup preview");
  await isVisible(preview,"80.00 xPts");
  assert.equal(await preview.locator('[data-role="Captain"]').getAttribute("data-player-id"),"16");
  await preview.getByLabel(/^Preview gameweek/).selectOption("38");
  await isVisible(preview,"66.00 xPts");
  assert.equal(await preview.locator('[data-role="Captain"]').getAttribute("data-player-id"),"13");
  await page.screenshot({path:join(evidence,"A19-transfer-preview.png")});
  await b(preview,"Cancel preview").click();
  assert.equal(await preview.count(),0);
  assert.deepEqual((await readTeam(page)).ids,restoreIds);
  await page.reload({waitUntil:"domcontentloaded"});
  assert.deepEqual((await readTeam(page)).ids,restoreIds);
  await toMyTeam(page,"Transfers");
  await fault(page,"late");
  await b(panel,"Calculate transfers").click();
  await holdReply(page);
  await visible(b(panel,"Cancel calculation"));
  const other = await context.newPage();
  try {
    await next(other,url);
    await toMyTeam(other,"Squad");
    await b(other,"Edit team").click();
    await setFinance(other,input,"0.3");
    await b(other,"Save team").click();
    await visible(squad(other));
    await b(panel,"Cancel calculation").waitFor({state:"hidden"});
    await release(page);
    assert.equal(await recommendation(page).count(),0,"Late result after a cross-tab finance change became visible");
    await b(panel,"Calculate transfers").click();
    await visible(heading(rec,"Top recommendation · Hold"));
    assert.equal(await metric(rec,"Budget left"),"£0.3m");
  } finally {await other.close();}
  await fault(page,"crash");
  await b(panel,"Calculate transfers").click();
  await visible(panel.getByText(/Planning worker failed/));
  assert.equal(await rec.count(),0);
  await b(panel,"Calculate transfers").click();
  await visible(heading(rec,"Top recommendation · Hold"));
  assert.deepEqual((await readTeam(page)).ids,restoreIds);
}
async function checkOptimiser(page, input, evidence, audit) {
  await toMyTeam(page,"Squad");
  await b(page,"Edit team").click();
  await setFinance(page,input,"0.4");
  await b(page,"Save team").click();
  await visible(squad(page));
  const saved = await readTeam(page);
  await toOptimiser(page);
  const panel = optimiser(page), result = optResult(page);
  const budget = panel.getByLabel("Budget (£m)",{exact:true});
  const search = panel.getByLabel("Search players for locks and exclusions",{exact:true});
  const opt = (name, p) => b(panel,name+ " "+label(p));
  const score = async expected => {
    await visible(result);
    assert.equal(await metric(result,"Projected XI total"),expected.toFixed(2));
  };
  await b(panel,"Use my budget").click();
  assert.equal(await budget.inputValue(),"75.4");
  await b(panel,"Wildcard").click();
  await b(panel,"Generate plan").click();
  await score(146);
  assert.equal(await metric(result,"Squad cost · cap"),"£75.4m · £75.4m");
  assert.equal(await result.locator('[data-role="Captain"]').getAttribute("data-player-id"),"16");
  await result.getByLabel(/^Optimiser gameweek/).selectOption("38");
  assert.equal(await result.locator('[data-role="Captain"]').getAttribute("data-player-id"),"13");
  await page.screenshot({path:join(evidence,"A21-wildcard.png")});
  const first = new Set(await ids(result.locator("[data-player-id]")));
  await b(panel,"Generate alternative").click();
  await visible(b(result,"Plan 2"));
  const second = new Set(await ids(result.locator("[data-player-id]")));
  assert.equal(first.size,15);assert.equal(second.size,15);assert.ok([...first].some(id => !second.has(id)));
  await budget.fill("75.0");
  await b(panel,"Generate plan").click();
  await score(140);
  await b(panel,"Generate alternative").click();
  await visible(panel.getByText(/No further distinct roster/));
  await score(140);
  await budget.fill("74.9");
  await b(panel,"Generate plan").click();
  await visible(panel.getByText(/No feasible roster/));
  assert.equal(await budget.inputValue(),"74.9");
  await budget.fill("75.4");
  await panel.getByLabel("Exclude doubtful",{exact:true}).check();
  await b(panel,"Generate plan").click();
  await score(140);
  await panel.getByLabel("Exclude doubtful",{exact:true}).uncheck();
  await panel.getByLabel("Minimum average xMins",{exact:true}).fill("90");
  await b(panel,"Generate plan").click();
  await score(140);
  await panel.getByLabel("Minimum average xMins",{exact:true}).fill("0");
  await search.fill("Planner 16");
  await opt("Exclude",player(input,16)).click();
  await b(panel,"Generate plan").click();
  await score(140);
  await opt("Lock",player(input,16)).click();
  await visible(panel.getByText(/Conflicting, unknown or duplicate locks/));
  assert.ok(await b(panel,"Generate plan").isDisabled());
  await opt("Lock",player(input,16)).click();
  await opt("Exclude",player(input,16)).click();
  await search.fill("Planner 15");
  await opt("Lock",player(input,15)).click();
  await panel.getByLabel(/^Formation/).selectOption("4-4-2");
  await panel.getByLabel("Exclude doubtful",{exact:true}).check();
  await panel.getByLabel("Minimum average xMins",{exact:true}).fill("90");
  await search.fill("Planner 16");
  await opt("Exclude",player(input,16)).click();
  await b(panel,"Generate plan").click();
  await visible(result);
  assert.ok((await ids(result.locator("[data-player-id]"))).includes(15));
  assert.ok(!(await ids(result.locator("[data-player-id]"))).includes(16));
  await isVisible(result,"4-4-2");
  await opt("Exclude",player(input,16)).click();
  await search.fill("Planner 15");
  await opt("Lock",player(input,15)).click();
  await panel.getByLabel(/^Formation/).selectOption("auto");
  await panel.getByLabel("Exclude doubtful",{exact:true}).uncheck();
  await panel.getByLabel("Minimum average xMins",{exact:true}).fill("0");
  await b(panel,"Best XI").click();
  await b(panel,"Generate plan").click();
  await score(80);
  await b(panel,"Free Hit").click();
  await b(panel,"Generate plan").click();
  await score(80);
  await b(panel,"Exit simulation").click();
  const original = region(page,"Original squad after simulation");
  await visible(original);
  assert.equal(await original.getByRole("listitem").count(),15);
  assert.deepEqual(await readTeam(page),saved);
  await fault(page,"late");
  await b(panel,"Generate plan").click();
  await holdReply(page);
  await b(panel,"Cancel calculation").click();
  await release(page);
  assert.equal(await result.count(),0);
  await visible(panel.getByText(/Calculation cancelled/));
  await fault(page,"late");
  await b(panel,"Generate plan").click();
  await holdReply(page);
  await b(panel,"Wildcard").click();
  await release(page);
  assert.equal(await result.count(),0,"Stale module-worker reply after mode change");
  const count = await started(page);
  const pattern = "**/vendor/highs-1.16.0/highs.wasm";
  let deliberate = 0;
  await page.route(pattern, async r => {deliberate++;await r.abort("failed");});
  await b(panel,"Generate plan").click();
  await visible(panel.getByRole("status").filter({hasText:/Inputs retained; retry/}));
  assert.ok(deliberate > 0,"Fault did not hit the actual solver WASM request");
  assert.ok(await started(page) > count,"No actual solver worker was started");
  assert.equal(await result.count(),0);
  assert.equal(await budget.inputValue(),"75.4");
  await page.unroute(pattern);
  await b(panel,"Generate plan").click();
  await score(146);
  assert.ok(audit.wasm.some(x => x.status === 200 && x.sameOrigin && x.type?.includes("application/wasm")),
    "No successful same-origin WASM response was observed");
  const controller = await page.evaluate(() => ({modules:window.fkPlannerQA.modules,terminated:window.fkPlannerQA.terminated,
    started:window.fkPlannerQA.started,csp:window.fkPlannerQA.csp}));
  audit.moduleLifecycle=controller;
  assert.deepEqual(controller.csp,[],"Native worker violated the production CSP");
  assert.ok(controller.started >= 10,"Expected real native jobs: " + JSON.stringify(controller));
  assert.equal(controller.started,controller.modules,"Optimiser did not start native module workers: " + JSON.stringify(controller));
  assert.equal(controller.started,controller.terminated,"Active module workers leaked: " + JSON.stringify(controller));
  assert.ok(audit.workers.some(w => new URL(w).pathname === "/vendor/highs-1.16.0/planner/workers/planner.worker.mjs"),
    "Native same-origin planner entry was not loaded.");
  const modules = new Set(audit.moduleAssets.filter(r => r.sameOrigin && r.status === 200 && /javascript/.test(r.type ?? "")).map(r => r.path));
  assert.equal(modules.size,5,"Not every native module was served successfully with JavaScript MIME");
  await page.reload({waitUntil:"domcontentloaded"});
  assert.deepEqual(await readTeam(page),saved);
  assert.equal(await optResult(page).count(),0,"Transient strategy restored after reload");
}
export async function checkPlannerJourneys({url,evidence,input,updateSeason}) {
  const browser = await chromium.launch({headless:true, executablePath:process.env.FK_QA_BROWSER||undefined,
    channel:process.env.FK_QA_CHANNEL||undefined});
  const context = await browser.newContext({viewport:{width:1440,height:1000}});
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  await supervise(page);
  const audit = trackNetwork(page,url), assertions = [];
  const now = new Date(input.season.updatedAt).getTime()+3_600_000;
  if(input.variant === "normal") await page.clock.install({time:now});
  try {
    await next(page,url);
    if (input.variant !== "normal") {
      await lookupPreview(page);
      await visible(lineup(page).getByText(input.variant === "missing" ? /Missing projected points or minutes: Planner 01/ : /No complete fit XI. Unavailable: Planner 01/));
      assert.equal(await getXI(lineup(page)).count(),0);
      assert.equal(await readTeam(page),null);
      await page.setViewportSize({width:320,height:844});await noOverflow(page);
      await page.screenshot({path:join(evidence,"A17-"+input.variant+".png")});
      assertions.push("A17." + input.variant + "-no-stale-lineup");
    } else {
      const problems = [];
      async function check(name, action) {
        try { await action(); }
        catch (error) {
          problems.push(error);
          await writeFile(join(evidence,name+"-failure.txt"),String(error?.stack ?? error));
          await writeFile(join(evidence,name+"-failure-aria.txt"),await page.locator("body").ariaSnapshot().catch(() => "unavailable"));
          await page.screenshot({path:join(evidence,name+"-failure.png")}).catch(() => {});
        }
      }
      await check("A17",async () => {
        const beforeHome = await page.locator(".squad-panel .squad-totals").innerText();
        await saveManual(page,input);
        await checkLineup(page,evidence);
        assertions.push("A17.manual-save-pitch-list-bench-formation-and-five-viewports");
        await nav(page,"Overview");
        assert.equal(await page.locator(".squad-panel .squad-totals").innerText(),beforeHome);
        await lookupPreview(page);
        await lineup(page).getByLabel(/^Lineup gameweek/).selectOption("37");
        await isVisible(lineup(page),"71.00 xPts");
        assert.deepEqual((await readTeam(page)).ids,restoreIds);
        assertions.push("A17.authorized-unsaved-preview-and-unchanged-home");
        const changed = { ...input.season,
          updatedAt:new Date(Date.parse(input.season.updatedAt)+1000).toISOString(),
          players:input.season.players.map(p => p.id === 1 ? {...p, status:"i", chanceNext:0} : p) };
        await updateSeason(changed);
        try {
          const refreshed = page.waitForResponse(r => r.status() === 200 && r.request().headers().rsc === "1");
          await page.clock.fastForward(301_000);
          await refreshed;
          await visible(page.getByText(/The dataset changed. This unsaved lineup preview expired/));
          assert.equal(await getXI(lineup(page)).count(),0);
          assertions.push("A17.production-RSC-refresh-invalidates-active-preview");
          await toMyTeam(page,"Squad");
          if (await b(page,"Edit team").count()) await b(page,"Edit team").click();
          await b(page,"Preview draft lineup").click();
          await visible(lineup(page).getByText(/Unsaved preview/));
          await page.clock.setSystemTime(Date.parse(input.season.deadline)+500);
          await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
          await visible(lineup(page).getByText(/A current forecast is unavailable/));
          assert.equal(await getXI(lineup(page)).count(),0);
          assertions.push("A17.expiry-invalidates-active-preview");
        } finally {
          await updateSeason(input.season);
          await page.clock.setSystemTime(now);
        }
      });
      // Exercise independent planner journeys even when the published-picks adapter
      // is unexpectedly unavailable. A failed assertion still fails the run.
      await check("A19",async () => {
        try {await page.clock.setSystemTime(now);} catch {}
        await page.reload({waitUntil:"domcontentloaded"});
        if (!(await readTeam(page))) await saveManual(page,input);
        await checkTransfers(page,context,url,input,evidence);
        assertions.push("A19.exact-transfer-pair-scores-compare-preview-private-reload-late-bank-crash-retry");
      });
      await check("A21",async () => {
        await page.reload({waitUntil:"domcontentloaded"});
        if (!(await readTeam(page))) await saveManual(page,input);
        await checkOptimiser(page,input,evidence,audit);
        assertions.push("A21.real-module-worker-local-WASM-controls-optimality-distinct-alternative-infeasible-late-cancel-error-exit");
      });
      if (problems.length) throw new AggregateError(problems,"One or more independent planner journeys failed.");

    }
    assert.deepEqual(audit.errors,[]);
    assert.deepEqual(audit.failures,[]);
    assert.equal(audit.requests.length,1,"Only the authorized synthetic team ID lookup may POST");
    console.log(assertions.join("\n"));
  } catch (e) {
    await page.screenshot({path:join(evidence,"failure.png")}).catch(() => {});
    await writeFile(join(evidence,"failure.txt"),String(e?.stack ?? e));
    await writeFile(join(evidence,"failure-aria.txt"),await page.locator("body").ariaSnapshot().catch(() => "unavailable"));
    throw e;
  } finally {
    await writeFile(join(evidence,"browser.json"),JSON.stringify({assertions,...audit},null,2));
    await context.close();await browser.close();
  }
}
