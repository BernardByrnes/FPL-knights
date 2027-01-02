// Production-browser supplement. Invoke after the stock journeys and clock tests,
// against the controlled runner's isolated Next server. No application test mode.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const widths = [[320, 844], [390, 844], [768, 1024], [1024, 768], [1440, 1000]];
const dests = [
  ["Home", "Overview", /^Season overview$/i],
  ["My Team", "My Team", /^My Team$/i],
  ["Players", "Player explorer", /^Player explorer$/i],
  ["Compare", "Compare players", /^Player comparison$/i],
  ["Fixtures", "Fixtures", /^(Fixtures|Fixture planner)$/i],
  ["Projections", "Projections", /^Points projections$/i],
];
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const rx = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const csvRow = items => items.map(s => '"' + String(s ?? "").replaceAll('"', '""') + '"').join(",");
const bootTimeout = 20_000;

export function nearEndInputs(original, gw, playerId) {
  assert.ok(gw === 37 || gw === 38);
  const season = structuredClone(original.season);
  assert.equal(season.schemaVersion, 2, "A26 near-end requires enriched source");
  assert.ok(season.players.length >= 100 && season.completedGameweeks.length >= 18);
  const sourceWeeks = Object.keys(season.fixtureCoverage).filter(k =>
    season.fixtureCoverage[k] === "complete" && season.fixtures.some(f => f.gw === +k)).map(Number);
  assert.ok(sourceWeeks.length, "A26 requires at least one complete published fixture round");
  const next = Array.from({ length: 39 - gw }, (_, i) => gw + i);
  const fixtures = next.flatMap((n, i) => season.fixtures.filter(f => f.gw === sourceWeeks[i % sourceWeeks.length])
    .map(f => ({ ...f, gw: n, matchId: "qa-gw" + n + "-" + f.matchId })))
    .sort((a, b) => a.gw - b.gw || (a.matchId > b.matchId ? 1 : a.matchId < b.matchId ? -1 : 0));
  const player = season.players.find(p => p.id === playerId);
  assert.ok(player, "A26 doubtful test player missing");
  Object.assign(player, { status: "d", chanceNext: 75, yellowCards: 4, clubMatchesPlayed: 18,
    news: "Synthetic QA fixture: doubtful availability.", price: 5.0, ownership: 8 });
  if (gw === 38) Object.assign(player, { status: "i", chanceNext: 0,
    news: "Synthetic QA fixture: ruled out.", price: 5.2, ownership: 9.5 });
  const updatedAt = new Date(Date.parse(season.updatedAt) + (gw - 36) * 1000).toISOString();
  const deadline = new Date(Date.parse(season.deadline) + (gw - 37) * 604800_000).toISOString();
  Object.assign(season, {
    nextGameweek: gw, snapshotGameweek: gw - 1, updatedAt, deadline, fixtures,
    sourceCommit: digest("controlled A26 season " + gw).slice(0, 40),
    fixtureCoverage: Object.fromEntries(next.map(n => [n, "complete"])),
    teamChances: fixtures.flatMap(({ gw, matchId, home, away }) => [
      { gw, matchId, team: home, opponent: away, atHome: true, toScore: .7, cleanSheet: .4 },
      { gw, matchId, team: away, opponent: home, atHome: false, toScore: .6, cleanSheet: .3 },
    ]),
    roundDeadlines: (season.roundDeadlines || []).map(r => r.gw === gw ? { gw, deadline } : r),
  });
  const csv = [
    csvRow(["ID", "Name", "Team", "Pos", "BV", "SV", ...next.flatMap(n => [n + "_Pts", n + "_xMins"])]),
    ...season.players.map(p => csvRow([p.id, p.name, p.team, p.position, p.price, p.price,
      ...next.flatMap((_, j) => [(2 + ((7 * p.id + 3 * j) % 70) / 10).toFixed(2), 60 + ((p.id + j) % 31)])])),
  ].join("\n");
  return { season, csv, meta: [{ sha: digest(csv + ":" + deadline).slice(0, 40), commit: { committer: { date: updatedAt } } }] };
}

