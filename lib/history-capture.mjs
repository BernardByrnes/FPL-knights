import { ORIGIN_ROLES, HISTORY_MODEL, HISTORY_SELECTOR } from "./history.ts";
const isId = n => Number.isSafeInteger(n) && n > 0;
const finite = (n, lo, hi) => typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi;
const nullable = (n, lo, hi) => n === null || finite(n, lo, hi);
const gw = n => Number.isInteger(n) && n >= 1 && n <= 38;
const exact = (v, keys) => v !== null && typeof v === "object" && !Array.isArray(v) && Object.keys(v).sort().join(",") === keys.split(" ").sort().join(",");
const text = (v, re) => typeof v === "string" && re.test(v);
const revision = s => text(s,/^[a-f0-9]{40}$/);
const time = n => Number.isSafeInteger(n) && n >= 0;
const uniq = a => new Set(a).size === a.length;
const club = t => text(t,/^[A-Za-z0-9][A-Za-z0-9 .'&_-]{0,63}$/);
const selectionIds = (v, ids, min, max) => v === null || (Array.isArray(v) && v.length >= min && v.length <= max && uniq(v) && v.every(i => ids.has(i)));
const code = s => text(s,/^[a-z0-9][a-z0-9.-]{0,47}$/);
const missingKeys = new Set(["home","captains","defenders","fixture-identities","fixture-chances"]);
export const validSeason = s => text(s,/^20\d{2}-20\d{2}$/) && +s.slice(5) === +s.slice(0,4)+1;
const gwWindow = start => Array.from({length:Math.min(5,39-start)},(_,i)=>start+i);
const eq = (a,b) => Array.isArray(a) && a.length===b.length && a.every((x,i)=>x===b[i]);
export function validCapture(c) {
  if (!exact(c,"schema season originGW targets deadline seasonAt sourceAt seasonRevision sourceRevision model selector roster fixtures selection coverage") ||
      c.schema !== 1 || !validSeason(c.season) || !gw(c.originGW) || !eq(c.targets,gwWindow(c.originGW)) ||
      !time(c.deadline) || !time(c.seasonAt) || !time(c.sourceAt) || !revision(c.sourceRevision) || !revision(c.seasonRevision) ||
      !code(c.model) || !code(c.selector) || !Array.isArray(c.roster) || !c.roster.length || c.roster.length>3000 ||
      !Array.isArray(c.fixtures) || c.fixtures.length>240) return false;
  const cells = (a,min,max) => Array.isArray(a) && a.length === c.targets.length && a.every(n=>nullable(n,min,max));
  if (!c.roster.every((r,i) => exact(r,"id position points minutes") && isId(r.id) && (!i || r.id>c.roster[i-1].id) && ORIGIN_ROLES.includes(r.position) && cells(r.points,-20,100) && cells(r.minutes,0,270))) return false;
  if (!c.fixtures.every(f => exact(f,"gw matchId home away homeP awayP") && c.targets.includes(f.gw) && text(f.matchId,/^[a-zA-Z0-9_-]{1,180}$/) && club(f.home) && club(f.away) && f.home!==f.away && nullable(f.homeP,0,1) && nullable(f.awayP,0,1) && ((f.homeP === null) === (f.awayP === null)))) return false;
  if (!uniq(c.fixtures.map(f=>f.matchId))) return false;
  const ids = new Set(c.roster.map(r=>r.id)), defIds = new Set(c.roster.filter(r=>r.position==="Defender").map(r=>r.id)), p = c.selection, v = c.coverage;
  if (!exact(p,"home homeCaptain captains defenders") || !selectionIds(p.home,ids,11,11) || (p.home===null ? p.homeCaptain!==null : !p.home.includes(p.homeCaptain)) ||
      !selectionIds(p.captains,ids,1,5) || !selectionIds(p.defenders,defIds,5,5)) return false;
  return exact(v,"players matched unknownFixtures missing") && v.players === ids.size && Number.isInteger(v.matched) && v.matched>=0 && v.matched<=ids.size && Array.isArray(v.unknownFixtures) && uniq(v.unknownFixtures) && v.unknownFixtures.every(g=>c.targets.includes(g)) &&
    Array.isArray(v.missing) && uniq(v.missing) && v.missing.every(s=>missingKeys.has(s)) &&
    ["home","captains","defenders"].every(k=>v.missing.includes(k) === (p[k]===null));
}
function idOrder(a,b) {return a.id-b.id}
export function buildCapture(data, projections, selection={}) {
  if (!gw(data?.nextGameweek) || !eq(projections?.gameweeks,gwWindow(data.nextGameweek))) throw Error("Forecast horizon unavailable");
  const targets = projections.gameweeks, originGW = data.nextGameweek, rows = new Map(projections.rows.map(r=>[r.id,r])), roster=[];
  let matched=0;
  for (const p of [...data.players].sort(idOrder)) {
    if (!isId(p.id)||!ORIGIN_ROLES.includes(p.position)) throw Error("Invalid dated roster");
    const row=rows.get(p.id);
    if(row) matched++;
    roster.push({id:p.id,position:p.position,points:targets.map(g=>row?.weeks[g]?.points??null),minutes:targets.map(g=>row?.weeks[g]?.minutes??null)});
  }
  if (!matched) throw Error("Forecast roster unavailable");
  const sourceFixtures=(data.fixtures??[]).filter(f=>targets.includes(f.gw));
  const fixtures=sourceFixtures.filter(f=>f.matchId!=null).map(f=>{
    const teamRows=(data.teamChances??[]).filter(t=>t.matchId===f.matchId && t.gw===f.gw);
    const h=teamRows.find(t=>t.atHome===true && t.team===f.home && t.opponent===f.away);
    const a=teamRows.find(t=>t.atHome===false && t.team===f.away && t.opponent===f.home);
    const paired=teamRows.length===2 && h && a && finite(h.cleanSheet,0,1) && finite(a.cleanSheet,0,1) &&
      finite(h.toScore,0,1) && finite(a.toScore,0,1) && Math.abs(h.cleanSheet+a.toScore-1)<=1e-6 && Math.abs(a.cleanSheet+h.toScore-1)<=1e-6;
    return {gw:f.gw,matchId:f.matchId,home:f.home,away:f.away,homeP:paired?h.cleanSheet:null,awayP:paired?a.cleanSheet:null};
  }).sort((a,b)=>a.gw-b.gw||(a.matchId<b.matchId?-1:a.matchId>b.matchId?1:0));
  const ids=new Set(roster.map(r=>r.id));
  const defs=data.players.filter(p=>p.position==="Defender"&&["a","d"].includes(p.status)&&p.chanceNext!==0&&Number.isFinite(rows.get(p.id)?.weeks[originGW]?.points)).sort((a,b)=>rows.get(b.id).weeks[originGW].points-rows.get(a.id).weeks[originGW].points||idOrder(a,b)).slice(0,5).map(p=>p.id);
  const s={home:selection.home??null,homeCaptain:selection.homeCaptain??null,captains:selection.captains??null,defenders:defs.length===5?defs:null};
  if (!s.home || !selectionIds(s.home,ids,11,11) || !s.home.includes(s.homeCaptain)) {s.home=null;s.homeCaptain=null}
  if (!s.captains || !selectionIds(s.captains,ids,1,5)) s.captains=null;
  const missing=["home","captains","defenders"].filter(k=>s[k]===null);
  if (sourceFixtures.some(f=>f.matchId==null)) missing.push("fixture-identities");
  if (fixtures.some(f=>f.homeP===null)) missing.push("fixture-chances");
  const c={schema:1,season:data.season,originGW,targets:[...targets],deadline:Date.parse(data.deadline),
    seasonAt:Date.parse(data.updatedAt),sourceAt:Date.parse(projections.sourceUpdatedAt),seasonRevision:data.sourceCommit,sourceRevision:projections.sourceCommit,model:HISTORY_MODEL,selector:HISTORY_SELECTOR,roster,fixtures,selection:s,
    coverage:{players:roster.length,matched,unknownFixtures:targets.filter(g=>data.fixtureCoverage?.[g]!=="complete"),missing}};
  if (!validCapture(c)) throw Error("Invalid forecast capture");
  return c;
}
