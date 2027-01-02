import { recommendationEligible } from "./captains";
import { projectionTotal } from "./projections";
import type { Player, ProjectionView } from "./types";
/** Compare incoming raw points with the current player's hold total over exactly the same horizon. */
export function finderRanks(players:readonly Player[], data:ProjectionView, outgoing:Player|undefined,
  maxPrice:number, weeks:number[], differentials:boolean) {
  const rows=new Map(data.rows.map(r=>[r.id,r])), baseline=projectionTotal(outgoing?rows.get(outgoing.id):undefined,weeks,"points");
  const replacements = outgoing && baseline!==null && Number.isFinite(maxPrice)&&maxPrice>0 && weeks.length>0 ? players.flatMap(player=>{
    if (player.id===outgoing.id || player.position!==outgoing.position || player.price===null || !Number.isFinite(player.price) || player.price<=0
      || player.price>maxPrice || !recommendationEligible(player)
      || (differentials && (player.ownership==null || !Number.isFinite(player.ownership) || player.ownership<0 || player.ownership>=10))) return [];
    const points=projectionTotal(rows.get(player.id),weeks,"points");
    return points===null?[]:[{player,points}];
  }).sort((a,b)=>b.points-a.points || a.player.price!-b.player.price! || a.player.id-b.player.id).slice(0,5) : [];
  return {baseline,replacements,hold:baseline!==null && !!replacements.length && replacements[0].points<=baseline};
}
