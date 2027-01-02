import type { Highs } from "highs";
import { activeWeeks, allowed, optimizerIssue, rosterResult, validatePlan, type OptOptions, type OptPlan } from "./optimizer-validation";
import { cents, formations, formationName, legalRoster, QUOTAS, roleIndex, type PlanInput, type PlanningPlayer } from "./planning-lineup";

type Row = [number,number][];
const plus=(ids:number[]):Row => ids.map(i=>[i,1]);
const range=(n:number)=>Array.from({length:n},(_,i)=>i);
function startingIncumbent(players:PlanningPlayer[],s:PlanInput,o:OptOptions):OptPlan|null {
  // An incumbent is a starting point, never a restriction of the MILP or proof.
  const lock=new Set(o.lock), locked=players.filter(p=>lock.has(p.id)), n=activeWeeks(s,o).length;
  const x=(p:PlanningPlayer)=>p.points.slice(0,n).reduce<number>((a,v)=>a+cents(v!),0);
  const sorted=players.slice().sort((a,b)=>a.price10!-b.price10!||x(b)-x(a)||a.id-b.id);
  const buckets=QUOTAS.map((_,r)=>sorted.filter(p=>roleIndex(p)===r&&!lock.has(p.id)));
  let best:OptPlan|null=null;
  const visit=(team:PlanningPlayer[])=>{
    if (!legalRoster(team) || team.reduce((t,p)=>t+p.price10!,0)>o.budget10) return;
    const v=rosterResult(team,s,o,0);
    if(v && (!best||v.score>best.score) && validatePlan(s,o,v))best=v;
  };
  for(let turn=0;turn<4;turn++){
    const roster=[...locked],clubs=new Map<string,number>();
    for(const p of locked) clubs.set(p.team,(clubs.get(p.team)??0)+1);
    for(let step=0;step<4;step++){
      const r=(turn+step)%4;
      let need=QUOTAS[r]-locked.filter(p=>roleIndex(p)===r).length;
      for(const p of buckets[r]){
        if(need===0)break;
        if((clubs.get(p.team)??0)>=3)continue;
        roster.push(p);clubs.set(p.team,(clubs.get(p.team)??0)+1);need--;
      }
    }
    if(roster.length!==15)continue;
    visit(roster);
    // If this roster was excluded, find a legal nearby incumbent.
    if(!best&&o.avoid.length){
      for(let i=0;i<roster.length&&!best;i++){
        const old=roster[i];if(lock.has(old.id))continue;
        for(const p of buckets[roleIndex(old)]){
          if(roster.includes(p))continue;
          const t=roster.slice(); t[i]=p; visit(t); if(best)break;
        }
      }
    }
    if(best)break;
  }
  return best;
}

/** All eligible players are present in every stage. Solve the four lexicographic
 * objectives in order, fixing an exact integer optimum after each proof. */