function loopback(url) {
  const u = new URL(url);
  assert.ok(u.protocol === "http:" && ["127.0.0.1", "localhost"].includes(u.hostname) && u.port &&
    u.pathname === "/" && !u.search && !u.hash && !u.username && !u.password, "Own loopback production server required");
  return u;
}
async function atomicWrite(path, bytes) {
  const temp = path + ".qa-" + randomUUID();
  try {
    await writeFile(temp, bytes, { flag: "wx" });
    await rename(temp, path);
  } finally { await rm(temp, { force: true }); }
}
async function controlledFiles(supplied, evidence) {
  const root = await realpath(supplied);
  assert.equal(dirname(root), await realpath(tmpdir()), "Only the journey runner's private scratch root is allowed");
  assert.match(basename(root), /^fk-owned-next-[a-zA-Z0-9]+$/);
  const inputPath = join(evidence, "inputs.json");
  const bundledPath = join(root, "public", "data", "season.json");
  for (const file of [inputPath, bundledPath]) {
    assert.ok((await lstat(file)).isFile(), "Controlled fixture unexpectedly is not a regular file");
    assert.equal(await realpath(file), file, "Controlled fixture must not be a symlink");
  }
  const [originalInputs, originalBundle] = await Promise.all([readFile(inputPath), readFile(bundledPath)]);
  const input = JSON.parse(originalInputs);
  assert.deepEqual(JSON.parse(originalBundle), input.season, "Expected the same initial controlled bundled and outbound season");
  return {
    input,
    async change(variant) {
      const raw = JSON.stringify(variant);
      await atomicWrite(inputPath, raw);
      await atomicWrite(bundledPath, JSON.stringify(variant.season));
      return digest(raw);
    },
    async restore() {
      await atomicWrite(inputPath, originalInputs);
      await atomicWrite(bundledPath, originalBundle);
      assert.deepEqual(await readFile(inputPath), originalInputs);
      assert.deepEqual(await readFile(bundledPath), originalBundle);
    },
  };
}
const heading = (page, name) => page.getByRole("heading", { level: 1, name });
const button = (root, name) => root.getByRole("button", { name, exact: typeof name === "string" });
const nav = (page, mobile) => page.locator(mobile ? ".mobile-nav" : ".main-nav");
const dialog = page => page.getByRole("dialog");
const filename = page => new URL(page.url()).pathname;
async function uiClick(locator, touch = false) { await (touch ? locator.tap() : locator.click()); }
async function focused(locator, label) {
  await locator.waitFor();
  await locator.page().waitForFunction(el => document.activeElement === el, await locator.elementHandle(), { timeout: 5000 })
    .catch(() => { throw Error(label + " did not take focus"); });
}
async function navigate(page, destination, mobile, { touch = mobile, expectedFocus = true } = {}) {
  const [short, full, title] = dests.find(d => d[0] === destination);
  if (mobile && (short === "Fixtures" || short === "Projections")) {
    await uiClick(button(nav(page, mobile), "More"), touch);
    await uiClick(button(dialog(page), short), touch);
    await dialog(page).waitFor({ state: "hidden" });
  } else {
    await uiClick(button(nav(page, mobile), mobile ? short : full), touch);
  }
  const titleEl = heading(page, title);
  await titleEl.waitFor();
  if (expectedFocus) await focused(titleEl, short + " heading");
  await page.waitForFunction(() => window.scrollY <= 2, null, { timeout: 4500 });
  assert.equal(filename(page), "/", "In-page navigation must not change URL path");
  assert.equal(new URL(page.url()).search, "", "In-page navigation must not persist personal state in query");
  assert.equal(new URL(page.url()).hash, "", "In-page navigation must not persist personal state in a fragment");
  const active = mobile && (short === "Fixtures" || short === "Projections") ? "More" : mobile ? short : full;
  assert.equal(await button(nav(page, mobile), active).getAttribute("aria-current"), "page");
}
async function listen(context, url, log, label) {
  // Fail unexpected destinations while preventing a possibly miswired feature from transmitting data.
  await context.route("**/*", async route => {
    const request = route.request();
    const target = new URL(request.url());
    if (target.origin !== url.origin || !["GET", "HEAD", "OPTIONS"].includes(request.method())) {
      await route.abort("blockedbyclient");
    } else {
      await route.continue();
    }
  });
  const watched = new WeakSet();
  function observe(page) {
    if (watched.has(page)) return page;
    watched.add(page);
    page.setDefaultTimeout(8000);
    page.on("pageerror", err => log.errors.push({ label, type: "page", error: err.message }));
    page.on("console", msg => {
      if (msg.type() === "error" || /hydration|did not match|cannot be (?:a child|a descendant)/i.test(msg.text())) {
        log.errors.push({ label, type: msg.type(), error: msg.text() });
      }
    });
    return page;
  }
  context.on("page", observe);
  context.on("request", req => {
    const target = new URL(req.url());
    const row = { label, method: req.method(), destination: target.origin === url.origin ? "same-origin" : target.origin,
      path: target.pathname, queryKeys: [...target.searchParams.keys()].sort(), type: req.resourceType() };
    log.network.push(row);
    if (row.destination !== "same-origin" || !["GET", "HEAD", "OPTIONS"].includes(row.method) ||
      (target.pathname === "/" && row.queryKeys.some(k => k !== "_rsc"))) log.prohibited.push(row);
  });
  context.on("requestfailed", req => {
    const target = new URL(req.url());
    log.failed.push({ label, path: target.pathname, queryKeys: [...target.searchParams.keys()],
      code: req.failure()?.errorText, type: req.resourceType() });
  });
  context.on("response", res => {
    const target = new URL(res.url());
    if (res.status() >= 400) log.failed.push({ label, path: target.pathname, code: res.status(), type: res.request().resourceType() });
    if (target.origin === url.origin && target.pathname === "/" && target.searchParams.has("_rsc")) {
      log.refresh.push({ label, status: res.status(), cache: res.headers()["cache-control"] ?? null });
    }
  });
  return observe;
}
async function open(context, url, observe) {
  const page = observe(await context.newPage());
  const response = await page.goto(url.href, { waitUntil: "networkidle", timeout: bootTimeout });
  assert.equal(response?.status(), 200);
  assert.match(response.headers()["cache-control"], /no-store/);
  await heading(page, dests[0][2]).waitFor();
  await page.locator(".category-ranking").first().waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => true));
  return page;
}
async function geometry(page, mobile, destination) {
  assert.equal(await page.locator('[role="dialog"]:visible').count(), 0, "Overlay remained after " + destination);
  const result = await page.evaluate(({ mobile }) => {
    const visible = el => el instanceof HTMLElement && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
    const nodes = [...document.querySelectorAll('main :is(button,input,select,textarea,summary,a[href],[role="tab"])')]
      .filter(el => visible(el) && !el.matches(":disabled,[aria-disabled=true]") && !el.closest("[inert],[aria-hidden=true]"));
    if (!nodes.length) return { empty: true };
    const scroller = document.scrollingElement;
    const bounds = el => el.getBoundingClientRect();
    const nav = mobile ? document.querySelector(".mobile-nav") : null;
    const sticky = document.querySelector(".masthead");
    const samples = [nodes[0], nodes[Math.floor(nodes.length / 2)], nodes.at(-1)].map((el, i) => {
      if (i === 2) scroller.scrollTop = scroller.scrollHeight;
      else el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      const rect = bounds(el);
      const safeTop = sticky && visible(sticky) ? Math.max(0, bounds(sticky).bottom) : 0;
      const safeBottom = nav && visible(nav) ? Math.min(innerHeight, bounds(nav).top) : innerHeight;
      const x = Math.min(innerWidth - 1, Math.max(0, (rect.left + rect.right) / 2));
      const y = Math.min(innerHeight - 1, Math.max(0, (rect.top + rect.bottom) / 2));
      const hit = document.elementFromPoint(x, y);
      return { element: el.tagName, text: (el.getAttribute("aria-label") || (el.matches("input,select") ? el.labels?.[0]?.textContent : el.textContent) || el.title || "").trim().slice(0, 80),
        left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, safeTop, safeBottom,
        width: rect.width, height: rect.height, hit: el === hit || el.contains(hit),
        cover: hit && hit !== el && !el.contains(hit) ? hit.tagName + ":" + hit.className : undefined,
      };
    });
    scroller.scrollTop = 0;
    return { scrollWidth: document.documentElement.scrollWidth, viewport: innerWidth, samples };
  }, { mobile });
  assert.ok(!result.empty, destination + " has no real controls");
  assert.ok(result.scrollWidth <= result.viewport, "Document-level horizontal overflow in " + destination + ": " + JSON.stringify(result));
  for (const [index, s] of result.samples.entries()) {
    assert.ok(s.hit && s.width > 0 && s.height > 0 && s.left >= -1 && s.right <= result.viewport + 1 &&
      s.top >= s.safeTop - 1 && s.bottom <= s.safeBottom + 1, destination + " target " + index + " clipped/covered: " + JSON.stringify(s));
  }
  return result;
}
async function inspectMatrix(browser, url, evidence, log) {
  const failures = [];
  for (const [width, height] of widths) {
    const mobile = width <= 1120;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: mobile,
      isMobile: width <= 390, reducedMotion: "reduce", serviceWorkers: "block" });
    try {
      const page = await open(context, url, await listen(context, url, log, "matrix-" + width));
      const expectedButtons = mobile ? ["Home", "My Team", "Players", "Compare", "More"] : dests.map(d => d[1]);
      assert.equal(await nav(page, mobile).getByRole("button").count(), expectedButtons.length);
      for (const [i, name] of expectedButtons.entries()) {
        const item = nav(page, mobile).getByRole("button").nth(i);
        assert.equal(await item.and(button(nav(page, mobile), name)).count(), 1, "Incorrect nav order/name at " + width);
        if (mobile) {
          const box = await item.boundingBox();
          assert.ok(box && box.width >= 44 && box.height >= 44, name + " mobile target under 44×44");
        }
      }
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "dark");
      assert.equal(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches), true);
      const initiallySelected = button(nav(page, mobile), mobile ? "Home" : "Overview");
      assert.equal(await initiallySelected.getAttribute("aria-current"), "page");
      if (mobile) {
        const more = button(nav(page, mobile), "More");
        await more.focus();
        await more.press("Enter");
        await dialog(page).waitFor();
        for (const name of ["Fixtures", "Projections"]) {
          const box = await button(dialog(page), name).boundingBox();
          assert.ok(box && box.width >= 44 && box.height >= 44, name + " More target under 44×44");
        }
        await page.keyboard.press("Escape");
        await dialog(page).waitFor({ state: "hidden" });
        await focused(more, "More trigger after Escape");
        assert.ok(await more.evaluate(el => {
          const css = getComputedStyle(el);
          return el.matches(":focus-visible") && ((css.outlineStyle !== "none" && parseFloat(css.outlineWidth) > 0) || css.boxShadow !== "none");
        }), "No visible keyboard-focus indicator after Escape");
      }
      const appGuide = button(page, "Dashboard guide and data status");
      await appGuide.press("Enter");
      const guide = dialog(page).filter({ has: page.getByRole("heading", { name: "Dashboard guide" }) });
      await guide.waitFor();
      const guideText = await guide.innerText();
      for (const concept of [/forecast/i, /(?:histor|observed |recorded)/i, /DEFCON/i, /probabilit/i, /(?:sale price|selling price)/i, /transfer/i, /(?:on (?:this|your) device|local|browser)/i, /(?:clear|delet|remov)/i]) {
        assert.match(guideText, concept, "Guide omits a required concept");
      }
      await page.keyboard.press("Escape");
      await guide.waitFor({ state: "hidden" });
      await focused(appGuide, "Guide trigger after Escape");
      for (const [name] of dests) {
        try {
          await navigate(page, name, mobile);
          const result = await geometry(page, mobile, name);
          if (name === "Projections") {
            const filters = page.locator(".projections-panel .filters");
            assert.equal(await filters.count(), 1, "Fresh Forecasts filter controls missing");
            assert.ok((await filters.boundingBox()).y <= 350, "Fresh Forecasts filters start below first 350px");
          }
          log.geometry.push({ width, height, destination: name, ...result });
          if (["My Team", "Projections", "Fixtures"].includes(name) && [320, 1440].includes(width)) {
            await page.screenshot({ path: join(evidence, "A26-" + width + "-" + name.toLowerCase().replaceAll(" ", "-") + ".png") });
          }
        } catch (err) {
          await page.screenshot({ path: join(evidence, "A26-" + width + "-failure.png") });
          throw err;
        }
      }
      await navigate(page, "Home", mobile);
      if (width <= 390) {
        const boxes = await page.locator(".category-ranking").evaluateAll(els => els.map(el => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, right: r.right };
        }));
        assert.equal(boxes.length, 4);
        for (const i of [0, 2]) assert.ok(Math.abs(boxes[i].y - boxes[i + 1].y) < 1 &&
          boxes[i].x < boxes[i + 1].x && boxes[i].right <= boxes[i + 1].x + 1, "Home tables stopped fitting in two columns");
      }
      log.assertions.push({ id: "A26.matrix." + width, status: "pass" });
    } catch (err) {
      failures.push(err);
      log.assertions.push({ id: "A26.matrix." + width, status: "failed", message: err.message });
    } finally { await context.close(); }
  }
  if (failures.length) throw new AggregateError(failures, failures.map(err => err.message).join("; "));
}

