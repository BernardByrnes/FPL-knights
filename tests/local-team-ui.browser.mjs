/** Scoped A13/A15 checks, not a substitute for integrated navigation/surface verification. */
import assert from "node:assert/strict";
import { chromium, expect } from "playwright/test";
import { createServer } from "vite";

const dev = await createServer({
  configFile: false, clearScreen: false, logLevel: "error",
  resolve: { alias: { "@": process.cwd() } },
  server: { host: "127.0.0.1", port: 0, watch: null },
});
let browser;
const ordinary = Array.from({ length: 15 }, (_, i) => i + 1);
const alternate = [...ordinary.slice(0,-1), 17];
const label = id => id < 3 ? "Álex Guard (C" + (id - 1) + ")" : "Player " + id + " (C" + (id >= 17 ? 4 : (id - 1) % 5) + ")";
const problems = [];
try {
  await dev.listen();
  const address = dev.httpServer.address();
  const pageUrl = "http://127.0.0.1:" + address.port + "/tests/fixtures/local-team-browser.html";
  browser = await chromium.launch({
    headless: true,
    ...(process.env.FK_CHROME_PATH ? { executablePath: process.env.FK_CHROME_PATH, args: ["--no-sandbox"] } : {}),
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  page.on("pageerror", error => problems.push(error.message));
  // Emulate a response already in flight that cannot be canceled. The stale-value guard still must win.
  await page.addInitScript(() => {
    const raw = window.fetch.bind(window);
    window.fetch = (input, options) => raw(input, typeof input === "string" && input.startsWith("/api/team-lookup")
      ? { ...options, signal: undefined } : options);
    const add = IDBObjectStore.prototype.add;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.add = function (...args) {
      if (window.__denyOnce === this.name) { window.__denyOnce = null; throw new DOMException("Test write denied", "QuotaExceededError"); }
      return add.apply(this, args);
    };
    IDBObjectStore.prototype.put = function (...args) {
      const r = put.apply(this, args);
      if (window.__abortOnce === this.name) {
        window.__abortOnce = null;
        r.addEventListener("success", () => this.transaction.abort(), { once: true });
      }
      return r;
    };
  });
  const navigate = async () => { await page.goto(pageUrl); await expect(page.locator("[data-qa-ready=yes]")).toBeVisible(); };
  const action = (name, exact = true) => page.getByRole("button", { name, exact });
  const heading = (name) => page.getByRole("heading", { name });
  const search = () => page.getByRole("searchbox", { name: "Search squad players" });
  const team = mode => page.getByRole("list", { name: mode + " squad" });
  const actualIds = mode => team(mode).locator("[data-team-player]").evaluateAll(items => items.map(e => +e.getAttribute("data-team-player")));
  const picks = new Map(), requestData = [];
  const preview = () => page.getByRole("region", { name: "Published squad preview" });
  await page.route("**/api/team-lookup", async route => {
    const body = route.request().postDataJSON();
    requestData.push({ body, method: route.request().method(), url: route.request().url() });
    const plan = picks.get(body.entryId);
    const choice = plan ? await plan.promise : { status: 503, json: { error: "lookup_disabled" } };
    try { await route.fulfill({ ...choice, headers: { "Cache-Control": "no-store", "X-FK-Lookup-Basis": "latest-checked", "X-FK-Through-GW": "20" } }); }
    finally { plan?.completed(); }
  });
  function hold(id, ids, gw) {
    let release, complete;
    const promise = new Promise(resolve => { release = () => resolve({ status: 200, json: { season: "2026-2027", gw, ids } }); });
    const done = new Promise(resolve => { complete = resolve; });
    picks.set(id, { promise, completed: complete });
    return async () => { release(); await done; };
  }
  const lookup = async (id) => {
    const request = page.waitForRequest(r => r.url().endsWith("/api/team-lookup") && r.postDataJSON()?.entryId === id);
    await page.getByLabel("Team ID", { exact: true }).fill(id);
    await action("Look up team").click();
    await request;
  };

  // Keep native Window.fetch intact on this distinct page. A custom fetch wrapper would hide
  // an illegal receiver caused by storing native fetch as a method on LookupSession.
  const native = await context.newPage();
  let nativePosts = 0;
  await native.route("**/api/team-lookup", async route => {
    assert.equal(route.request().method(), "POST");
    assert.deepEqual(route.request().postDataJSON(), { entryId: "1000000020" });
    nativePosts++;
    await route.fulfill({ status: 200, json: { season: "2026-2027", gw: 19, ids: ordinary } });
  });
  await native.goto(pageUrl);
  await expect(native.locator("[data-qa-ready=yes]")).toBeVisible();
  const nativeLookup = await native.evaluate(async () => {
    const { LookupSession } = await import("/lib/team.ts");
    return new LookupSession().request("1000000020", { season: "2026-2027", targetGW: 20, draftRevision: 0 });
  });
  assert.deepEqual(nativeLookup, { season: "2026-2027", gw: 19, ids: ordinary });
  await native.getByRole("button", { name: "Build squad", exact: true }).click();
  await native.getByLabel("Team ID", { exact: true }).fill("1000000020");
  await native.getByRole("button", { name: "Look up team", exact: true }).click();
  await expect(native.getByRole("region", { name: "Published squad preview" })).toContainText("GW19");
  assert.equal(nativePosts, 2);
  await native.close();
  console.log("Scoped A14/A15: native Window.fetch works directly and during actual editor preview");

  await navigate();
  await action("Watchlist tab").click();
  const fixtureStars = page.getByRole("group", { name: "Fixture watch actions" });
  const star = (id, watching = false) => fixtureStars.getByRole("button", { name: (watching ? "Unwatch " : "Watch ") + label(id), exact: true });
  await page.evaluate(() => { window.__denyOnce = "watch"; });
  await star(1).focus();
  await page.keyboard.press("Space");
  await expect(page.getByText("Watchlist unchanged. Try this button again.")).toBeVisible();
  await expect(star(1)).toBeFocused();
  await expect(star(1)).toHaveAttribute("aria-pressed", "false");
  await star(1).tap();
  await expect(star(1, true)).toHaveAttribute("aria-pressed", "true");
  await star(2).tap();
  await expect(star(2, true)).toHaveAttribute("aria-pressed", "true");
  await navigate();
  await action("Watchlist tab").click();
  await expect(star(1,true)).toHaveAttribute("aria-pressed", "true");
  await expect(star(2,true)).toHaveAttribute("aria-pressed", "true");
  await action("Refresh feed").click();
  const watch1 = page.locator("[data-watch-id='1']"), watch2 = page.locator("[data-watch-id='2']");
  await expect(watch1).toContainText("+£0.2m");
  await expect(watch1).toContainText("+1.5 pp");
  await expect(watch1).toContainText("Injured");
  await action("Refresh feed").click();
  await expect(watch2).toContainText("+1.5 pp");
  await page.getByRole("textbox", { name: "Filter watchlist" }).fill("C0");
  const review = action("Mark reviewed (1 shown)");
  await page.evaluate(() => { window.__abortOnce = "watch"; });
  await review.focus();
  await page.keyboard.press("Space");
  await expect(page.getByText(/Review failed. Previous baselines are unchanged/)).toBeVisible();
  await expect(review).toBeFocused();
  await expect(watch1).toContainText("+1.5 pp");
  await page.keyboard.press("Space");
  await expect(watch1).not.toContainText("+1.5 pp");
  await expect(review).toBeFocused();
  await page.getByRole("textbox", { name: "Filter watchlist" }).fill("");
  await expect(watch2).toContainText("+1.5 pp");
  await action("Advance GW").click();
  await expect(watch2).toContainText("New window");
  await navigate();
  await action("Watchlist tab").click();
  await action("Refresh feed").click();
  await expect(watch2).toContainText("+1.5 pp");
  await watch1.getByRole("button", { name: "Unwatch " + label(1) }).click();
  await expect(watch2.getByRole("button", { name: /Álex Guard C1/ })).toBeFocused();
  console.log("Scoped A13: touch/keyboard toggle, focus on deny/removal, persistence, exact deltas, subset review and new forecast window");

  await action("My Team").click();
  await action("Build squad").click();
  await lookup("1000000010");
  await expect(page.getByText("Team lookup unavailable. Build your squad manually.")).toBeVisible();
  await search().fill("alex");
  await action("Add " + label(1)).click();
  await search().fill("alex");
  await action("Add " + label(2)).click();
  await action("Save team").click();
  await expect(page.getByText(/Correct the roster/)).toBeVisible();
  for (const id of ordinary.slice(2)) {
    await search().fill("Player " + id);
    await action("Add " + label(id)).click();
  }
  await action("Swap " + label(15)).click();
  await page.getByRole("combobox", { name: "Position", exact: true }).selectOption("Defender");
  await search().fill("Player 18"); await action("Select " + label(18)).click();
  await expect(page.getByRole("list", { name: "Roster issues" })).toContainText("Select 5 in Defender.");
  await action("Save team").click();
  await expect(page.getByText(/Correct the roster/)).toBeVisible();
  await action("Swap " + label(18)).click();
  await page.getByRole("combobox", { name: "Position", exact: true }).selectOption("Forward");
  await search().fill("Player 15"); await action("Select " + label(15)).click();
  assert.deepEqual(await actualIds("Draft"), ordinary);
  await action("Preview draft lineup").click();
  await expect(page.getByLabel("Fixture lineup preview")).toHaveText(ordinary.join(","));
  await expect(team("Saved")).toHaveCount(0);
  await page.getByText("Financial inputs (optional)", { exact: true }).click();
  const bank = page.getByLabel("Bank (£m)", { exact: true });
  await bank.fill("1.66");
  await expect(bank).toHaveAttribute("aria-invalid", "true");
  await bank.fill("1.6");
  await page.getByLabel("Free transfers", { exact: true }).fill("2");
  for (const id of ordinary) await page.getByLabel("Actual sale price (£m) · " + label(id), { exact: true }).fill("4.9");
  await action("Confirm finances for GW20").click();
  await action("Save team").click();
  await expect(page.getByText("Team saved on this device.")).toBeVisible();
  assert.deepEqual(await actualIds("Saved"), ordinary);
  await navigate();
  await expect(team("Saved")).toBeVisible();
  assert.deepEqual(await actualIds("Saved"), ordinary);
  await action("Edit team").click();
  await action("Remove " + label(15)).click();
  await action("Cancel").click();
  assert.deepEqual(await actualIds("Saved"), ordinary);
  await action("Edit team").click();
  await page.getByText("Financial inputs (optional)", { exact: true }).click();
  await expect(bank).toHaveValue("1.6");
  await bank.fill("2.6");

  for (const olderFirst of [true, false]) {
    const a = olderFirst ? "1000000011" : "1000000013", b = olderFirst ? "1000000012" : "1000000014";
    const releaseA = hold(a, ordinary, 18), releaseB = hold(b, alternate, 19);
    await lookup(a); await lookup(b);
    if (olderFirst) { await releaseA(); await expect(page.getByText("Looking up the latest published squad…")).toBeVisible(); }
    await releaseB();
    await expect(preview()).toContainText("Latest published picks returned: GW19");
    await expect(preview()).toContainText("Older snapshot");
    if (!olderFirst) { await releaseA(); await expect(preview()).not.toContainText("Latest published picks returned: GW18"); }
    assert.deepEqual(await actualIds("Draft"), ordinary);
    if (olderFirst) {
      await action("Preview published lineup").click();
      await expect(page.getByLabel("Fixture lineup preview")).toHaveText(alternate.join(","));
      assert.deepEqual(await actualIds("Draft"), ordinary);
    } else await action("Cancel preview").click();
    await expect(bank).toHaveValue("2.6");
  }

  for (const [id, invalidation] of [
    ["1000000015", () => bank.fill("2.7")],
    ["1000000016", async () => { await action("Watchlist tab").click(); await action("My Team").click(); }],
    ["1000000017", () => action("Advance GW").click()],
  ]) {
    const release = hold(id, alternate, 19);
    await lookup(id); await invalidation(); await release();
    await expect(preview()).toHaveCount(0);
    assert.deepEqual(await actualIds("Draft"), ordinary);
  }
  await expect(bank).toHaveValue("2.7");
  await expect(page.getByText(/Financial inputs not confirmed for GW21/)).toBeVisible();
  const release = hold("1000000018", alternate, 19);
  await lookup("1000000018"); await release();
  await action("Use this squad").click();
  assert.deepEqual(await actualIds("Draft"), alternate);
  await expect(bank).toHaveValue("");
  await page.evaluate(() => { window.__abortOnce = "teams"; });
  await action("Save team").click();
  await expect(page.getByText(/Team not saved. Your previous team/)).toBeVisible();
  assert.deepEqual(await actualIds("Draft"), alternate);
  // A refresh proves only the old committed team was restored after the aborted put.
  await navigate();
  await expect(team("Saved")).toBeVisible();
  assert.deepEqual(await actualIds("Saved"), ordinary);

  const requestedBeforeClear = requestData.length;
  await action("Clear team").click(); await action("Keep team").click();
  assert.deepEqual(await actualIds("Saved"), ordinary);
  await action("Clear team").click(); await action("Confirm clear team").click();
  await expect(page.getByText(/Team cleared. Your watchlist/)).toBeVisible();
  assert.equal(requestData.length, requestedBeforeClear, "manual squad edits/save/clear must not fetch a team");
  assert.ok(requestData.every(r => r.method === "POST" && Object.keys(r.body).join() === "entryId" && !new URL(r.url).search));
  await navigate();
  await expect(action("Build squad")).toBeVisible();
  await action("Watchlist tab").click();
  await expect(star(2,true)).toHaveAttribute("aria-pressed", "true");
  console.log("Scoped A15: namesakes, invalid formation, optional finance/confirmation, reload/cancel/clear, A/B orderings, draft/nav/GW invalidation, opt-in lineup previews without saving, and abort after preview");
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await action("My Team").click();
    if (await action("Build squad").isVisible()) await action("Build squad").click();
    await expect(heading("Squad")).toBeVisible();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, width + "px My Team fixture overflow");
    await action("Watchlist tab").click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, width + "px Watchlist fixture overflow");
  }
  assert.deepEqual(problems, []);
  await context.close();
} finally {
  await browser?.close(); await dev.close();
}
