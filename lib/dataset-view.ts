import type {Dataset,DatasetView,Player,Week} from './types';
const pick=<T extends object,K extends keyof T>(r:T,keys:readonly K[]):Pick<T,K>=>Object.fromEntries(keys.filter(k=>k in r).map(k=>[k,r[k]])) as Pick<T,K>;
const playerKeys=['id','name','fullName','team','teamCode','position','price','points','minutes','starts','goals','assists','xg','xa','xgi','cleanSheets','defensive','form','ppg','yellowCards','clubMatchesPlayed','status','news','chanceNext','ownership','transfersIn','transfersOut','priceChange'] as const satisfies readonly (keyof Player)[];
const weekKeys=['gw','points','minutes','xg','xa','goals','assists','starts','cleanSheets','defensive','matchCount','venue','shots','positionAtMatch'] as const satisfies readonly (keyof Week)[];
export function datasetView(data:Dataset):DatasetView{
 return {...pick(data,['schemaVersion','season','snapshotGameweek','updatedAt','completedGameweeks','nextGameweek','deadline']),fixtureCoverage:data.fixtureCoverage,
 fixtures:data.fixtures?.map(f=>pick(f,['gw','matchId','home','away'])),teamChances:data.teamChances?.map(c=>pick(c,['gw','matchId','team','opponent','atHome','cleanSheet','toScore'])),results:data.results?.map(r=>pick(r,['gw','matchId','home','away','homeScore','awayScore'])),players:data.players.map(p=>({...pick(p,playerKeys),weeks:p.weeks.map(w=>pick(w,weekKeys))}))};
}
