import {afterEach,describe,it,expect,vi} from "vitest";
import {PlanningJobs} from "../lib/planning-jobs";
import {planTransfers} from "../lib/planning";
import type {Request,Reply,Value} from "../workers/protocol";
import {small} from "./planning-fixture";
class TestWorker {
  msg!:Request;stopped=0;onmessage:((e:MessageEvent<Reply>)=>void)|null=null;onerror:(()=>void)|null=null;
  postMessage(v:Request){this.msg=v;} terminate(){this.stopped++;}
  reply(result:Value){this.onmessage?.(new MessageEvent<Reply>("message",{data:{...this.msg,ok:true,value:result}}));}
}
afterEach(()=>vi.useRealTimers());
describe("A19/A21 generation, hard bounds, crashes and validation",()=>{
  it("drops a superseded result; old cleanup cannot settle the new job",async()=>{
    const workers:TestWorker[]=[];const jobs=new PlanningJobs(()=>{const w=new TestWorker();workers.push(w);return w as unknown as Worker;});
    const job={kind:"transfer" as const,input:small(),revision:"first"},first=jobs.submit(job).result.catch(e=>e.message);
    const old=workers[0].onmessage!,second=jobs.submit({...job,revision:"next"});
    expect(await first).toMatch(/cancelled/);expect(workers[0].stopped).toBe(1);
    old(new MessageEvent<Reply>("message",{data:{...workers[0].msg,ok:true,value:planTransfers(job.input)}}));
    workers[1].reply(planTransfers(job.input));expect((await second.result).kind).toBe("move");expect(workers[1].stopped).toBe(1);
  });
  it("cancels synchronously and rejects a bad result, stale revision, crash or timeout",async()=>{
    vi.useFakeTimers();let worker:TestWorker;
    const jobs=new PlanningJobs(()=>{worker=new TestWorker();return worker as unknown as Worker;});
    const arg={kind:"transfer" as const,input:small(),revision:"r"};
    const c=jobs.submit(arg).result.catch(e=>e.message);jobs.cancel();expect(await c).toMatch(/cancelled/);
    const b=jobs.submit(arg).result.catch(e=>e.message);worker!.reply(null);expect(await b).toMatch(/validation/);
    const stale=jobs.submit(arg,()=>false).result.catch(e=>e.message);worker!.reply(null);expect(await stale).toMatch(/Stale/);
    const crash=jobs.submit(arg).result.catch(e=>e.message);worker!.onerror!();expect(await crash).toMatch(/failed/);
    const timed=jobs.submit(arg).result.catch(e=>e.message);vi.advanceTimersByTime(15001);expect(await timed).toMatch(/timed out/);expect(worker!.stopped).toBe(1);
  });
});