export function optimizeWith(highs:Highs,s:PlanInput,o:OptOptions):OptPlan|null {
  const issue=optimizerIssue(s,o);
  if(issue)return null;
  const gw=activeWeeks(s,o), periods=gw.length;
  const ps=s.players.filter(p=>allowed(p,periods,o)).sort((a,b)=>a.id-b.id);
  const n=ps.length, pidx=range(n), roles=QUOTAS.map((_,r)=>pidx.filter(i=>roleIndex(ps[i])===r));
  if(roles.some((ids,r)=>ids.length<QUOTAS[r]))return null;
  const deadline=performance.now()+10000;
  const totalCols=n*(1+2*periods), start=(i:number,w:number)=>n*(1+2*w)+i, cap=(i:number,w:number)=>n*(2+2*w)+i;
  const costs=range(4).map(()=>new Float64Array(totalCols));
  const lo=new Float64Array(totalCols), hi=new Float64Array(totalCols).fill(1);
  const lower:number[]=[],upper:number[]=[],rowStarts:number[]=[0],indices:number[]=[],coeff:number[]=[];
  const add=(values:Row,l:number,u:number)=>{
    lower.push(l); upper.push(u);
    for(const [i,v] of values)if(v){indices.push(i);coeff.push(v);}
    rowStarts.push(indices.length);
  };
  const inf=highs.infinity, clubs=new Map<string,number[]>();
  const locks=new Set(o.lock), idIndex=new Map(ps.map((p,i)=>[p.id,i]));
  ps.forEach((p,i)=>{
    lo[i]=locks.has(p.id)?1:0;
    let group=clubs.get(p.team); if(!group){group=[];clubs.set(p.team,group);} group.push(i);
    costs[2][i]=-p.price10!; costs[3][i]=-p.id;
    for(let w=0;w<periods;w++){
      const value=cents(p.points[w]!); costs[0][start(i,w)]=value; costs[0][cap(i,w)]=value; costs[1][i]+=value;
      add([[start(i,w),1],[i,-1]],-inf,0); add([[cap(i,w),1],[start(i,w),-1]],-inf,0);
    }
  });
  add(ps.map((p,i)=>[i,p.price10!]),-inf,o.budget10);
  roles.forEach((ids,r)=>add(plus(ids),QUOTAS[r],QUOTAS[r]));
  for(const group of clubs.values())add(plus(group),-inf,3);
  for(const ids of o.avoid){
    const vals=ids.flatMap(id=>idIndex.has(id)?[idIndex.get(id)!]:[]);
    if(vals.length===15)add(plus(vals),-inf,14);
  }
  const fixed=formations.find(f=>formationName(f)===o.formation), minima=[1,3,2,1];
  for(let w=0;w<periods;w++){
    add(plus(pidx.map(i=>start(i,w))),11,11);add(plus(pidx.map(i=>cap(i,w))),1,1);
    roles.forEach((ids,r)=>add(plus(ids.map(i=>start(i,w))),fixed?fixed[r]:minima[r],fixed?fixed[r]:r===0?1:QUOTAS[r]));
  }
  const model=highs.createModel({numCols:totalCols,numRows:lower.length,sense:highs.constants.objectiveSense.maximize,
    colCost:costs[0],colLower:lo,colUpper:hi,rowLower:lower,rowUpper:upper,integrality:new Int32Array(totalCols).fill(1),
    matrix:{format:"csr",numRows:lower.length,numCols:totalCols,starts:rowStarts,indices,values:coeff}});
  try {
    // This WASM build is single-threaded and rejects any explicit threads option.
    model.options.set({output_flag:false,random_seed:1,mip_rel_gap:0,mip_abs_gap:0});
    let incumbent:OptPlan|null=startingIncumbent(ps,s,o),passes=0;
    function seed(v:OptPlan){
      const vector=new Float64Array(totalCols);
      for(const id of v.ids)vector[idIndex.get(id)!]=1;
      v.weeks.forEach((w,k)=>{for(const id of w.xi)vector[start(idIndex.get(id)!,k)]=1;vector[cap(idIndex.get(w.captain)!,k)]=1;});
      return vector;
    }
    const status=highs.constants.modelStatus;
    for(let stage=0;stage<4;stage++){
      const remain=deadline-performance.now();
      if(remain<=0)break;
      if(stage)model.changeColsCost({kind:"range",from:0,to:totalCols-1},costs[stage]);
      if(incumbent)model.setSolution({colValue:seed(incumbent)});
      model.zeroAllClocks();
      model.options.set("time_limit",Math.max(.001,(deadline-performance.now())/1000));
      model.run();
      const outcome=model.getModelStatus(),optimal=outcome===status.optimal;
      if(outcome===status.infeasible){
        if(stage===0 && !incumbent)return null;
        throw Error("Inconsistent solver feasibility across verified stages.");
      }
      if(!optimal && outcome!==status.timeLimit)throw Error("Unexpected solver status: "+outcome);
      const primal=model.info.get("primal_solution_status");
      if(primal===highs.constants.solutionStatus.feasible){
        const v=model.getSolution().colValue, roster=ps.filter((_,i)=>v[i]>.5);
        const found=rosterResult(roster,s,o,passes);
        if(!found||!validatePlan(s,o,found))throw Error("Invalid native solver incumbent.");
        // A time-limited return must not displace a better seeded incumbent.
        const objective=(plan:OptPlan)=>[cents(plan.score),plan.ids.reduce((q,id)=>q+costs[1][idIndex.get(id)!],0),
          -plan.cost10,-plan.ids.reduce((a,b)=>a+b,0)];
        if(!incumbent || optimal || objective(found)[stage]>=objective(incumbent)[stage])incumbent=found;
      }
      if(!optimal)break;
      if(!incumbent || model.info.get("mip_gap")!==0)break;
      const value=Math.round(model.getObjectiveValue());
      const c=costs[stage], chosen=seed(incumbent);
      const verified=c.reduce((t,a,i)=>t+a*chosen[i],0);
      if(!Number.isSafeInteger(verified)||verified!==value)throw Error("Solver objective disagrees with independently selected XI or roster.");
      passes++;
      incumbent={...incumbent,proofPasses:passes,optimal:passes===4,status:passes===4?"Optimal":"Feasible - time limit"};
      if(stage<3){
        const ix:number[]=[],val:number[]=[];
        c.forEach((a,i)=>{if(a){ix.push(i);val.push(a);}});
        if(ix.length)model.addRow(value,value,{indices:ix,values:val});
      }
    }
    if(!incumbent)throw Error("Search timed out without a feasible incumbent. Retry with different constraints.");
    if(!validatePlan(s,o,incumbent))throw Error("Final strategy failed validation.");
    return incumbent;
  } finally {model.dispose();}
}
