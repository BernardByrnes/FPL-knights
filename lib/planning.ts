import {
  ROLES, ascending, cents, chooseLineup, eligible, evaluate, legalRoster, lex, lineupIssue,
  roleIndex, roleTable, sameIds, validId, validWeeks, validateLineup, weekCell,
  type PlanInput, type PlanningPlayer, type RoleTable, type WeekLineup,
} from "./planning-lineup";
export * from "./planning-lineup";

export interface TransferChoice {
  kind:"move"|"hold"; out:number[]; in:number[]; hold:number; gross:number; hit:number; net:number; remaining10:number;
  weeks:WeekLineup[];
}
export interface TransferCoverage { considered:number; feasible:number; singles:number; pairs:number; incoming:number; pairPool:number }
export type TransferResult =
  | {kind:"unavailable";reason:string}
  | (TransferChoice & { alternatives:TransferChoice[]; baseline:WeekLineup[]; coverage:TransferCoverage; explanation:string });
type Evaluated = {od:PlanningPlayer[]; inc:PlanningPlayer[]; score100:number; hit:number; net100:number; remaining10:number};
const sum=(ns:readonly number[])=>ns.reduce((t,n)=>t+n,0);
const changeOrder=(a:PlanningPlayer,b:PlanningPlayer)=>roleIndex(a)-roleIndex(b)||a.id-b.id;
const compare=(a:Evaluated,b:Evaluated)=>b.net100-a.net100||a.od.length-b.od.length||b.remaining10-a.remaining10 ||
  lex(a.od.map(p=>p.id).sort(ascending),b.od.map(p=>p.id).sort(ascending)) ||
  lex(a.inc.map(p=>p.id).sort(ascending),b.inc.map(p=>p.id).sort(ascending));
function preflight(s:PlanInput):{owned:PlanningPlayer[]} | {reason:string} {
  if (!validWeeks(s.gw)) return {reason:"No contiguous forecast window is available."};
  if (!Array.isArray(s.players)||s.players.some(p=>!validId(p.id)) || new Set(s.players.map(p=>p.id)).size!==s.players.length)
    return {reason:"Player IDs are missing or duplicated."};
  const byId=new Map(s.players.map(p=>[p.id,p]));
  const owned=(s.owned??[]).map(id=>byId.get(id)).filter((p):p is PlanningPlayer=>!!p);
  if (owned.length!==s.owned?.length||!legalRoster(owned)) return {reason:"Correct the 15-player roster, roles and club limits."};
  if (!Number.isSafeInteger(s.bank10)||s.bank10!<0||s.bank10!>9999||!Number.isInteger(s.ft)||s.ft!<0||s.ft!>5 ||
      (s.financeGW!==undefined && s.financeGW!==s.gw[0]) ||
      owned.some(p=>!Number.isSafeInteger(p.sell10)||p.sell10!<=0||!Number.isSafeInteger(p.price10)||p.sell10!>p.price10!))
    return {reason:"Confirm bank, remaining free transfers and all 15 sale prices for this gameweek."};
  if (s.maxMoves!==undefined && ![0,1,2].includes(s.maxMoves)) return {reason:"Choose zero, one or two changes."};
  for(let w=0;w<s.gw.length;w++){
    const issue=lineupIssue(owned,w);
    if(issue)return {reason:"GW"+s.gw[w]+": "+issue};
  }
  return {owned};
}
function replace(owned:readonly PlanningPlayer[],od:readonly number[],ps:readonly PlanningPlayer[]){
  return [...owned.filter(p=>!od.includes(p.id)),...ps];
}
function lineups(roster:PlanningPlayer[],gw:number[]):WeekLineup[]{
  return gw.map((g,w)=>({...chooseLineup(roster,w)!,gw:g}));
}

/** Exact scan of all singles and the contract's bounded, explicitly counted pair pools.
 * Per-role scoring tables allow identical unaffected groups to be reused rather than
 * sorting fifteen players across every formation for every candidate.
 */
