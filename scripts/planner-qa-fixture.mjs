/** Synthetic exact-arithmetic fixture, derived only from pinned public data and the frozen toy squad. */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { small } from "../tests/planning-fixture.ts";

const csv = xs => xs.map(x => '"' + String(x ?? "").replaceAll('"', '""') + '"').join(",");
const name = id => "Planner " + String(id).padStart(2, "0");

export async function plannerFixture({guide, root = process.cwd(), variant = "normal", now = Date.now()}) {
  const season = JSON.parse(await readFile(resolve(root, "public/data/season.json"), "utf8"));
  const toy = guide ? JSON.parse(await readFile(resolve(guide, "fixtures/squad.json"), "utf8")) : small();
  const byId = new Map(toy.players.map(p => [p.id,p]));
  const clubValues = [...new Map(season.players.map(p => [p.team, p.teamCode]))]
    .sort(([a], [b]) => a.localeCompare(b));
  if ((guide && season.players.length !== 695) || season.players.length <= 100 || clubValues.length !== 20 ||
       toy.gw.join(",") !== "37,38") throw Error("Expected the pinned season and the exact two-week toy.");
  const baseIds = new Set(season.players.map(p => p.id));
  if (guide && toy.players.some(x => !baseIds.has(x.id))) throw Error("A frozen toy ID is missing");
  // Ordinary CI need not have the external handoff or today's exact public player count.
  // Preserve the exact toy IDs in the isolated run even after FPL removes an unused ID.
  for (const x of toy.players) if (!baseIds.has(x.id)) {
    const club = clubValues[Number(x.team.slice(1)) - 1];
    const template = season.players.find(p => p.team === club[0] && !byId.has(p.id)) ?? season.players[0];
    season.players.push({ ...template, id:x.id, weeks:[] });
  }
  season.completedGameweeks = season.completedGameweeks.filter(g => g <= 18);
  const checked = new Set(season.completedGameweeks);
  season.results = season.results?.filter(r => checked.has(r.gw));
  season.players = season.players.map(p => ({ ...p, weeks:p.weeks.filter(w => checked.has(w.gw)) }));
  season.nextGameweek = 37;
  season.updatedAt = new Date(now - 3_600_000).toISOString();
  season.deadline = new Date(now + 6 * 3_600_000).toISOString();
  season.roundDeadlines = [
    {gw:36,deadline:new Date(now - 3_600_000).toISOString()}, {gw:37,deadline:season.deadline},
    {gw:38,deadline:new Date(now + 168 * 3_600_000).toISOString()},
  ];
  season.fixtures = [
    {gw:37,matchId:"qa37a",home:clubValues[0][0],away:clubValues[1][0]},
    {gw:37,matchId:"qa37b",home:clubValues[2][0],away:clubValues[0][0]},
    {gw:38,matchId:"qa38a",home:clubValues[1][0],away:clubValues[3][0]},
  ];
  if (season.schemaVersion === 2) {
    season.fixtureCoverage = {37:"complete",38:"complete"};
    // The exact toy does not require modifying any checked match outcomes.
  }
  season.teamChances = [];
  season.players = season.players.map(p => {
    const row = byId.get(p.id);
    if (!row) return {...p, status:"u", chanceNext:0};
    const club = clubValues[Number(row.team.slice(1)) - 1];
    const injured = variant === "injury" && [1,2,3,4,5].includes(p.id);
    return {...p, name:name(p.id), fullName:name(p.id), team:club[0], teamCode:club[1], position:row.position,
      price:row.price10/10, status:injured ? "i" : p.id === 16 ? "d" : "a", chanceNext:injured ? 0 : p.id === 16 ? 75 : 100,
      news:injured ? "Synthetic injury for lineup QA." : "", ownership:row.ownership ?? (p.id === 16 ? 9.9 : 10)};
  });
  const header = ["ID","Name","Team","Pos","BV","SV", ...toy.gw.flatMap(g => [g+"_Pts", g+"_xMins"])];
  const rows = season.players.map(p => {
    const row = byId.get(p.id);
    return [p.id,p.name,p.team,p.position,p.price,p.price,...toy.gw.flatMap((g,i) => {
      if (!row) return [(2+((7*p.id+3*i)%70)/10).toFixed(2),60+((p.id+i)%31)];
      if (variant === "missing" && p.id === 1 && g === 37) return [row.points[i], null];
      return [row.points[i], p.id === 16 && i === 0 ? 89 : row.minutes[i]];
    })];
  });
  const bytes = [header,...rows].map(csv).join("\n");
  const sha = createHash("sha1").update("FPL Knights QA only\n" + season.updatedAt + "\n" + variant + bytes).digest("hex");
  const meta = [{sha, commit:{committer:{date:season.updatedAt}}}];
  return { season, csv:bytes, meta, ids:toy.owned, variant, target:37, fixtureSource:guide ? "verified-handoff" : "in-repo-toy" };
}