function opponents(season, team, gw) {
  return season.fixtures.filter(f => f.gw === gw && (f.home === team || f.away === team))
    .map(f => f.home === team ? f.away + " (H)" : f.home + " (A)").join(" · ");
}
const stringGrade = n => n >= .8 ? "1" : n >= .6 ? "2" : n >= .4 ? "3" : n >= .2 ? "4" : "5";
async function selectFinderOutgoing(page, player, touch = false) {
  const search = page.getByLabel("Player to replace", { exact: true });
  await search.fill(player.name);
  await uiClick(button(page.locator(".transfer-panel .search-results"), new RegExp("^" + rx(player.name) + "\\s*" + rx(player.team) + "\\b", "i")), touch);
}
async function captureA09(browser, url, dir, input, log) {
  const { season } = input;
  const gw = season.nextGameweek;
  const player = season.players.find(p => p.name === "Raya" && p.team === "ARS");
  assert.ok(player && season.fixtureCoverage[gw] === "complete");
  const expected = opponents(season, player.team, gw);
  assert.ok(expected && !expected.includes(" · "), "A09 controlled baseline requires one known Raya fixture");
  const match = season.teamChances.find(p => p.gw === gw && p.team === player.team);
  assert.ok(match && Number.isFinite(match.cleanSheet) && Number.isFinite(match.toScore));
  for (const [width, height] of [[390, 844], [1440, 1000]]) {
    const touch = width === 390;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, serviceWorkers: "block" });
    try {
      const page = await open(context, url, await listen(context, url, log, "A09-" + width));
      for (const [title, metric] of [["Clean sheet", "cleanSheet"], ["To score", "toScore"]]) {
        const top = season.teamChances.filter(row => row.gw === gw)
          .sort((a, b) => b[metric] - a[metric] || a.team.localeCompare(b.team)).slice(0, 6);
        assert.equal(top.length, 6);
        const actual = await page.getByRole("table", { name: title, exact: true }).locator("tbody tr").evaluateAll(rows => rows.map(row =>
          [row.querySelector(".category-identity strong")?.textContent, row.querySelector(".category-identity small")?.textContent,
            row.querySelector(".category-value")?.textContent]));
        assert.deepEqual(actual, top.map(row => [row.team, row.opponent + (row.atHome ? " (H)" : " (A)"), Math.round(row[metric] * 100) + "%"]));
      }
      const captainRows = page.locator(".captain-picks li");
      assert.equal(await captainRows.count(), 5, "Captain fixture surfaces missing");
      for (const row of await captainRows.all()) {
        const team = (await row.locator(".pick-name small").innerText()).split("·")[0].trim();
        const label = opponents(season, team, gw);
        assert.ok(label, "Unexpected non-scheduled captain test fixture");
        assert.equal((await row.locator(".opponent").innerText()).trim(), label);
      }
      await uiClick(button(page, "Find a player"), touch);
      const lookup = dialog(page).getByRole("textbox", { name: "Player name or club code" });
      await lookup.fill(player.fullName);
      await lookup.press("Enter");
      const profile = page.getByRole("dialog", { name: player.fullName, exact: true });
      await profile.locator(".upcoming span").filter({ hasText: "GW" + gw }).getByText(expected, { exact: true }).waitFor();
      await uiClick(button(profile, "Close"), touch);
      await profile.waitFor({ state: "hidden" });

      // During T04 the old direct mobile Projections control is the intended
      // state; the final A26 matrix independently requires More -> Projections.
      const directForecast = button(nav(page, touch), "Projections");
      if (touch && await directForecast.count()) await uiClick(directForecast, true);
      else await navigate(page, "Projections", touch);
      await page.getByLabel("Search projections", { exact: true }).fill(player.name);
      const forecast = page.locator(".projection-row").filter({ has: page.getByText(player.name, { exact: true }) });
      await forecast.locator(".projection-opponent").first().waitFor();
      assert.equal((await forecast.locator(".projection-opponent").first().innerText()).trim(), expected);
      if (touch && await button(nav(page, true), "Overview").count()) {
        await uiClick(button(nav(page, true), "Overview"), true); // T04 mobile name before T07 cutover.
        await heading(page, dests[0][2]).waitFor();
      } else await navigate(page, "Home", touch);
      await uiClick(button(page, "Open Transfer Finder"), touch);
      await selectFinderOutgoing(page, player, touch);
      const hold = page.locator(".transfer-result").filter({ hasText: /hold current player/i });
      assert.equal((await hold.locator(".transfer-fixtures small").first().innerText()).trim(), "GW" + gw + " " + expected);

      await navigate(page, "Fixtures", touch);
      const group = page.getByRole("group", { name: "Fixture view", exact: true });
      const club = page.getByRole("article", { name: player.team + " fixtures", exact: true });
      const row = club.locator('[aria-label="GW' + gw + '"]');
      for (const [view, ease] of [["Overall", (match.toScore + match.cleanSheet) / 2], ["Attack", match.toScore],
        ["Defence", match.cleanSheet], ["Swings", (match.toScore + match.cleanSheet) / 2]]) {
        const mode = button(group, view);
        await uiClick(mode, touch);
        assert.equal(await mode.getAttribute("aria-pressed"), "true");
        await row.getByText(expected, { exact: true }).waitFor();
        assert.equal(await row.locator("[data-grade]").getAttribute("data-grade"), stringGrade(ease));
      }
      await uiClick(button(club, player.team), touch);
      const detail = page.getByRole("region", { name: player.team + " probability details", exact: true });
      await detail.waitFor();
      await detail.getByText("To score: " + (match.toScore * 100).toFixed(1) + "%", { exact: true }).first().waitFor();
      await detail.getByText("Clean sheet: " + (match.cleanSheet * 100).toFixed(1) + "%", { exact: true }).first().waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "Fixture planner document overflow");
      await page.screenshot({ path: join(dir, "A09-integrated-" + width + ".png") });
      log.assertions.push({ id: "A09.integrated." + width, status: "pass" });
    } finally { await context.close(); }
  }
}