export function planTransfers(s:PlanInput,deadline=Infinity):TransferResult {
  const prep=preflight(s); if ("reason" in prep) return {kind:"unavailable",reason:prep.reason};
  const {owned}=prep, gw=s.gw, N=gw.length, ft=s.ft!, bank=s.bank10!, max=s.maxMoves??2;
  const baseline=lineups(owned,gw), hold100=sum(baseline.map(v=>cents(v.score)));
  const selected=new Set(owned.map(p=>p.id)), club=new Map<string,number>();
  owned.forEach(p=>club.set(p.team,(club.get(p.team)??0)+1));
  const byRole=ROLES.map(r=>owned.filter(p=>p.position===r).sort(changeOrder));
  const available=s.players.filter(p=>!selected.has(p.id)&&eligible(p,N));
  const weight=(p:PlanningPlayer)=>sum(p.points.slice(0,N).map(q=>cents(q!)));
  const pool=ROLES.map(r=>available.filter(p=>p.position===r).sort((a,b)=>weight(b)-weight(a)||a.price10!-b.price10!||a.id-b.id));
  const short=pool.map(v=>v.slice(0,12));
  const table=(roster:PlanningPlayer[])=>gw.map((_,w)=>roleTable(roster.map(p=>weekCell(p,w))));
  const common=byRole.map(table);
  const cache=new Map<string,RoleTable[]>(); // same-role, single-change tables only
  const variants=(r:number,od:PlanningPlayer[],inc:PlanningPlayer[])=>{
    if(!od.length)return common[r];
    const key=od[0].id+":"+inc[0].id;
    if(od.length===1 && cache.has(key))return cache.get(key)!;
    const result=table(replace(byRole[r],od.map(p=>p.id),inc));
    if(od.length===1)cache.set(key,result);
    return result;
  };
  const hold:Evaluated={od:[],inc:[],score100:hold100,net100:0,hit:0,remaining10:bank};
  let best:Evaluated[]=[hold];
  const coverage:TransferCoverage={considered:0,feasible:0,singles:0,pairs:0,incoming:available.length,pairPool:sum(short.map(v=>v.length))};
  function scan(out:PlanningPlayer[],incoming:PlanningPlayer[]){
    coverage.considered++; if(out.length===1)coverage.singles++; else coverage.pairs++;
    if((coverage.considered&63)===0 && performance.now()>deadline)throw Error("Transfer search timed out; no partial advice.");
    const remaining10=bank+sum(out.map(p=>p.sell10!))-sum(incoming.map(p=>p.price10!));
    if(remaining10<0)return;
    for(const p of incoming){
      let n=club.get(p.team)??0;
      for(const q of out)if(q.team===p.team)n--;
      for(const q of incoming)if(q.team===p.team)n++;
      if(n>3)return;
    }
    const roleTables=common.slice();
    for(const r of new Set(out.map(roleIndex))){
      roleTables[r]=variants(r,out.filter(p=>roleIndex(p)===r),incoming.filter(p=>roleIndex(p)===r));
    }
    let total=0;
    for(let w=0;w<N;w++) {
      const value=evaluate(roleTables.map(t=>t[w]),"auto",false);
      if(value===null)return;
      total+=value;
    }
    coverage.feasible++;
    const hit=4*Math.max(0,out.length-ft);
    const v:Evaluated={od:out,inc:incoming,score100:total,hit,net100:total-hold100-hit*100,remaining10};
    if(best.length<6 || compare(v,best[best.length-1])<0){best=[...best,v].sort(compare).slice(0,6);}
  }
  const ordered=[...owned].sort(changeOrder);
  if(max>=1)for(const p of ordered)for(const q of pool[roleIndex(p)])scan([p],[q]);
  if(max===2)for(let i=0;i<ordered.length;i++){
    const a=ordered[i],r=roleIndex(a);
    for(let j=i+1;j<ordered.length;j++){
      const b=ordered[j],v=roleIndex(b);
      for(let k=0;k<short[r].length;k++)for(let m=r===v?k+1:0;m<short[v].length;m++)
        scan([a,b],[short[r][k],short[v][m]]);
    }
  }
  if(performance.now()>deadline)throw Error("Transfer search timed out; no partial advice.");
  const choice=(a:Evaluated):TransferChoice=>{
    const out=a.od.slice().sort(changeOrder).map(p=>p.id),to=a.inc.slice().sort(changeOrder);
    return {kind:out.length?"move":"hold",out,in:to.map(p=>p.id),hold:hold100/100,gross:(a.score100-hold100)/100,
      hit:a.hit,net:a.net100/100,remaining10:a.remaining10,weeks:out.length?lineups(replace(owned,out,to),gw):baseline};
  };
  const lead=choice(best[0]);
  const reason=lead.kind==="move"?(lead.hit?"Positive net gain after the hit.":"Positive net gain; no transfer hit."):
    ft>0&&ft<5&&gw[0]<38?"Roll a transfer.":ft===5?"Hold. You are at the free-transfer cap.":"Hold.";
  return {...lead, baseline, alternatives:best.slice(1).map(choice), coverage, explanation:reason+" Best of evaluated moves."};
}
export function validateTransfer(s:PlanInput,result:unknown):boolean {
  if(!result||typeof result!=="object")return false;
  const a=result as TransferResult;
  const prep=preflight(s);
  if(a.kind==="unavailable")return "reason" in prep && a.reason===prep.reason;
  if("reason" in prep || (a.kind!=="hold"&&a.kind!=="move"))return false;
  const {owned}=prep,gw=s.gw, byId=new Map(s.players.map(p=>[p.id,p])), ids=new Set(owned.map(p=>p.id));
  if(!Array.isArray(a.baseline)||a.baseline.length!==gw.length ||
      a.baseline.some((v,w)=>!v||v.gw!==gw[w]||!validateLineup(owned,w,v))||
      !Array.isArray(a.alternatives)||a.alternatives.length>5||!a.coverage ||
      ![a.coverage.considered,a.coverage.feasible,a.coverage.singles,a.coverage.pairs,a.coverage.incoming,a.coverage.pairPool]
        .every(n=>Number.isSafeInteger(n)&&n>=0)||a.coverage.considered!==a.coverage.singles+a.coverage.pairs||
      a.coverage.feasible>a.coverage.considered||a.coverage.pairPool>48||a.coverage.pairPool>a.coverage.incoming||
      a.alternatives.length!==Math.min(5,a.coverage.feasible))return false;
  const base=sum(a.baseline.map(v=>cents(v.score)));
  const previous=new Set<string>(); const ranking:Evaluated[]=[];
  for(const v of [a,...a.alternatives]){
    if(!v||!Array.isArray(v.out)||!Array.isArray(v.in)||v.out.length!==v.in.length||
      v.out.length>(s.maxMoves??2)||new Set(v.out).size!==v.out.length||new Set(v.in).size!==v.in.length||
      v.out.some(id=>!ids.has(id))||v.in.some(id=>ids.has(id)||!byId.has(id))||v.kind!==(v.out.length?"move":"hold"))return false;
    const od=v.out.map(id=>byId.get(id)!),inc=v.in.map(id=>byId.get(id)!);
    if(od.some((p,i)=>p.position!==inc[i].position||!eligible(inc[i],gw.length))||
       !sameIds(od.slice().sort(changeOrder).map(p=>p.id),v.out)||!sameIds(inc.slice().sort(changeOrder).map(p=>p.id),v.in)) return false;
    const key=v.out.join(",")+":"+v.in.join(",");
    if(previous.has(key))return false;
    previous.add(key);
    const ps=replace(owned,v.out,inc),remaining=s.bank10!+sum(od.map(p=>p.sell10!))-sum(inc.map(p=>p.price10!));
    if(!legalRoster(ps)||v.remaining10!==remaining||remaining<0||!Array.isArray(v.weeks)||v.weeks.length!==gw.length||
      v.weeks.some((wk,w)=>!wk||wk.gw!==gw[w]||!validateLineup(ps,w,wk)))return false;
    const score100=sum(v.weeks.map(w=>cents(w.score))),gross=score100-base,hit=4*Math.max(0,v.out.length-s.ft!);
    if(v.hold!==base/100||v.gross!==gross/100||v.hit!==hit||v.net!==(gross-hit*100)/100)return false;
    ranking.push({od,inc,score100,hit,net100:gross-hit*100,remaining10:remaining});
  }
  return !(a.kind==="move"&&a.net<=0) && ranking.every((v,i)=>i===0||compare(ranking[i-1],v)<=0);
}
