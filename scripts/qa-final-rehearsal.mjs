// One-command final rehearsal from a committed source, in a disposable clean
// Git clone. This runs real gates and records raw evidence; it is not a verdict
// and does not mark any of the frozen ledger rows PASS.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { finished } from "node:stream/promises";

const BASE = "f5440e8ebba46ef0418bc519bc8543470f0ef8a6";
const PIN = "64cab4152292a491f199938887f9450ef1379b1c";
const MANIFEST = "ecebdfefd513191660dc93f85c908b8ce794fc439cda87016e5d009adb8d53c3";
const sha = data => createHash("sha256").update(data).digest("hex");
const inside = (parent, child) => { const path = relative(parent, child); return path === "" || (!path.startsWith("..") && !isAbsolute(path)); };
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 32_000_000 }).trimEnd();
const getJson = async p => JSON.parse(await readFile(p, "utf8"));
const report = (p, data) => writeFile(p, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });

function envelopeLegacy(v1, v2) {
  assert.equal(v2.sourceCommit, PIN);
  assert.equal(v2.schemaVersion, 2);
  const reduce = (oldValue, newValue, location) => {
    if (Array.isArray(oldValue)) {
      assert.ok(Array.isArray(newValue) && newValue.length === oldValue.length, "Legacy array length at " + location);
      return oldValue.map((v, i) => reduce(v, newValue[i], location + "." + i));
    }
    if (oldValue && typeof oldValue === "object") {
      assert.ok(newValue && typeof newValue === "object", "Legacy object missing at " + location);
      return Object.fromEntries(Object.keys(oldValue).map(key => [key, reduce(oldValue[key], newValue[key], location + "." + key)]));
    }
    assert.ok(Object.is(oldValue, newValue), "Legacy field changed at " + location);
    return newValue;
  };
  const match = (oldRows, newRows, key, label) => {
    const next = new Map(newRows.map(r => [key(r), r]));
    assert.equal(next.size, newRows.length, "Duplicate enriched " + label + " identity");
    for (const row of oldRows) reduce(row, next.get(key(row)), label + "." + key(row));
  };
  for (const [k, v] of Object.entries(v1)) {
    if (k === "updatedAt") continue; // Publication clock is the sole excluded old value.
    if (k === "fixtures") match(v, v2[k], r => [r.gw, r.home, r.away].join("/"), k);
    else if (k === "teamChances") match(v, v2[k].filter(r => r.gw === v1.nextGameweek),
      r => [r.gw, r.team, r.opponent, r.atHome].join("/"), k);
    else reduce(v, v2[k], k);
  }
  assert.equal(v2.teamChances.filter(r => r.gw === v1.nextGameweek).length, v1.teamChances.length);
  assert.ok(v2.results.length > 0 && Object.keys(v2.fixtureCoverage).length > 0);
  return {
    legacyPlayers: v1.players.length, legacyWeekRows: v1.players.reduce((n, p) => n + p.weeks.length, 0),
    legacyFixtures: v1.fixtures.length, legacyNextChances: v1.teamChances.length,
    checkedMatches: v2.results.length, enrichedChances: v2.teamChances.length,
    excluded: ["publication timestamp; compare opinions keyed by fixtures, not old display order"],
  };
}

async function entries(dir, prefix = "") {
  const out = [];
  for (const item of await readdir(join(dir, prefix), { withFileTypes: true })) {
    const p = join(prefix, item.name);
    assert.ok(!item.isSymbolicLink(), "Evidence symlink not allowed: " + p);
    if (item.isDirectory()) out.push(...await entries(dir, p));
    else if (item.isFile()) out.push(p.split("\\").join("/"));
  }
  return out.sort();
}

function npmInvocation(args) {
  if (process.env.npm_execpath && /npm-cli\.js$/i.test(process.env.npm_execpath)) {
    return [process.execPath, [process.env.npm_execpath, ...args]];
  }
  if (process.platform === "win32") {
    // Only internal, static npm arguments are allowed on this path.
    assert.ok(args.every(a => /^[a-zA-Z0-9:\-_.=]+$/.test(a)));
    return ["cmd.exe", ["/d", "/s", "/c", "npm.cmd " + args.join(" ")]];
  }
  return ["npm", args];
}

