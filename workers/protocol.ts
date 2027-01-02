import type { PlanInput } from "../lib/planning-lineup";
import type { OptOptions,OptPlan } from "../lib/optimizer-validation";
import type { TransferResult } from "../lib/planning";
export type StrategyJob={kind:"strategy";input:PlanInput;options:OptOptions;revision:string};
export type TransferJob={kind:"transfer";input:PlanInput;revision:string};
export type Job=StrategyJob|TransferJob;
export type Value=OptPlan|TransferResult|null;
export type Request={generation:number;fingerprint:string;job:Job};
export type Reply={generation:number;fingerprint:string;ok:true;value:Value}|{generation:number;fingerprint:string;ok:false;message:string};
