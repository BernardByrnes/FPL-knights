import { optimizerIssue,validatePlan,type OptPlan } from "./optimizer-validation";
import { validateTransfer,type TransferResult } from "./planning";
import type { Job,Request,Reply,Value,StrategyJob,TransferJob } from "../workers/protocol";
export type { Job,StrategyJob,TransferJob };
export interface JobHandle<T> {generation:number;fingerprint:string;result:Promise<T>}
/** One disposable module worker per explicit user action. Call cancel on all
 * input/view changes, and supply isCurrent to check the live revision/deadline
 * a final time before publishing or tracking the resolved result. */
export class PlanningJobs {
  private seq=0;
  private active: {worker:Worker;timer:ReturnType<typeof setTimeout>;reject:(e:Error)=>void}|null=null;
  constructor(private readonly factory=()=>{
    // Runtime URL: do not give Next/Turbopack a static import.meta.url worker entry;
    // its wrapper overrides the native worker type and emits a classic bootstrap.
    const entry = new URL("/vendor/highs-1.16.0/planner/workers/planner.worker.mjs", location.origin);
    return new Worker(entry,{type:"module",name:"FPL Knights planner"});
  }){}
  cancel(){
    this.seq++;
    const a=this.active;this.active=null;
    if(a){clearTimeout(a.timer);a.worker.onmessage=null;a.worker.onerror=null;a.worker.onmessageerror=null;
      a.worker.terminate();a.reject(new Error("Calculation cancelled or superseded."));}
  }
  submit(job:StrategyJob,isCurrent?:()=>boolean):JobHandle<OptPlan|null>;
  submit(job:TransferJob,isCurrent?:()=>boolean):JobHandle<TransferResult>;
  submit(job:Job,isCurrent=()=>true):JobHandle<Value> {
    this.cancel();
    const generation=this.seq,started=performance.now();
    // The full input fingerprint is transient and private to memory, never logged or sent over HTTP.
    const payload=structuredClone(job),fingerprint=JSON.stringify(payload);
    const result=new Promise<Value>((resolve,reject)=>{
      if(payload.kind==="strategy"){const issue=optimizerIssue(payload.input,payload.options);if(issue){reject(Error(issue));return;}}
      let worker:Worker;
      try{worker=this.factory();}catch{reject(Error("Planning worker could not start. Inputs retained; retry."));return;}
      const same=()=>generation===this.seq&&worker===this.active?.worker;
      const finish=(done:()=>void)=>{
        if(!same())return;
        clearTimeout(this.active!.timer);this.active=null;
        worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;worker.terminate();done();
      };
      const fail=(msg:string)=>finish(()=>reject(new Error(msg)));
      const timer=setTimeout(()=>fail("Calculation timed out. No partial advice; adjust inputs or retry."),15000);
      this.active={worker,timer,reject};
      worker.onerror=()=>fail("Planning worker failed. Inputs retained; retry.");
      worker.onmessageerror=()=>fail("Unreadable worker result. Inputs retained; retry.");
      worker.onmessage=(event:MessageEvent<Reply>)=>{
        if(!same())return;
        try{
          const a=event.data;
          if(!a||a.generation!==generation||a.fingerprint!==fingerprint||!isCurrent()){fail("Stale calculation discarded.");return;}
          if(performance.now()-started>=15000){fail("Calculation timed out; no partial advice.");return;}
          if(a.ok!==true){fail(a.message||"Calculation failed. Inputs retained; retry.");return;}
          const valid=payload.kind==="strategy"
            ? a.value===null||validatePlan(payload.input,payload.options,a.value)
            : validateTransfer(payload.input,a.value);
          if(!valid){fail("Result failed validation; no plan was applied.");return;}
          if(!isCurrent()||performance.now()-started>=15000){fail("Expired calculation discarded.");return;}
          finish(()=>resolve(a.value));
        }catch{fail("Invalid planning result. Inputs retained; retry.");}
      };
      const msg:Request={generation,fingerprint,job:payload};
      try{worker.postMessage(msg);}catch{fail("Could not submit calculation. Inputs retained; retry.");}
    });
    return {generation,fingerprint,result};
  }
}
