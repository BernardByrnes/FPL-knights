# FPL Knights

A private-by-default workspace for Fantasy Premier League analysis. Compare recorded performance with forecasts, plan a squad, and see whether *previously captured* forecasts held up. The site never submits a transfer, activates a chip, or asks for an FPL password.

## Run locally

Use **Node 24.x, npm 11, and Git**. From the checkout:

```sh
npm ci
npm run dev
```

Open **http://localhost:3000**. Development listens on loopback. For the production entry point use `npm run build` then `npm run start -- --hostname 127.0.0.1`. The build copies the pinned HiGHS 1.16.0 module, WASM and licence from the installed package into a same-origin, ignored directory. No solver CDN or external optimiser is used. A verified 2026–27 snapshot is bundled; a cold, offline server can show observed statistics but cannot invent forecasts.

## The dashboard

| Open | What you can do |
| --- | --- |
| Overview | View the £106m model squad, its starting XI and four substitutes, captain shortlist, four rankings, trends, and standalone Transfer Finder. This is independent of My Team. |
| Players | Filter or page through the Explorer, inspect a profile, browse eight Hidden Gems lists, or star a player. In Watchlist, review changes to individual players or the visible subset to reset their baselines. |
| Compare | Select up to four players. Separate Season, last 3/5/8 checked rounds, and exact upcoming-window views preserve their own metric selections. A transfer-pair comparison deliberately replaces the previous selection. |
| Fixtures | Compare attack, defence, overall and swing views. Each H/A leg of a double is distinct. A confirmed blank, unknown schedule and missing probability are different. These grades are model estimates, not official ratings. |
| My Team | Build and explicitly save 2 goalkeepers, 5 defenders, 5 midfielders and 3 forwards, with at most 3 per club. Lineup needs no financial data. For transfer decisions, confirm *actual sale receipts*, bank and remaining free transfers for the current round. |
| Projections | Browse forecast points/minutes, use Transfer Finder or simulate Best XI, Free Hit and Wildcard. Locks mean “include in the 15”, not “must start”. A Free Hit simulation is temporary. Accuracy evaluates only captures made before the cutoff. |

On phones and tablets the lower bar is **Home · My Team · Players · Compare · More**. Use More for Fixtures and Projections. Press `/` or `Ctrl/Cmd+K` for player search. Times are shown in East Africa Time.

## Reading the numbers

- Season totals may include a provisional gameweek. Recent form and accuracy use only completed, checked rounds. A blank, an explicit zero and a missing observation are different; unavailable figures render as a dash. DEFCON success uses at least 10 defensive contributions for a defender and 12 for midfielders/forwards; there is no keeper threshold. A mixed or unverifiable per-match denominator stays unknown.
- xPts and xMins are forecasts. A complete window contains up to five consecutive gameweeks and stops at GW38. The captain counts twice, the bench does not count. The site does not rescale projections by ownership, minutes or injury probability a second time. Strictly more than 48 hours of age in either feed, missing/mismatched dates or a closed deadline disables actionable advice without deleting recorded history.
- Personal transfers compare holding with up to **two simultaneous moves**. Each week both rosters get a legal XI and captain. Net gain is projected gross gain less four points per move beyond available free transfers. All eligible singles are searched; pairs use a stated shortlist of up to 12 incoming players per position. A tie on net gain favors holding. This is not an exhaustive search over all possible pairs. Standalone Finder assumes current buy prices and is not a substitute for confirmed sale prices.
- Optimiser status distinguishes an optimal proof, a feasible result within a limit and no legal solution. Best XI and Free Hit evaluate one gameweek, Wildcard a fixed roster with new lineups each week. The worker is cancelled on input changes or navigation, and only reruns on request.

## Data, updates and privacy

[FPL Core Insights](https://github.com/olbauday/FPL-Core-Insights) supplies observed season/player and schedule inputs. Ingestion pins all CSVs to one revision, validates player/fixture identities and checked outcomes, then atomically publishes the derived season JSON. Unknown optional measurements do not become zeros; a failed unverified input does not replace a good snapshot. The existing public refresh workflow is scheduled for 08:30 and 18:30 UTC (11:30 and 21:30 EAT). It can also be dispatched manually by an authorized operator. No workflow was enabled by this change.

The Next server independently validates the bundle and public snapshot; the newer valid same-season version wins. The public read cache and open-page refresh each use **five minutes**. The next-round forecast from [FPL Optimized](https://github.com/sertalpbilal/fpl_optimized) is loaded server-side, pinned to the checked file's revision and cached for **one hour**. The home squad is a separately cached calculation keyed by inputs. These are polling/revalidation intervals, not promises of a particular publication time. A user-visible forecast exposes its estimates; review redistribution and retention rights before any public launch or archival.

Watchlist, saved squad and tracked decisions stay in separate, season-scoped IndexedDB stores in this browser. They are readable by someone using this browser profile, do not sync to another device, and may disappear if site data is cleared. A failed save keeps the prior committed data. Unwatch individual players; use **My Team → Squad → Clear team** for the roster only, or **Tracked decisions → Remove** for one idea. Changing the squad never rewrites an earlier tracked idea.

### Optional team lookup

Manual team building works without a provider. With no configured authorized service the site displays “Team lookup unavailable. Build your squad manually.” To activate separately, an operator needs a permitted provider under a fixed HTTPS origin and a documented agreement covering the `POST /v1/published-picks` contract. Set server-only `FK_TEAM_PROVIDER_ENABLED=1` and `FK_TEAM_PROVIDER_ORIGIN` to that fixed origin only after verifying authorization, limits and availability. The browser only posts `{entryId}` to same-origin `/api/team-lookup`; the validated response is restricted to season, published GW and 15 player IDs. Never put a password or token in the ID, provider URL, browser storage, query string, or a public environment variable. Entries are previewed first; applying to the draft and saving are separate actions.

### Optional prospective history

See [Private forecast history](docs/private-forecast-history.md) for the operator-only private directory, default-off protected runner, commands, errors, retention and corrected-cutoff rules. Without a valid aggregate, Accuracy says **Waiting for the first scored forecast**. Nothing is backfilled. The global summary separates coverage, lead, positions, model versions, pending forecasts and missed rounds. Tracked decisions are a different, local simulation that replays the recorded lineups/captains; they do not contribute to global accuracy. Passing synthetic checks is not evidence of forecasting accuracy.

## Verification and rollback

```sh
npm run typecheck
npm run lint
npm test -- --reporter=verbose
npm run build
npx playwright install chromium
npm run test:journeys
```

Use `FK_QA_BROWSER` for an explicitly installed Chromium binary. Complete handoff acceptance also uses the original frozen guide, its independent probes, the real 695-player worker benchmark and the clean-clone rehearsal. Set `FK_PLANNER_GUIDE` to the verified handoff folder for the exact independent toy fixture. `node scripts/qa-final-rehearsal.mjs <guide-directory> <new-evidence-directory>` keeps its synthetic inputs, private history and evidence outside the source tree. Never use a real manager or a live archive for tests.

A separate release owner must verify hosting, headers, public data rights, provider permissions and any persistent runner. For rollback, disable the affected optional provider or scheduler first, retain private data and its schema, and deploy a reviewed revert to the previous known-good revision. Do not reset a shared checkout, delete personal records, or change a deadline to fill a gap. After rollback recheck Overview, manual squad, forecast fallback, no-store HTML and absence of new private writes.