// Persist the same shape emitted by the actual ingestion after a coverage
// failure; do not patch components or runtime selectors. A02 independently
// verifies real CLI download failures. These variants exercise their mounted read.
function fixtureEdgeInput(original, variant) {
  assert.ok(["double", "incomplete", "last", "finished"].includes(variant));
  const starts = variant === "last" || variant === "finished" ? 38 : 37;
  const raya = original.season.players.find(p => p.name === "Raya" && p.team === "ARS");
  assert.ok(raya);
  const modified = nearEndInputs(original, starts, raya.id);
  const { season } = modified;
  const clubs = new Set(season.players.map(p => p.team));
  for (const club of ["ARS", "BRE", "COV", "AVL"]) assert.ok(clubs.has(club), "Expected pinned club " + club);
  const pair = (gw, id, home, away, attack, defence) => {
    const matchId = "qa-edge-" + gw + "-" + id;
    return { fixture: { gw, matchId, home, away }, model: [
      { gw, matchId, team: home, opponent: away, atHome: true, toScore: attack, cleanSheet: defence },
      { gw, matchId, team: away, opponent: home, atHome: false, toScore: 1 - defence, cleanSheet: 1 - attack },
    ] };
  };
  const a = pair(37, "a", "ARS", "BRE", .8, .8);
  // ARS is on the away side, with 20% for both metrics.
  const b = pair(37, "b", "COV", "ARS", .8, .8);
  Object.assign(b.model[1], { toScore: .2, cleanSheet: .2 });
  const c = pair(38, "c", "BRE", "COV", .65, .35);
  const last = pair(38, "last", "ARS", "BRE", .65, .35);
  if (variant === "double" || variant === "incomplete") {
    const partial = variant === "incomplete";
    season.fixtureCoverage = { 37: "complete", 38: "unknown" };
    season.fixtures = [a.fixture, b.fixture, ...(partial ? [c.fixture] : [])];
    season.teamChances = [...a.model, ...(partial ? c.model : b.model)];
  } else if (variant === "last") {
    season.fixtureCoverage = { 38: "complete" };
    season.fixtures = [last.fixture];
    season.teamChances = last.model;
  } else {
    Object.assign(season, { nextGameweek: null, snapshotGameweek: 38, deadline: null,
      fixtures: [], teamChances: [], fixtureCoverage: {} });
    modified.csv = "";
  }
  // Strictly newer than the normal/GW37/GW38 A26 variants and preceding
  // edge scenarios, while still fresh, so the real source chooser selects it.
  const offset = 60_000 + 1_000 * ["double", "incomplete", "last", "finished"].indexOf(variant);
  season.updatedAt = new Date(Date.parse(original.season.updatedAt) + offset).toISOString();
  season.sourceCommit = digest("A09 private test snapshot " + variant).slice(0, 40);
  modified.meta = [{ sha: digest("A09 " + variant + modified.csv).slice(0, 40),
    commit: { committer: { date: season.updatedAt } } }];
  return modified;
}
async function captureFixtureEdges(browser, url, evidence, files, log) {
  for (const variant of ["double", "incomplete", "last", "finished"]) {
    const input = fixtureEdgeInput(files.input, variant);
    log.variants.push({ check: "A09", variant, digest: await files.change(input) });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 },
      hasTouch: true, isMobile: true, reducedMotion: "reduce", serviceWorkers: "block" });
    let page;
    try {
      page = await open(context, url, await listen(context, url, log, "A09-edge-" + variant));
      await navigate(page, "Fixtures", true);
      const planner = page.getByRole("region", { name: "Fixture planner", exact: true });
      const arsenal = planner.getByRole("article", { name: "ARS fixtures", exact: true });
      const villa = planner.getByRole("article", { name: "AVL fixtures", exact: true });
      if (variant === "finished") {
        await planner.getByText("No upcoming gameweeks. There are no forward fixtures to grade.", { exact: true }).waitFor();
        assert.equal(await planner.getByRole("article").count(), 0);
        assert.equal(await planner.getByLabel(/^Gameweeks to show/).count(), 0);
        assert.equal(await planner.locator("[data-grade]").count(), 0);
      } else if (variant === "last") {
        await arsenal.locator('[aria-label="GW38"]').getByText("BRE (H)", { exact: true }).waitFor();
        assert.deepEqual(await planner.getByLabel(/^Gameweeks to show/).locator("option").evaluateAll(options => options.map(o => o.value)), ["1"]);
        assert.equal(await planner.locator('[aria-label="GW37"],[aria-label="GW39"]').count(), 0);
        await uiClick(button(planner.getByRole("group", { name: "Fixture view" }), "Swings"), true);
        await arsenal.getByText("Fewer than four upcoming weeks.", { exact: true }).waitFor();
      } else {
        const partial = variant === "incomplete";
        const gw37 = arsenal.locator('[aria-label="GW37"]');
        await gw37.getByText("BRE (H)", { exact: true }).waitFor();
        await gw37.getByText("COV (A)", { exact: true }).waitFor();
        assert.deepEqual(await gw37.locator("[data-grade]").evaluateAll(els => els.map(e => e.getAttribute("data-grade"))),
          ["1", partial ? "unknown" : "4"], "Wrong double grades or missing model treated as a known grade");
        assert.equal(await gw37.getByText("Blank", { exact: true }).count(), 0);
        await villa.locator('[aria-label="GW37"]').getByText("Blank", { exact: true }).waitFor();
        const missing = planner.locator('[aria-label="GW38"]');
        assert.equal(await missing.count(), 20);
        assert.equal(await missing.getByText("Blank", { exact: true }).count(), 0, "Unavailable schedule must never become Blank");
        assert.equal(await missing.getByText("Unknown", { exact: true }).count(), partial ? 18 : 20);
        if (partial) {
          const brentford = planner.getByRole("article", { name: "BRE fixtures", exact: true });
          await brentford.locator('[aria-label="GW38"]').getByText("Partial schedule", { exact: true }).waitFor();
          await uiClick(button(brentford, "BRE"), true);
          const details = page.getByRole("region", { name: "BRE probability details" });
          await details.getByText("Overall week ease: Unknown", { exact: true }).waitFor();
          await details.getByText("Known fixture(s) only; the full round is not verified.", { exact: true }).waitFor();
        }
        await uiClick(button(arsenal, "ARS"), true);
        const details = page.getByRole("region", { name: "ARS probability details", exact: true });
        for (const name of ["To score: 80.0%", "Clean sheet: 80.0%",
          partial ? "To score: Unknown" : "To score: 20.0%",
          partial ? "Clean sheet: Unknown" : "Clean sheet: 20.0%"]) {
          await details.getByText(name, { exact: true }).first().waitFor();
        }
        await details.getByText("Overall week ease: " + (partial ? "Unknown" : "50.0%") + " · mean across all fixtures", { exact: true }).waitFor();
        await page.screenshot({ path: join(evidence, "A09-edge-" + variant + "-planner.png") });
        if (!partial) {
          // The same confirmed double, blank and unaudited round must reach
          // actual consumer surfaces, not a separate calculation in this test.
          const ray = input.season.players.find(p => p.name === "Raya" && p.team === "ARS");
          const avl = input.season.players.find(p => p.team === "AVL" &&
            input.season.players.filter(q => q.fullName === p.fullName && q.name === p.name).length === 1 &&
            input.season.players.filter(q => q.name === p.name).length === 1 && p.price != null);
          assert.ok(ray && avl);
          for (const [player, expected] of [[ray, "BRE (H) · COV (A)"], [avl, "Blank"]]) {
            await uiClick(button(page, "Find a player"), true);
            const field = dialog(page).getByRole("textbox", { name: "Player name or club code" });
            await field.fill(player.fullName);
            await field.press("Enter");
            const profile = page.getByRole("dialog", { name: player.fullName, exact: true });
            await profile.locator(".upcoming > span").filter({ hasText: "GW37" }).getByText(expected, { exact: true }).waitFor();
            await profile.locator(".upcoming > span").filter({ hasText: "GW38" }).getByText("Unknown", { exact: true }).waitFor();
            await uiClick(button(profile, "Close"), true);
            await profile.waitFor({ state: "hidden" });
          }
          await navigate(page, "Projections", true);
          for (const [player, expected] of [[ray, "BRE (H) · COV (A)"], [avl, "Blank"]]) {
            await page.getByLabel("Search projections", { exact: true }).fill(player.name);
            const row = page.locator(".projection-row").filter({ has: page.getByText(player.name, { exact: true }) });
            await row.locator(".projection-opponent").first().waitFor();
            assert.deepEqual(await row.locator(".projection-opponent").evaluateAll(els => els.map(e => e.textContent)), [expected, "Unknown"]);
          }
          await navigate(page, "Home", true);
          await uiClick(button(page, "Open Transfer Finder"), true);
          await selectFinderOutgoing(page, ray, true);
          const horizon = page.locator(".transfer-panel").getByLabel(/^Forecast window/);
          await horizon.selectOption("2");
          const hold = page.locator(".transfer-result").filter({ hasText: /hold current player/i });
          assert.deepEqual(await hold.locator(".transfer-fixtures small").evaluateAll(els => els.map(e => e.textContent)),
            ["GW37 BRE (H) · COV (A)", "GW38 Unknown"]);
          await page.screenshot({ path: join(evidence, "A09-edge-double-finder.png") });
        }
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.screenshot({ path: join(evidence, "A09-edge-" + variant + ".png") });
      log.assertions.push({ id: "A09.integrated.edge." + variant, status: "pass" });
    } catch (err) {
      if (page && !page.isClosed()) await page.screenshot({ path: join(evidence, "A09-edge-" + variant + "-failure.png"), timeout: 5000 }).catch(() => {});
      throw err;
    } finally { await context.close(); }
  }
}

