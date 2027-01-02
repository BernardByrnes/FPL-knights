import type {PlanInput,PlanningPlayer} from "../lib/planning-lineup";
export function small():PlanInput{
  const points=[[5,1],[1,5],[5,5],[4,4],[3,3],[1,1],[0,0],[9,4],[7,7],[6,6],[5,5],[1,1],[8,10],[6,6],[4,4],[11,0]];
  const ps:PlanningPlayer[]=points.map((v,i)=>({id:i+1,position:i<2?"Goalkeeper":i<7?"Defender":i<12?"Midfielder":"Forward",team:"C"+(i===15?6:i%5+1),price10:i===15?54:50,sell10:i===15?null:50,minutes:[90,90],points:v,status:"a"}));
  return {season:"2026-2027",gw:[37,38],ft:0,bank10:4,owned:ps.slice(0,15).map(p=>p.id),players:ps};
}
export function brute(ps:PlanningPlayer[],w:number){
  let high=-Infinity;
  // Enumerate the four omitted indices; no production ranking code is called.
  for(let a=0;a<12;a++)for(let b=a+1;b<13;b++)for(let c=b+1;c<14;c++)for(let d=c+1;d<15;d++){
    const xi=ps.filter((_,i)=>i!==a&&i!==b&&i!==c&&i!==d);
    const by=(role:string)=>xi.filter(p=>p.position===role).length;
    if(by("Goalkeeper")!==1||by("Defender")<3||by("Midfielder")<2||by("Forward")<1)continue;
    const score=xi.map(p=>p.points[w]!);
    high=Math.max(high,score.reduce((t,n)=>t+n,0)+Math.max(...score));
  }
  return high;
}
