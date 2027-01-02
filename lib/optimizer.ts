/** Node/test entry point. Browser production code loads HiGHS only inside its dedicated worker. */
import loadHighs from "highs";
import { optimizeWith } from "./optimizer-engine";
import { defaultOptions, type OptOptions } from "./optimizer-validation";
import type { PlanInput } from "./planning-lineup";
export * from "./optimizer-validation";
let runtime: ReturnType<typeof loadHighs> | undefined;
export async function solvePlan(input:PlanInput,options:OptOptions=defaultOptions()){
  runtime ??= loadHighs().catch(e=>{runtime=undefined;throw e;});
  return optimizeWith(await runtime,input,options);
}