async function watchSurface(root, player, label, leg, { key = false, touch = false, disappears = false } = {}) {
  const name = rx(player.name), club = rx(player.team);
  let target = button(root, leg === "add"
    ? new RegExp("^(Watch " + name + " \\(" + club + "\\)|Add " + name + "(?: \\(" + club + "\\))? to watchlist)$", "i")
    : new RegExp("^(Unwatch " + name + " \\(" + club + "\\)|Remove " + name + "(?: \\(" + club + "\\))? from watchlist)$", "i"));
  await target.waitFor();
  assert.equal(await target.getAttribute("aria-pressed"), leg === "add" ? "false" : "true", label + " wrong pressed state");
  assert.equal(await target.evaluate(el => el.parentElement.closest("button") === null), true, label + " nested button");
  if (key) await target.press("Space");
  else await uiClick(target, touch);
  if (disappears) { await target.waitFor({ state: "hidden" }); return; }
  target = button(root, leg === "remove"
    ? new RegExp("^(Watch " + name + " \\(" + club + "\\)|Add " + name + "(?: \\(" + club + "\\))? to watchlist)$", "i")
    : new RegExp("^(Unwatch " + name + " \\(" + club + "\\)|Remove " + name + "(?: \\(" + club + "\\))? from watchlist)$", "i"));
  await target.waitFor();
  assert.equal(await target.getAttribute("aria-pressed"), leg === "add" ? "true" : "false");
}
async function checkWatchSurfaces(browser, url, dir, { season }, log) {
  const player = season.players.find(p => p.name === "Raya" && p.team === "ARS");
  assert.ok(player);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
  try {
    const page = await open(context, url, await listen(context, url, log, "A13-surfaces"));
    await navigate(page, "Players", true);
    await page.getByLabel("Search players", { exact: true }).fill(player.name);
    const row = page.locator(".player-table-row").filter({ has: page.getByText(player.name, { exact: true }) });
    await watchSurface(row, player, "Explorer", "add", { key: true });
    await uiClick(row.locator(".player-name"), true);
    const profile = page.getByRole("dialog", { name: player.fullName, exact: true });
    await watchSurface(profile, player, "Profile", "remove", { touch: true });
    await uiClick(button(profile, "Close"), true);
    assert.equal(await button(row, "Watch " + player.name + " (" + player.team + ")").getAttribute("aria-pressed"), "false");

    await navigate(page, "Projections", true);
    await page.getByLabel("Search projections", { exact: true }).fill(player.name);
    const forecast = page.locator(".projection-row").filter({ has: page.getByText(player.name, { exact: true }) });
    await watchSurface(forecast, player, "Forecast row", "add", { touch: true });
    await uiClick(button(forecast, "Compare +"), true);
    await heading(page, dests[3][2]).waitFor();
    const selection = page.locator(".selection:not(.vacant)").filter({ has: page.getByText(player.name, { exact: true }) });
    await watchSurface(selection, player, "Compare selection", "remove", { touch: true });

    await navigate(page, "Home", true);
    const captain = page.locator(".captain-picks li").first();
    const name = (await captain.locator(".pick-name strong").innerText()).trim(), team = (await captain.locator(".pick-name small").innerText()).split("·")[0].trim();
    await captain.locator("summary").tap();
    await watchSurface(captain, { name, team }, "Captain", "add", { touch: true });
    await watchSurface(captain, { name, team }, "Captain", "remove", { touch: true });

    await uiClick(button(page, "Open Transfer Finder"), true);
    await selectFinderOutgoing(page, player, true);
    const hold = page.locator(".transfer-result").filter({ hasText: /hold current player/i });
    await hold.locator("summary").tap();
    await watchSurface(hold, player, "Finder", "add", { touch: true });
    await watchSurface(hold, player, "Finder", "remove", { touch: true });

    await navigate(page, "Players", true);
    await uiClick(button(page.getByRole("main"), "Hidden Gems"), true);
    const gems = page.getByRole("region", { name: "Hidden Gems", exact: true });
    const gem = gems.getByRole("listitem").first();
    const gemName = (await gem.locator("header strong").innerText()).replace(/^\d+\. /, "").trim();
    const gemTeam = (await gem.locator("header small").innerText()).split("·")[0].trim();
    await watchSurface(gem, { name: gemName, team: gemTeam }, "Hidden Gems", "add", { touch: true });
    const list = await watchlist(page);
    assert.equal(await list.locator("[data-watch-id]").count(), 1);
    await list.getByText(gemName, { exact: true }).waitFor();
    await page.reload({ waitUntil: "networkidle", timeout: bootTimeout });
    const persisted = await watchlist(page);
    await persisted.getByText(gemName, { exact: true }).waitFor();
    await page.screenshot({ path: join(dir, "A13-integrated-stars-reload.png") });
    // Removing the last row intentionally replaces its button with an empty state.
    await watchSurface(persisted, { name: gemName, team: gemTeam }, "Watchlist", "remove", { key: true, disappears: true });
    await persisted.getByText(/No watched players yet/i).waitFor();
    await focused(persisted.getByRole("heading", { name: /^Watchlist/i }), "Watchlist heading after final removal");
    assert.deepEqual(await idbWatch(page), []);
    log.assertions.push({ id: "A13.integrated.allNamedWatchSurfaces", status: "pass" });
  } finally { await context.close(); }
}

