import {describe,expect,it} from "vitest";
import {captureDecision,HISTORY_WINDOW_MS as W} from "../lib/history";
describe("A04 capture decision on trusted UTC milliseconds",()=>{
  const end=Date.UTC(2027,0,5), ok={deadline:end,sourceAt:end-3600000,observedAt:end-1,previousAt:null};
  it("writes only a newer source and rejects the exact deadline",()=>{
    expect(captureDecision(ok)).toBe("write");
    for(const observedAt of [end,end+1])expect(captureDecision({...ok,observedAt})).toBe("reject");
    for(const previousAt of [ok.sourceAt,ok.sourceAt+1])expect(captureDecision({...ok,previousAt})).toBe("keep");
    expect(captureDecision({...ok,previousAt:ok.sourceAt-1})).toBe("write");
  });
  it("rejects future, malformed or expired vintage; includes exact 48h boundary",()=>{
    for(const sourceAt of [end,NaN,Infinity,-1,1.25,ok.observedAt-W-1])expect(captureDecision({...ok,sourceAt})).toBe("reject");
    expect(captureDecision({...ok,sourceAt:ok.observedAt-W})).toBe("write");
    expect(captureDecision({...ok,sourceAt:end-W-1,observedAt:end-W-1})).toBe("reject");
    expect(captureDecision({...ok,sourceAt:end-W,observedAt:end-W})).toBe("write");
    expect(captureDecision({...ok,deadline:ok.observedAt})).toBe("reject");
  });
});
