/** Normalized, local-only inputs shared by the lineup, transfer and strategy engines. */
export const ROLES = ["Goalkeeper", "Defender", "Midfielder", "Forward"] as const;
export type Role = (typeof ROLES)[number];
export const QUOTAS: readonly number[] = [2, 5, 5, 3];
export interface PlanningPlayer {
  id: number; team: string; position: string; status?: string | null; chanceNext?: number | null;
  price10: number | null; sell10?: number | null; points: (number | null)[]; minutes: (number | null)[];
}
export interface PlanInput {
  season: string; gw: number[]; players: PlanningPlayer[]; owned?: number[];
  bank10?: number | null; ft?: number | null; maxMoves?: number; financeGW?: number | null;
}
export interface Lineup { xi: number[]; captain: number; vice: number; bench: number[]; score: number }
export interface WeekLineup extends Lineup { gw: number }
export const formations = [
  [1,3,4,3], [1,3,5,2], [1,4,3,3], [1,4,4,2], [1,4,5,1],
  [1,5,2,3], [1,5,3,2], [1,5,4,1],
] as const;
export const formationName = (f: readonly number[]) => f.slice(1).join("-");
export const validWeeks = (gw: readonly number[]) => Array.isArray(gw) && gw.length > 0 && gw.length <= 5 &&
  gw.every((n,i) => Number.isInteger(n) && n >= 1 && n <= 38 && (!i || n === gw[i-1]+1));