async function idbStore(page, store) {
  return page.evaluate(async storeName => {
    const name = "fpl-knights";
    if (!(await indexedDB.databases()).some(db => db.name === name && db.version === 1)) throw Error("Expected live IDB v1");
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, "readonly");
        const request = tx.objectStore(storeName).getAll();
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, store);
}
const idbWatch = page => idbStore(page, "watch");
async function watchlist(page) {
  await navigate(page, "Players", true);
  await uiClick(button(page.getByRole("main"), /^Watchlist(?:\s+\(?\d+\)?)?$/i), true);
  const list = page.getByRole("region", { name: "Watchlist", exact: true });
  await list.waitFor();
  return list;
}
async function expectCount(locator, count, label) {
  assert.equal(await locator.count(), count, label);
}
async function advanceRefresh(page) {
  const [response] = await Promise.all([
    page.waitForResponse(r => {
      const target = new URL(r.url());
      return target.pathname === "/" && target.searchParams.has("_rsc") && r.status() === 200;
    }, { timeout: bootTimeout }),
    page.clock.fastForward(301_000),
  ]);
  assert.equal(await response.finished(), null, "Refresh fired but was cancelled before completing");
  assert.match(response.headers()["cache-control"], /no-store/);
  await page.waitForLoadState("networkidle");
}
async function combined(browser, url, evidence, files, log) {
  const original = files.input;
  const player = original.season.players.find(p => p.name === "Raya" && p.team === "ARS");
  assert.ok(player && original.season.players.filter(p => p.fullName === player.fullName).length === 1,
    "Pinned Raya test identity missing or ambiguous");
  const gw37 = nearEndInputs(original, 37, player.id), gw38 = nearEndInputs(original, 38, player.id);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    reducedMotion: "reduce", serviceWorkers: "block" });
  const observe = await listen(context, url, log, "combined");
  let page;
  try {
    log.variants.push({ gw: 37, digest: await files.change(gw37) });
    page = observe(await context.newPage());
    await page.clock.install({ time: new Date() });
    assert.equal((await page.goto(url.href, { waitUntil: "networkidle", timeout: bootTimeout })).status(), 200);
    await page.getByRole("heading", { name: "Gameweek 37", exact: true }).waitFor();
    const peer = await open(context, url, observe);
    const peerList = await watchlist(peer);
    await peerList.getByText(/no watched players yet/i).waitFor();
    await uiClick(button(page, "Find a player"), true);
    await dialog(page).getByRole("textbox", { name: "Player name or club code" }).fill(player.fullName);
    await dialog(page).getByRole("textbox", { name: "Player name or club code" }).press("Enter");
    const profile = page.getByRole("dialog", { name: player.fullName, exact: true });
    await profile.waitFor();
    assert.equal(await page.getByRole("dialog").count(), 1, "Search Enter must only open one profile");
    await profile.getByText(/doubtful/i).first().waitFor();
    const star = button(profile, "Watch " + player.name + " (" + player.team + ")");
    assert.equal(await star.getAttribute("aria-pressed"), "false");
    const box = await star.boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, "Profile watch target under 44×44");
    await uiClick(star, true);
    const unwatch = button(profile, "Unwatch " + player.name + " (" + player.team + ")");
    await unwatch.waitFor();
    assert.equal(await unwatch.getAttribute("aria-pressed"), "true");
    const rowSelector = '[data-watch-id="' + player.id + '"]';
    await peerList.locator(rowSelector).waitFor();
    assert.equal(await peerList.locator(rowSelector).count(), 1);
    assert.match(await peerList.locator(rowSelector).innerText(), /doubtful/i);
    await uiClick(button(profile, "Close"), true);
    await profile.waitFor({ state: "hidden" });
    const second = original.season.players.find(p => p.id !== player.id && p.team === player.team &&
      p.position === "Defender" && original.season.players.filter(q => q.name === p.name && q.team === p.team).length === 1);
    assert.ok(second, "Independent watchlist record missing in controlled roster");
    await navigate(page, "Players", true);
    await page.getByLabel("Search players", { exact: true }).fill(second.fullName);
    const secondExplorer = page.locator(".player-table-row").filter({ has: page.getByText(second.name, { exact: true }) });
    await watchSurface(secondExplorer, second, "Second watch record", "add", { touch: true });
    const secondSelector = '[data-watch-id="' + second.id + '"]';
    await peerList.locator(secondSelector).waitFor();
    const before = await idbWatch(page);
    assert.equal(before.length, 2);
    assert.equal(before.find(r => r.playerId === player.id)?.baseline.status, "d");
    log.assertions.push({ id: "A26.combined.addDoubtfulAndCrossTab", status: "pass" });
    await navigate(page, "Home", true);
    const homeFinder = button(page, "Open Transfer Finder");
    await uiClick(homeFinder, true);
    await heading(page, dests.at(-1)[2]).waitFor();
    const search = page.getByLabel("Player to replace", { exact: true });
    await search.fill(player.name);
    const result = button(page.locator(".transfer-panel .search-results"), new RegExp("^" + rx(player.name) + "\\s*" + rx(player.team) + "\\b", "i"));
    await uiClick(result, true);
    const horizon = page.locator(".transfer-panel").getByLabel(/^Forecast window/);
    assert.deepEqual(await horizon.locator("option").evaluateAll(options => options.map(o => o.value)), ["1", "2"], "GW37 should offer exactly two windows");
    await horizon.selectOption("2");
    assert.equal(await horizon.inputValue(), "2");
    const hold = page.locator(".transfer-result").filter({ hasText: /hold current player/i });
    assert.equal(await hold.locator(".transfer-fixtures small").count(), 2, "Selected 2-GW hold should display two fixture cells");
    await page.screenshot({ path: join(evidence, "A26-synthetic-gw37-finder.png") });
    const startRefresh = log.refresh.length;
    log.variants.push({ gw: 38, digest: await files.change(gw38) });
    // Cross the real client refresh interval without forcing a reload or calling Next internals.
    await advanceRefresh(page);
    await page.getByRole("heading", { name: /^GW38\s*[·•]\s*1-week forecast$/i }).waitFor({ timeout: bootTimeout });
    await heading(page, dests.at(-1)[2]).waitFor();
    assert.ok(log.refresh.slice(startRefresh).some(r => r.status === 200), "No actual RSC refresh was observed");
    assert.deepEqual(await horizon.locator("option").evaluateAll(options => options.map(o => o.value)), ["1"]);
    assert.equal(await horizon.inputValue(), "1");
    assert.equal(await hold.locator(".transfer-fixtures small").count(), 1);
    await page.screenshot({ path: join(evidence, "A26-synthetic-gw38-finder.png") });
    log.assertions.push({ id: "A26.combined.gwRefreshClampsWithoutNavigation", status: "pass" });

    const list = await watchlist(page);
    const watched = list.locator(rowSelector);
    await watched.waitFor();
    const newWindow = watched.getByText("New window", { exact: true });
    assert.equal(await newWindow.count(), 2, "Watch baselines must not compare unlike windows");
    for (const value of ["+£0.2m", "+1.5 pp", "Doubtful → Injured"])
      await watched.getByText(value, { exact: true }).waitFor();
    await advanceRefresh(page); // another real refresh must not mark either player reviewed
    await page.waitForFunction(() => document.querySelectorAll('[data-watch-id]').length === 2);
    assert.deepEqual(await idbWatch(page), before, "Automatic refresh implicitly marked a baseline reviewed");
    const review = button(watched, "Mark " + player.name + " reviewed");
    // Let real put complete at the request boundary, then abort its readwrite
    // transaction before commit. Test only this disposable browser context.
    await page.evaluate(() => {
      const proto = IDBObjectStore.prototype;
      const put = proto.put;
      document.documentElement.dataset.qaAbortedWatchPut = "0";
      proto.put = function (...args) {
        const result = put.apply(this, args);
        if (this.name === "watch" && this.transaction.mode === "readwrite") {
          proto.put = put;
          result.addEventListener("success", () => {
            this.transaction.abort();
            document.documentElement.dataset.qaAbortedWatchPut = "1";
          }, { once: true });
        }
        return result;
      };
    });
    await review.press("Enter");
    await list.getByRole("status").filter({ hasText: /review failed.*previous baselines.*retry/i }).waitFor();
    assert.equal(await page.locator("html").getAttribute("data-qa-aborted-watch-put"), "1", "Failure did not reach the real watch transaction");
    assert.deepEqual(await idbWatch(page), before, "A failed review changed durable data");
    assert.equal(await newWindow.count(), 2, "A failed review must not clear New window");
    await focused(review, "Review after failed transaction");
    await page.screenshot({ path: join(evidence, "A26-synthetic-rejected-review.png") });
    await page.reload({ waitUntil: "networkidle", timeout: bootTimeout });
    await heading(page, dests[0][2]).waitFor();
    assert.equal(filename(page), "/");
    const after = await watchlist(page);
    await after.locator(rowSelector).waitFor();
    assert.deepEqual(await idbWatch(page), before, "Reload changed the committed watch snapshot");
    assert.equal(await after.locator(rowSelector).getByText("New window", { exact: true }).count(), 2);
    assert.equal(await after.getByText(/review failed/i).count(), 0, "Transient error survived reload");
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0, "Unexpected secondary storage");
    await page.screenshot({ path: join(evidence, "A26-synthetic-reload-watch.png") });
    log.assertions.push({ id: "A26.combined.rejectDurableWriteAndReload", status: "pass" });
    const filter = after.getByRole("textbox", { name: "Filter watchlist", exact: true });
    await filter.fill(player.fullName);
    assert.equal(await after.locator("[data-watch-id]").count(), 1);
    await uiClick(button(after, "Mark reviewed (1 shown)"), true);
    await after.getByRole("status").filter({ hasText: /Reviewed 1 player\./ }).waitFor();
    assert.equal(await after.locator(rowSelector).getByText("New window", { exact: true }).count(), 0);
    await filter.fill("");
    assert.equal(await after.locator(secondSelector).getByText("New window", { exact: true }).count(), 2);
    const saved = await idbWatch(page);
    assert.deepEqual(saved.find(r => r.playerId === second.id), before.find(r => r.playerId === second.id), "Review of filtered row changed hidden baseline");
    assert.equal(saved.find(r => r.playerId === player.id)?.addedAt, before.find(r => r.playerId === player.id)?.addedAt);
    assert.equal(saved.find(r => r.playerId === player.id)?.baseline.price10, 52);
    log.assertions.push({ id: "A13.integrated.deltasAndScopedReview", status: "pass" });

    const privateContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
    try {
      const unrelated = await open(privateContext, url, await listen(privateContext, url, log, "isolated-browser"));
      const unrelatedList = await watchlist(unrelated);
      await unrelatedList.getByText(/no watched players yet/i).waitFor();
      await expectCount(unrelatedList.locator(rowSelector), 0, "Watch state leaked to a separate browser");
    } finally { await privateContext.close(); }
    log.assertions.push({ id: "A26.combined.privateBrowserIsolated", status: "pass" });
  } catch (err) {
    if (page && !page.isClosed()) await page.screenshot({ path: join(evidence, "A26-combined-failure.png"), timeout: 5000 }).catch(() => {});
    throw err;
  } finally { await context.close(); }
}

