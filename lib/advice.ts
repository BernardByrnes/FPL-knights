export type AdviceState = "ready" | "closed" | "missing" | "stale";
export const MAX_AGE = 48 * 60 * 60 * 1000;
export function windowGws(start: number | null | undefined): number[] {
 return typeof start === "number" && Number.isInteger(start) && start >= 1 && start <= 38
  ? Array.from({ length: Math.min(5,39-start) },(_,i)=>start+i) : [];
}
export function forecastState(now: number, deadline:number|null, forecastAt:number|null, seasonAt:number|null): AdviceState {
 if(Number.isFinite(now)&&deadline!==null&&Number.isFinite(deadline)&&now>=deadline)return "closed";
 if(!Number.isFinite(now)||deadline===null||!Number.isFinite(deadline)||forecastAt===null||seasonAt===null||!Number.isFinite(forecastAt)||!Number.isFinite(seasonAt)||forecastAt>now||seasonAt>now)return "missing";
 return now-forecastAt>MAX_AGE||now-seasonAt>MAX_AGE ? "stale" : "ready";
}
export const adviceLabel:Record<Exclude<AdviceState,"ready">,string>={
 closed:"The deadline has passed. Current recommendations are closed.",
 stale:"Data is more than 48 hours old. Browse the figures, but wait for fresh recommendations.",
 missing:"Current recommendations need a verified deadline and complete, dated forecast."
};

export {rankCaptains} from "./captains.ts";