export const roleIndex = (p: PlanningPlayer) => ROLES.findIndex(r => r === p.position);
export const validId = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
/** Normalize decimal half ties before converting to integer hundredths; Math.round on a negative tie is wrong. */
export function cents(n: number): number {
  const [mantissa, exp = "0"] = Math.abs(n).toString().split("e");
  return Math.sign(n) * Math.round(Number(mantissa + "e" + (Number(exp) + 2)));
}
export const ascending = (a: number, b: number) => a-b;
export const sameIds = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v,i) => v === b[i]);
export function lex(a: readonly number[], b: readonly number[]) {
  for (let i = 0; i < Math.min(a.length,b.length); i++) if (a[i] !== b[i]) return a[i]-b[i];
  return a.length-b.length;
}
export const completeCell = (p: PlanningPlayer, w: number) => {
  const points = p.points?.[w], minutes = p.minutes?.[w];
  return Number.isFinite(points) && Number.isSafeInteger(cents(points!)) &&
    Number.isFinite(minutes) && minutes! >= 0;
};
export const fit = (p: PlanningPlayer,w: number) => w !== 0 || (!["i","s","u","n"].includes(p.status ?? "") && p.chanceNext !== 0);
export function eligible(p: PlanningPlayer, periods: number) {
  return validId(p.id) && typeof p.team === "string" && !!p.team.trim() && roleIndex(p) >= 0 &&
    (p.status === "a" || p.status === "d") && p.chanceNext !== 0 &&
    Number.isSafeInteger(p.price10) && p.price10! > 0 &&
    periods > 0 && Array.from({length:periods},(_,i)=>completeCell(p,i)).every(Boolean) &&
    p.minutes.slice(0,periods).some(n => n! > 0);
}
export function legalRoster(ps: readonly PlanningPlayer[]): boolean {
  if (ps.length !== 15 || new Set(ps.map(p => p.id)).size !== 15) return false;
  const counts = [0,0,0,0], clubs = new Map<string,number>();
  for (const p of ps) {
    const pos = roleIndex(p);
    if (!validId(p.id) || pos < 0 || !p.team?.trim()) return false;
    counts[pos]++;
    const count = (clubs.get(p.team) ?? 0)+1;
    if (count>3) return false;
    clubs.set(p.team,count);
  }
  return counts.every((n,i) => n === QUOTAS[i]);
}
type Cell = { id:number; role:number; pts:number; mins:number; fit:boolean };
const quality = (a: Cell,b: Cell) => Number(b.fit)-Number(a.fit) || b.pts-a.pts || b.mins-a.mins || a.id-b.id;
export function weekCell(p: PlanningPlayer,w:number): Cell {
  return {id:p.id, role:roleIndex(p), pts:cents(p.points[w]!), mins:p.minutes[w]!, fit:fit(p,w)};
}
export interface RoleTable { cells: Cell[]; available: number; pts: number[]; mins: number[] }
export function roleTable(cells: Cell[]): RoleTable {
  cells.sort(quality);
  const pts=[0], mins=[0];
  for (const c of cells) { pts.push(pts[pts.length-1]+c.pts); mins.push(mins[mins.length-1]+c.mins); }
  return {cells,available:cells.filter(c=>c.fit).length,pts,mins};
}
export function evaluate(tables: RoleTable[], formation: string, details: false): number | null;
export function evaluate(tables: RoleTable[], formation: string, details: true): Lineup | null;
export function evaluate(tables: RoleTable[], formation: string, details: boolean): number | Lineup | null {
  let best: readonly number[] | null = null, bestTotal=-Infinity, bestMinutes=-Infinity;
  const top=tables.map(t=>t.cells[0]).filter(c=>c?.fit).sort(quality)[0];
  if (!top) return null;
  const sortedXi = (f:readonly number[]) => tables.flatMap((t,r)=>t.cells.slice(0,f[r]).map(p=>p.id)).sort(ascending);
  for (const f of formations) {
    if ((formation!=="auto" && formation!==formationName(f)) || f.some((n,r)=>n>tables[r].available)) continue;
    let pts=top.pts, mins=0;
    for (let r=0;r<4;r++) { pts+=tables[r].pts[f[r]]; mins+=tables[r].mins[f[r]]; }
    if (pts>bestTotal || (details && pts===bestTotal && (mins>bestMinutes ||
        (mins===bestMinutes && best && lex(sortedXi(f),sortedXi(best))<0)))) {
      best=f; bestTotal=pts; bestMinutes=mins;
    }
  }
  if (!best) return null;
  if (!details) return bestTotal;
  const selected=tables.flatMap((t,r)=>t.cells.slice(0,best![r]));
  const [captain,vice]=[...selected].sort(quality);
  const reserve=tables.flatMap((t,r)=>t.cells.slice(best![r]));
  return { xi:selected.sort((a,b)=>a.role-b.role || a.id-b.id).map(p=>p.id), captain:captain.id, vice:vice.id,
    bench:reserve.sort((a,b)=>Number(b.role===0)-Number(a.role===0) || quality(a,b)).map(p=>p.id),score:bestTotal/100 };
}
export function chooseLineup(players: readonly PlanningPlayer[],weekIndex:number,formation="auto"):Lineup|null {
  if (!Number.isSafeInteger(weekIndex) || weekIndex<0 || !legalRoster(players) || !players.every(p=>completeCell(p,weekIndex))) return null;
  const cells=players.map(p=>weekCell(p,weekIndex));
  return evaluate(ROLES.map((_,r)=>roleTable(cells.filter(c=>c.role===r))),formation,true);
}
export function lineupIssue(players:readonly PlanningPlayer[],w:number):string | null {
  if (!legalRoster(players)) return "Squad is incomplete or violates role or club limits.";
  const missing=players.filter(p=>!completeCell(p,w));
  if (missing.length) return "Missing points or minutes: " + missing.map(p=>p.id).join(", ");
  return chooseLineup(players,w) ? null : "No complete fit XI: " + players.filter(p=>!fit(p,w)).map(p=>p.id).join(", ");
}
/** Never accept membership, armbands, order or reported totals on trust. */
export function validateLineup(players:readonly PlanningPlayer[],w:number,result:unknown,formation="auto"):result is Lineup {
  if (!result || typeof result!=="object") return false;
  const v=result as Lineup;
  if (!Array.isArray(v.xi)||!Array.isArray(v.bench)||v.xi.length!==11||v.bench.length!==4||
      new Set([...v.xi,...v.bench]).size!==15||!v.xi.includes(v.captain)||!v.xi.includes(v.vice)||v.captain===v.vice) return false;
  const map=new Map(players.map(p=>[p.id,p]));
  if ([...v.xi,...v.bench].some(id=>!map.has(id))) return false;
  const xi=v.xi.map(id=>map.get(id)!);
  if (xi.some(p=>!completeCell(p,w)||!fit(p,w))) return false;
  const counts=ROLES.map(role=>xi.filter(p=>p.position===role).length);
  if (!formations.some(f=>f.every((n,i)=>counts[i]===n)) || (formation!=="auto" && formation!==formationName(counts))) return false;
  const total=xi.reduce((t,p)=>t+cents(p.points[w]!)*(p.id===v.captain?2:1),0);
  if (v.score!==total/100) return false;
  const expected=chooseLineup(players,w,formation);
  return !!expected && sameIds(v.xi,expected.xi) && sameIds(v.bench,expected.bench) &&
    v.captain===expected.captain && v.vice===expected.vice;
}
