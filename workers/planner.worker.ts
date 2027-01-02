import type { Highs } from "highs";
import { optimizeWith } from "../lib/optimizer-engine";
import { validatePlan } from "../lib/optimizer-validation";
import { planTransfers,validateTransfer } from "../lib/planning";
import type { Request,Reply,Value } from "./protocol";
const base="/vendor/highs-1.16.0/";
async function initialize():Promise<Highs>{
  const entry=new URL(base+"highs.mjs",self.location.origin);
  // This ESM is copied unmodified with its licence and WASM before build.
  // Native import avoids bundling Emscripten's dormant Node-only branch.
  const mod=await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ entry.href);
  return mod.default({locateFile:(file:string)=>{
    if(file!=="highs.wasm")throw Error("Unrecognized solver asset.");
    return new URL(base+"highs.wasm",self.location.origin).href;
  }});
}
self.onmessage=async(event:MessageEvent<Request>)=>{
  const {generation,fingerprint,job}=event.data;
  const envelope={generation,fingerprint};let reply:Reply;
  try {
    let value:Value;
    if(job.kind==="strategy"){
      value=optimizeWith(await initialize(),job.input,job.options);
      if(value!==null&&!validatePlan(job.input,job.options,value))throw Error("Strategy validation failed.");
    } else {
      value=planTransfers(job.input,performance.now()+14500);
      if(!validateTransfer(job.input,value))throw Error("Transfer validation failed.");
    }
    reply={...envelope,ok:true,value};
  } catch(e) {reply={...envelope,ok:false,message:e instanceof Error?e.message:"Calculation failed."};}
  self.postMessage(reply);
};