const innerControl = (page, name) => page.getByRole("main").getByRole("button", { name, exact: true })
  .or(page.getByRole("main").getByRole("tab", { name, exact: true }));
const trackedPanel = page => page.getByRole("region", { name: "Tracked decisions", exact: true });
async function openTeamTab(page, tab) {
  await navigate(page, "My Team", true);
  await uiClick(innerControl(page, tab), true);
}
function plannerLabel(input, id) {
  const player = input.season.players.find(p => p.id === id);
  assert.ok(player && player.name === "Planner " + String(id).padStart(2, "0"), "Expected the frozen planner fixture");
  return player.name + " (" + player.team + ")";
}
async function qASaveTeam(page, input) {
  await openTeamTab(page, "Squad");
  await uiClick(button(page.getByRole("main"), "Build squad"), true);
  for (const id of input.ids) {
    await page.getByLabel("Search squad players", { exact: true }).fill(input.season.players.find(p => p.id === id).name);
    await uiClick(button(page.getByRole("main"), "Add " + plannerLabel(input, id)), true);
  }
  await page.getByText("Financial inputs (optional)", { exact: true }).tap();
  await page.getByLabel("Bank (£m)", { exact: true }).fill("0.4");
  await page.getByLabel("Free transfers", { exact: true }).fill("0");
  for (const id of input.ids) await page.getByLabel("Actual sale price (£m) · " + plannerLabel(input, id), { exact: true }).fill("5.0");
  await uiClick(button(page, "Confirm finances for GW37"), true);
  await uiClick(button(page, "Save team"), true);
  await page.getByRole("list", { name: "Saved squad", exact: true }).waitFor();
  const rows = await idbStore(page, "teams");
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].ids, input.ids);
  assert.equal(rows[0].bank10, 4);
  assert.equal(rows[0].ft, 0);
  assert.equal(rows[0].financeGW, 37);
}
const recommendation = page => page.getByRole("article", { name: "Top recommendation", exact: true });
const transfers = page => page.getByRole("region", { name: "Personalised transfers", exact: true });
async function calc(page) {
  await uiClick(button(transfers(page), "Calculate transfers"), true);
  await recommendation(page).waitFor({ timeout: bootTimeout });
  return recommendation(page);
}
async function commitIdea(page, rec, n) {
  await uiClick(button(rec, "Track this decision"), true);
  await page.waitForFunction(expected => Number(document.documentElement.dataset.qaIdeaWrites) === expected, n, { timeout: 8000 });
  await transfers(page).getByRole("status").filter({ hasText: /decision tracked.*no transfer was executed/i }).waitFor();
  await page.waitForFunction(el => !el.disabled, await button(rec, "Track this decision").elementHandle(), { timeout: 5000 });
  return idbStore(page, "ideas");
}

/** Scope A25 to the planner harness's real, fresh GW37 server and frozen 15.
 * Private data is exercised only inside a new browser context. No live lookup.
 */
