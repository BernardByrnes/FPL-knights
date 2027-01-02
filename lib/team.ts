import { emptyTeam, uniqueIds, type TeamData } from "./local-team-data";
export * from "./local-team-data";
export function fromLookup(preview: LookupPreview): TeamData {
  return { ...emptyTeam(), ids: [...preview.ids] };
}
export type LookupPreview = { season: string; gw: number; ids: number[] };
export type LookupContext = { season: string; targetGW: number | null; draftRevision: number };
export const validEntry = (s: unknown): s is string => typeof s === "string" && /^[1-9][0-9]{0,9}$/.test(s);
export const lookupUnavailable = "Team lookup unavailable. Build your squad manually.";
const failures: Record<number,string> = {
  400:"Enter a valid team ID (1 to 10 digits).", 403:"Lookup from this origin is not allowed.",
  404:"No published squad found.", 429:"Lookup is busy. Retry when ready.",
  502:"Published squad could not be verified. Retry or build manually.", 503:lookupUnavailable,
  504:"Lookup timed out. Retry or build manually.",
};

/** Invalidate on ID change/edit, season or GW change, tab leave, Cancel, Save and Clear.
 * Expected revision covers the draft, not only the last saved team. A stale success,
 * rejection or cleanup always returns null; it never clears a newer pending request.
 */
export class LookupSession {
  private seq = 0;
  private aborter: AbortController | null = null;
  lastBasis: "deadline" | "latest-checked" | null = null;
  lastThroughGW: number | null = null;
  // Native Window.fetch expects its global receiver; a class method call binds to this session.
  constructor(private readonly fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init)) {}
  get pending() { return this.aborter !== null; }
  invalidate() { ++this.seq; this.aborter?.abort(); this.aborter = null; this.lastBasis=null; this.lastThroughGW=null; }
  async request(entryId: string, initial: LookupContext, now: () => LookupContext = () => initial): Promise<LookupPreview|null> {
    this.invalidate();
    if (!validEntry(entryId)) throw new Error(failures[400]);
    const seq = this.seq, controller = new AbortController(), snapshot = { ...initial };
    this.aborter = controller;
    const active = () => { const cur=now(); return this.seq===seq && cur.season===snapshot.season && cur.targetGW===snapshot.targetGW && cur.draftRevision===snapshot.draftRevision; };
    try {
      const r = await this.fetcher("/api/team-lookup", { method:"POST", credentials:"omit", cache:"no-store", redirect:"error", headers:{"Content-Type":"application/json"}, body:JSON.stringify({entryId}), signal:controller.signal });
      if (!active()) return null;
      if (!r.ok) throw new Error(failures[r.status] || failures[502]);
      const p = await r.json() as LookupPreview;
      if (!active()) return null;
      if (!p || Object.keys(p).sort().join(",") !== "gw,ids,season" || p.season !== snapshot.season ||
        !Number.isInteger(p.gw) || p.gw < 1 || p.gw > 38 || !uniqueIds(p.ids) || p.ids.length !== 15) throw new Error(failures[502]);
      const basis=r.headers.get("X-FK-Lookup-Basis"), through=Number(r.headers.get("X-FK-Through-GW"));
      this.lastBasis=basis==="deadline"||basis==="latest-checked"?basis:null;
      this.lastThroughGW=Number.isInteger(through)&&through>=p.gw&&through<=38?through:null;
      return {season:p.season,gw:p.gw,ids:[...p.ids]};
    } catch (e) {
      if (!active()) return null;
      throw new Error(e instanceof Error && Object.values(failures).includes(e.message) ? e.message : "Lookup failed. Your draft is unchanged; retry or build manually.");
    } finally { if (active()) this.aborter=null; }
  }
}
