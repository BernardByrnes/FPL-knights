"use client";
import {useCallback,useSyncExternalStore} from "react";
import {forecastState,MAX_AGE,type AdviceState} from "./advice";
import type {DatasetView,ProjectionView} from "./types";
import {windowGws} from "./advice";
export function useAdvice(data:DatasetView|null, projection:ProjectionView|null){
 const d=data?.deadline?Date.parse(data.deadline):null, f=projection?Date.parse(projection.updatedAt):null, s=data?Date.parse(data.updatedAt):null;
 const windows=windowGws(data?.nextGameweek);
 const full=!!projection&&windows.length>0&&windows.join(",")===projection.gameweeks.join(",");
 const get=useCallback(()=>{const state=forecastState(Date.now(),d,f,s);return state==="ready"&&!full?"missing":state},[d,f,s,full]);
 const sub=useCallback((notify:()=>void)=>{
  let timer:ReturnType<typeof setTimeout>;
  function tick(){notify();clearTimeout(timer);const now=Date.now();
   const boundaries=[d,s,f,s==null?null:s+MAX_AGE+1,f==null?null:f+MAX_AGE+1].filter((n):n is number=>n!=null&&Number.isFinite(n)&&n>now);
   timer=setTimeout(tick,Math.max(1,Math.min(60_000,...boundaries.map(v=>v-now))));}
  tick();window.addEventListener("focus",tick);document.addEventListener("visibilitychange",tick);
  return ()=>{clearTimeout(timer);window.removeEventListener("focus",tick);document.removeEventListener("visibilitychange",tick)};
 },[d,s,f]);
 const state=useSyncExternalStore(sub,get,()=>"missing" as AdviceState);
 return {state,current:get};
}