async function main() {
  const [guideArg, evidenceArg] = process.argv.slice(2);
  if (guideArg === "--help") {
    console.log("Usage: node scripts/qa-final-rehearsal.mjs <frozen-guide-dir> <new-sibling-evidence-dir> (run from a clean committed candidate)");
    return;
  }
  assert.ok(guideArg && evidenceArg, "Expected frozen guide and a new sibling evidence directory; see --help");
  assert.equal(+process.versions.node.split(".")[0], 24, "Node 24.x required");
  const source = await realpath(git(process.cwd(), "rev-parse", "--show-toplevel"));
  const guide = await realpath(guideArg);
  const evidence = join(await realpath(dirname(resolve(evidenceArg))), basename(evidenceArg));
  assert.ok(!inside(source, evidence) && !inside(guide, evidence) && !inside(source, guide),
    "Use an evidence sibling and unmodified handoff outside the repository");
  assert.equal(sha(await readFile(join(guide, "manifest.json"))), MANIFEST, "Frozen handoff manifest digest differs");
  assert.equal(git(source, "status", "--porcelain=v1", "--untracked-files=all"), "", "Candidate must be clean and fully committed");
  assert.equal(git(source, "merge-base", BASE, "HEAD"), BASE, "The candidate does not descend from the recorded baseline");
  const head = git(source, "rev-parse", "HEAD");
  await mkdir(evidence); // never overwrite an earlier attempt
  const scratch = await mkdtemp(join(tmpdir(), "fk-final-owned-"));
  const clone = join(scratch, "candidate");
  const journal = { identity: { base: BASE, commit: head, manifest: MANIFEST }, commands: [], localChecks: [], artifacts: {}, skipped: [],
    startedAt: new Date().toISOString(), node: process.versions.node, platform: process.platform, cleanup: {}, status: "failed" };
  let browserPass = false, benchmarkPass = false;
  const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NO_COLOR: "1" };
  for (const k of Object.keys(env)) if (/^(?:FK_HISTORY_|FK_TEAM_PROVIDER_|FK_QA_(?:DIR|URL|SERVER_ROOT)|FPL_SOURCE_COMMIT|NODE_OPTIONS$|NODE_ENV$)/.test(k)) delete env[k];
  async function run(id, cwd, command, args, overrides = {}) {
    const filename = id + ".log";
    const stream = createWriteStream(join(evidence, filename), { flags: "wx" });
    const started = Date.now();
    const row = { id, command: command === process.execPath ? "node" : command, args, fixtureEnv: Object.keys(overrides), log: filename };
    journal.commands.push(row);
    stream.write(JSON.stringify(row) + "\n");
    let child;
    try {
      child = spawn(command, args, { cwd, env: { ...env, ...overrides }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      child.stdout.pipe(stream, { end: false });
      child.stderr.pipe(stream, { end: false });
      const { code, signal } = await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("close", (code, signal) => resolve({ code, signal }));
      });
      Object.assign(row, { code, signal, elapsedMs: Date.now() - started });
      assert.equal(code, 0, id + " failed; inspect " + filename);
    } catch (err) {
      row.failure = err.message;
      throw err;
    } finally {
      stream.end("\n" + JSON.stringify({ exit: row.code ?? null, signal: row.signal ?? null, elapsedMs: Date.now() - started, failure: row.failure }) + "\n");
      await finished(stream);
      console.log(id, row.code === 0 ? "passed" : "failed");
    }
  }
  const npm = (id, cwd, args, overrides) => run(id, cwd, ...npmInvocation(args), overrides);
  const node = (id, cwd, args, overrides) => run(id, cwd, process.execPath, args, overrides);
  const checks = join(guide, "checks", "run.mjs");
  const sourceStamp = join(evidence, "original-source.json");
  const cloneStamp = join(evidence, "clone-source.json");
  const awaitSame = async () => {
    assert.equal(git(source, "rev-parse", "HEAD"), head, "Supplied source HEAD changed");
    assert.equal(git(source, "status", "--porcelain=v1", "--untracked-files=all"), "", "Supplied source was edited during rehearsal");
    assert.equal(git(clone, "status", "--porcelain=v1", "--untracked-files=all"), "", "Rehearsal changed committed source bytes");
  };
  let ownerError;
  try {
    await run("00-local-clone", source, "git", ["-c", "core.autocrlf=false", "clone", "--local", "--no-hardlinks", "--no-checkout", "--", source, clone]);
    await run("01-checkout-exact-commit", clone, "git", ["-c", "core.autocrlf=false", "checkout", "--detach", head]);
    await node("02-guide", clone, [checks, "verify"]);
    await node("03-stamp-original", source, [checks, "stamp", sourceStamp]);
    await node("04-stamp-isolated-clone", clone, [checks, "stamp", cloneStamp]);
    assert.deepEqual(await getJson(sourceStamp), await getJson(cloneStamp), "Clean checkout differs from exact original bytes");
    await npm("05-npm-version", clone, ["--version"]);
    const npmVersion = (await readFile(join(evidence, "05-npm-version.log"), "utf8")).match(/^11\.\d+\.\d+$/m);
    assert.ok(npmVersion, "npm 11 is required");
    journal.npm = npmVersion[0];
    await npm("06-npm-ci", clone, ["ci"]);
    const independent = [];
    async function gate(id, run) {
      try { await run(); journal.localChecks.push({ id, status: "passed" }); return true; }
      catch (err) { journal.localChecks.push({ id, status: "failed", reason: err.message }); independent.push(err); return false; }
    }
    await gate("A27.pinnedIngestionTwice", async () => {
      const path = join(clone, "public", "data", "season.json");
      const saved = await readFile(path);
      const baseline = git(clone, "show", BASE + ":public/data/season.json");
      // A known v1 input forces the real v1 -> v2 publication instead of
      // making two no-ops look like a successful rehearsal.
      await writeFile(path, baseline);
      try {
        await npm("07-ingest-pinned-first", clone, ["run", "ingest"], { FPL_SOURCE_COMMIT: PIN });
        const first = await readFile(path);
        assert.notEqual(sha(first), sha(baseline));
        const info = envelopeLegacy(JSON.parse(baseline), JSON.parse(first));
        await npm("08-ingest-pinned-repeat", clone, ["run", "ingest"], { FPL_SOURCE_COMMIT: PIN });
        const second = await readFile(path);
        assert.deepEqual(first, second, "Identical pinned inputs re-published different output");
        await report(join(evidence, "A27-ingest-identity.json"), { pin: PIN, firstSha: sha(first), repeatSha: sha(second), exactBytes: true, ...info });
      } finally {
        await writeFile(path, saved);
        assert.deepEqual(await readFile(path), saved, "Failed to restore cloned season bytes");
      }
    });
    await gate("A27.typecheck", () => npm("09-typecheck", clone, ["run", "typecheck"]));
    await gate("A27.lint", () => npm("10-lint", clone, ["run", "lint"]));
    await gate("A27.fullNamedVitest", async () => {
      const result = join(evidence, "A27-vitest.json");
      await node("11-full-vitest", clone, [join(clone, "node_modules", "vitest", "vitest.mjs"), "run", "--reporter=verbose", "--reporter=json", "--outputFile=" + result]);
      const data = await getJson(result);
      assert.ok(data.success && data.numPassedTests >= 33 && !data.numFailedTests && !data.numPendingTests && !data.numTodoTests, "Missing, failed or skipped named cases");
      const cases = data.testResults.flatMap(s => s.assertionResults);
      for (const pattern of [/A02.*real CLI/i, /A05\.disabled/i, /A05\.race/i, /A05\.faults/i, /A05\.cancel/i, /A24/i]) {
        assert.ok(cases.some(c => c.status === "passed" && pattern.test(c.fullName ?? c.title)), "Required CLI/fault assertion not executed: " + pattern);
      }
    });
    await gate("A27.defaultDisabledCommands", async () => {
      for (const command of ["history:capture", "history:score"]) {
        const id = "12-" + command.replace(":", "-");
        await npm(id, clone, ["run", command]);
        assert.match(await readFile(join(evidence, id + ".log"), "utf8"), /"status":"disabled"/, "Unconfigured history operation did not fail closed");
      }
    });
    await gate("A27.realIndexedDbFaults", () => node("12-real-indexeddb", clone, ["tests/local-store.browser.mjs"],
      process.env.FK_QA_BROWSER ? { FK_CHROME_PATH: process.env.FK_QA_BROWSER } : {}));
    await gate("A27.oracle", () => node("13-oracle", clone, [join(guide, "checks", "oracle.mjs")]));
    await gate("A27.frozenProbes", () => node("14-frozen-probes", clone, [checks, "probe", "all", join(evidence, "final-probes")]));
    const built = await gate("A27.productionBuild", () => npm("15-production-build", clone, ["run", "build"]));
    if (built) browserPass = await gate("A27.controlledProductionJourneys", async () => {
      const journeys = join(evidence, "journeys");
      await npm("16-production-journeys", clone, ["run", "test:journeys"], { FK_QA_DIR: journeys, FK_PLANNER_GUIDE: guide, FK_PLANNER_TRACKING: "1" });
      assert.ok((await entries(journeys)).some(p => p === "server.log"), "No real server startup/shutdown log");
      const packs = (await entries(journeys)).filter(p => p.endsWith("/qa-extra.json"));
      assert.ok(packs.length, "No final A26 browser packet dispatch evidence");
      const final = await Promise.all(packs.map(p => getJson(join(journeys, p))));
      assert.ok(final.some(r => r.status === "passed" && r.cleanup?.originalFixturesRestored &&
        r.cleanup?.browserClosed && r.assertions?.some(x => x.id === "A26.combined.rejectDurableWriteAndReload" && x.status === "pass")),
      "Required combined browser and fixture restoration assertions didn't pass");
      const candidates = await entries(journeys);
      assert.match(await readFile(join(evidence, "16-production-journeys.log"), "utf8"), /Browser QA passed/, "Original browser journey was not dispatched");
      const dataProof=await getJson(join(journeys,"data-fallback/result.json"));
      assert.deepEqual(dataProof.witness.map(x=>x.case),["newer-invalid-remote-v1-bundle","remote-outage-valid-v2-bundle","both-invalid-no-invented-advice"]);
      assert.deepEqual(dataProof.errors,[]);assert.equal(dataProof.cleaned,true);
      const periods=await getJson(join(journeys,"player-journeys/summary.json"));
      assert.deepEqual(periods.variants,["normal","one","ownership","minutes","status"]);assert.equal(periods.assertions,154);
      for(const suffix of ["incomplete","last","finished"])assert.ok(final.some(r=>r.assertions?.some(x=>x.id==="A09.integrated.edge."+suffix&&x.status==="pass")),"No real A09 edge case "+suffix);
      const editor=await getJson(join(journeys,"team-editor/a15-production.json"));assert.ok(editor.checks.length>=5&&editor.calls.length>=5,"No real A15 editor and lookup race evidence");
      const accuracy = await getJson(join(journeys, "accuracy-actual.json"));
      assert.equal(accuracy.rows[0], "empty private history reads as waiting");
      assert.deepEqual(accuracy.rows.slice(1).map(r => r.width), [320, 390, 768, 1024, 1440], "Accuracy evidence missing a real viewport");
      assert.ok(accuracy.rows.slice(1).every(r => r.brier === .15625), "Expected exact calibration inspections");
      assert.deepEqual(accuracy.errors, []);
      assert.deepEqual(accuracy.writes, []);
      const plannerEvidence = candidates.filter(p => /(?:\/|^)(?:normal|missing|injury)\/browser\.json$/.test(p));
      const plannerReports = await Promise.all(plannerEvidence.map(p => getJson(join(journeys, p))));
      const plannerCases = plannerReports.flatMap(r => r.assertions ?? []);
      for (const prefix of ["A17.manual-save", "A17.missing", "A17.injury", "A19.exact-transfer", "A21.real-module"]) {
        assert.ok(plannerCases.some(x => x.startsWith(prefix)), "No executed production planner case: " + prefix);
      }
      const trackers = candidates.filter(p => p.endsWith("/A25-personal.json"));
      assert.ok(trackers.length && (await Promise.all(trackers.map(p => getJson(join(journeys, p)))))
        .some(t => t.status === "passed" && t.assertions.includes("A25.exactDeadlineWithholdsNewTracking")),
      "Missing final A25 personal production dispatch evidence");
    });
    else journal.skipped.push({ id: "A27.controlledProductionJourneys", reason: "Production build failed" });
    benchmarkPass = await gate("A27.solverWorkload", () => node("17-solver-workload", clone, ["workers/benchmark.mjs"], {
      FK_QA_DIR: evidence,
      ...(process.env.FK_QA_BROWSER && !process.env.FK_BROWSER_PATH ? { FK_BROWSER_PATH: process.env.FK_QA_BROWSER } : {}),
    }));
    await run("18-diff-check", clone, "git", ["diff", "--check", BASE, "HEAD"]);
    await run("19-diff-stat", clone, "git", ["diff", "--stat", BASE, "HEAD"]);
    await run("20-status", clone, "git", ["status", "--short", "--untracked-files=all"]);
    await awaitSame();
    await node("21-final-source-stamp", clone, [checks, "stamp", join(evidence, "final-source.json")]);
    assert.deepEqual(await getJson(sourceStamp), await getJson(join(evidence, "final-source.json")), "Material source changed across final verification");
    if (independent.length) throw new AggregateError(independent, independent.map(e => e.message).join("; "));
    journal.status = "passed";
  } catch (err) {
    ownerError = err;
    journal.failure = err.message;
  } finally {
    journal.workloadPassed = benchmarkPass;
    journal.productionJourneysPassed = browserPass;
    try {
      assert.equal(dirname(await realpath(scratch)), await realpath(tmpdir()), "Unexpected cleanup parent");
      assert.match(basename(scratch), /^fk-final-owned-[a-zA-Z0-9]+$/);
      await rm(scratch, { recursive: true, force: false });
      journal.cleanup.ownedCloneRemoved = true;
    } catch (err) {
      journal.cleanup.failure = err.message;
      journal.status = "failed";
      ownerError ??= err;
    }
    for (const p of await entries(evidence)) journal.artifacts[p] = sha(await readFile(join(evidence, p)));
    journal.finishedAt = new Date().toISOString();
    await report(join(evidence, "A27-rehearsal.json"), journal);
    console.log("A27 rehearsal evidence:", evidence);
  }
  if (ownerError) throw ownerError;
}
await main();