export async function checkTrackedApp({ url, evidence, input }) {
  const target = loopback(url), dir = join(await realpath(evidence), "tracked-app-" + randomUUID());
  await mkdir(dir);
  const log = { id: "A25.personalIntegrated", synthetic: true, network: [], errors: [], failed: [], prohibited: [],
    refresh: [], assertions: [], status: "failed" };
  const browser = await chromium.launch({ headless: true, executablePath: process.env.FK_QA_BROWSER || undefined,
    channel: process.env.FK_QA_BROWSER ? undefined : process.env.FK_QA_CHANNEL || undefined });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
  let page;
  try {
    assert.equal(input.target, 37);
    assert.deepEqual(input.ids, Array.from({ length: 15 }, (_, i) => i + 1));
    const observe = await listen(context, target, log, "A25");
    await context.addInitScript(() => {
      // Use the real request/transaction. Count writes without replacing their outcome.
      const native = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (names, mode, options) {
        const tx = native.call(this, names, mode, options);
        if (this.name === "fpl-knights" && mode === "readwrite" && (names === "ideas" || Array.isArray(names) && names.includes("ideas"))) {
          const html = document.documentElement;
          html.dataset.qaIdeaWrites = String(Number(html.dataset.qaIdeaWrites || "0") + 1);
        }
        return tx;
      };
    });
    page = observe(await context.newPage());
    const deadline = Date.parse(input.season.deadline);
    assert.ok(deadline > Date.now() && deadline < Date.now() + 24 * 3600_000);
    await page.clock.install({ time: new Date() });
    assert.equal((await page.goto(target.href, { waitUntil: "networkidle", timeout: bootTimeout })).status(), 200);
    await heading(page, dests[0][2]).waitFor();
    await openTeamTab(page, "Tracked decisions");
    await trackedPanel(page).getByText(/no tracked ideas this season/i).waitFor();
    await trackedPanel(page).getByText(/not included in site-wide accuracy/i).waitFor();
    assert.deepEqual(await idbStore(page, "ideas"), []);
    await qASaveTeam(page, input);
    await openTeamTab(page, "Transfers");
    let card = await calc(page);
    assert.equal(await card.getByText("Net vs hold", { exact: true }).locator("..").locator("dd").innerText(), "+2.00");
    const first = await commitIdea(page, card, 1);
    assert.equal(first.length, 1);
    assert.equal(first[0].targetGW, 37);
    assert.equal(first[0].horizon, 2);
    assert.equal(first[0].hit, 4);
    assert.deepEqual(first[0].out, [15]);
    assert.deepEqual(first[0].in, [16]);
    assert.deepEqual(first[0].original.map(w => w.score), [71, 69]);
    assert.deepEqual(first[0].proposed.map(w => w.score), [80, 66]);
    assert.deepEqual(await commitIdea(page, card, 2), first, "Duplicate decision changed durable identity or row bytes");
    await transfers(page).getByLabel(/^Forecast horizon/).selectOption("1");
    card = await calc(page);
    const two = await commitIdea(page, card, 3);
    assert.equal(two.length, 2);
    const another = two.find(row => row.ideaId !== first[0].ideaId);
    assert.ok(another && another.horizon === 1);
    log.assertions.push("A25.trackSameDecisionTwiceAndRetainDistinctHorizon");

    await openTeamTab(page, "Tracked decisions");
    const panel = trackedPanel(page);
    await panel.getByText(/pending checked results/i).first().waitFor();
    await uiClick(button(panel, "Remove tracked idea for GW37"), true);
    await uiClick(button(panel, "Cancel"), true);
    assert.deepEqual(await idbStore(page, "ideas"), two, "Cancel deleted or edited an idea");
    const savedTwoWeek = panel.getByText("See the saved lineups for GW37–GW38", { exact: true });
    await savedTwoWeek.tap();
    await savedTwoWeek.locator("..").getByText(/80\.0 projected pts/i).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: join(dir, "A25-synthetic-tracked.png") });
    await page.reload({ waitUntil: "networkidle", timeout: bootTimeout });
    await heading(page, dests[0][2]).waitFor();
    await openTeamTab(page, "Tracked decisions");
    await panel.getByText("See the saved lineups for GW37–GW38", { exact: true }).waitFor();
    assert.deepEqual(await idbStore(page, "ideas"), two, "Reload changed frozen lineups or privacy state");
    log.assertions.push("A25.mobileReopenCancelAndReload");

    await openTeamTab(page, "Transfers");
    card = await calc(page);
    await button(card, "Track this decision").waitFor();
    assert.equal(await button(card, "Track this decision").isEnabled(), true);
    await page.clock.setSystemTime(new Date(deadline));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.getByRole("status").filter({ hasText: /deadline has passed|deadline is closed/i }).first().waitFor();
    const atDeadline = button(transfers(page), "Track this decision");
    assert.ok(!(await atDeadline.count()) || await atDeadline.isDisabled(), "New tracking remained actionable at the exact trusted deadline");
    assert.deepEqual(await idbStore(page, "ideas"), two);
    log.assertions.push("A25.exactDeadlineWithholdsNewTracking");

    await openTeamTab(page, "Squad");
    await uiClick(button(page.getByRole("main"), "Edit team"), true);
    await uiClick(button(page.getByRole("main"), "Swap " + plannerLabel(input, 15)), true);
    await page.getByLabel("Search squad players", { exact: true }).fill("Planner 16");
    await uiClick(button(page.getByRole("main"), "Select " + plannerLabel(input, 16)), true);
    await uiClick(button(page.getByRole("main"), "Save team"), true);
    await page.getByRole("list", { name: "Saved squad", exact: true }).waitFor();
    const changedTeam = await idbStore(page, "teams");
    assert.equal(changedTeam.length, 1);
    assert.deepEqual(changedTeam[0].ids, [...input.ids.slice(0, -1), 16]);
    assert.deepEqual(await idbStore(page, "ideas"), two, "Squad editing retroactively changed recorded recommendation");
    await openTeamTab(page, "Tracked decisions");
    await uiClick(button(panel, "Remove tracked idea for GW37"), true);
    await uiClick(button(panel, "Confirm removal"), true);
    await panel.getByRole("status").filter({ hasText: /tracked idea removed/i }).waitFor();
    assert.deepEqual(await idbStore(page, "ideas"), first, "Deleting one idea removed or edited a different one");
    assert.deepEqual(await idbStore(page, "teams"), changedTeam);
    await page.waitForLoadState("networkidle");
    assert.deepEqual(log.prohibited, []);
    assert.deepEqual(log.errors, []);
    assert.deepEqual(log.failed, []);
    log.assertions.push("A25.squadEditPreservesDecisionAndRemoveExactlyOne");
    log.status = "passed";
  } catch (err) {
    log.failure = err.message;
    if (page && !page.isClosed()) await page.screenshot({ path: join(dir, "A25-failure.png"), timeout: 5000 }).catch(() => {});
    throw err;
  } finally {
    try { await context.close(); } finally { await browser.close(); }
    await writeFile(join(dir, "A25-personal.json"), JSON.stringify(log, null, 2));
    console.log("A25 personal app evidence:", dir);
  }
}

export async function checkQaJourneysExtra({ url, evidence, serverRoot, mode = "all" }) {
  assert.ok(["all", "a09", "a09-edges", "a13", "a26"].includes(mode), "Unknown QA packet mode");
  const target = loopback(url);
  const out = await realpath(evidence);
  const dir = join(out, "qa-extra-" + randomUUID());
  await mkdir(dir);
  const log = { at: new Date().toISOString(), mode, synthetic: true, browser: null, variants: [], geometry: [],
    assertions: [], network: [], errors: [], failed: [], prohibited: [], refresh: [], status: "failed", cleanup: {} };
  const files = (mode === "all" || mode === "a26" || mode === "a09-edges") ? await controlledFiles(serverRoot, out) : null;
  const input = files?.input ?? JSON.parse(await readFile(join(out, "inputs.json"), "utf8"));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.FK_QA_BROWSER || undefined,
    channel: process.env.FK_QA_BROWSER ? undefined : process.env.FK_QA_CHANNEL || undefined });
  try {
    log.browser = browser.version();
    const checks = [];
    if (mode === "all" || mode === "a09") checks.push(["A09", () => captureA09(browser, target, dir, input, log)]);
    if (mode === "all" || mode === "a13") checks.push(["A13", () => checkWatchSurfaces(browser, target, dir, input, log)]);
    if (mode === "all" || mode === "a26") checks.push(["A26 matrix", () => inspectMatrix(browser, target, dir, log)],
      ["A26 combined", () => combined(browser, target, dir, files, log)]);
    if (mode === "all" || mode === "a09-edges") checks.push(["A09 edges", () => captureFixtureEdges(browser, target, dir, files, log)]);
    const failures = [];
    for (const [name, run] of checks) {
      try { await run(); }
      catch (err) { failures.push(err); log.assertions.push({ id: name, status: "failed", message: err.message }); }
    }
    if (failures.length) throw new AggregateError(failures, failures.map(err => err.message).join("; "));
    assert.deepEqual(log.errors, [], "Page/hydration/console errors");
    assert.deepEqual(log.prohibited, [], "Unexpected browser destination, state URL or mutation");
    assert.deepEqual(log.failed, [], "Unexpected browser request failures");
    assert.ok(log.network.some(r => r.type === "script") && log.network.some(r => r.type === "document"), "Production HTML and JS requests were not recorded");
    const calls = (await readFile(join(out, "calls.ndjson"), "utf8")).trim().split("\n").map(row => JSON.parse(row));
    if (files) for (const gw of [37, 38]) for (const label of ["metadata", "forecast"]) {
      assert.ok(calls.some(row => row.gw === gw && row.label === label), "Missing intercepted controlled " + label + " GW" + gw);
    }
    log.assertions.push({ id: "QA-extra.liveBrowserNetworkAndControlDispatch", status: "pass" });
    log.status = "passed";
  } catch (err) {
    log.failure = { name: err.name, message: err.message };
    throw err;
  } finally {
    try { await browser.close(); log.cleanup.browserClosed = true; }
    finally {
      try { if (files) { await files.restore(); log.cleanup.originalFixturesRestored = true; } }
      finally { await writeFile(join(dir, "qa-extra.json"), JSON.stringify(log, null, 2)); console.log("QA supplement evidence:", dir); }
    }
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mode = process.argv[2] ?? "all";
  assert.ok(process.env.FK_QA_URL && process.env.FK_QA_DIR, "Run in controlled production journeys (FK_QA_URL and FK_QA_DIR required)");
  if (mode === "all" || mode === "a26" || mode === "a09-edges") assert.ok(process.env.FK_QA_SERVER_ROOT, "Controlled scenarios require FK_QA_SERVER_ROOT");
  await checkQaJourneysExtra({ url: process.env.FK_QA_URL, evidence: process.env.FK_QA_DIR, serverRoot: process.env.FK_QA_SERVER_ROOT, mode });
}
