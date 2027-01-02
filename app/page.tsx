import {createHash} from "node:crypto";
// Opaque version IDs distinguish public snapshots with equal timestamps without exposing upstream references.
const versionOf=(kind:string,value:string)=>createHash("sha256").update(kind+"\0"+value).digest("hex").slice(0,24);
import { readSeason } from "@/lib/read-season";
import { datasetView } from "@/lib/dataset-view";
import { loadProjections } from "@/lib/load-projections";
import { unstable_cache } from "next/cache";
import { connection } from "next/server";
import { buildSquad, SQUAD_BUDGET } from "@/lib/squad";
import Dashboard from "@/components/dashboard";
import {readAccuracySummary} from "@/lib/accuracy-reader.mjs";

const loadSquad = unstable_cache(buildSquad, ["gw-squad-v1", String(SQUAD_BUDGET)], { revalidate: 43200 });
export default async function Page(){
 // Render a fresh page from the data caches instead of caching the whole dashboard.
 await connection();
 const data=await readSeason();
 const projections=await loadProjections(data?.nextGameweek??null);
 const view=data?{...datasetView(data),revision:versionOf("season",data.sourceCommit)}:null;
 const projectionView=projections?{revision:versionOf("forecast",projections.sourceCommit),gameweeks:projections.gameweeks,updatedAt:projections.sourceUpdatedAt,rows:projections.rows.map(({id,weeks})=>({id,weeks}))}:null;
 const squad = view?.nextGameweek && projectionView
  ? await loadSquad(view.players, projectionView, view.nextGameweek).catch(error => {
     console.warn("Unable to optimize gameweek squad:", error);
     return null;
    })
  : null;
 const accuracy=data?await readAccuracySummary(data.season):null;
 return <Dashboard data={view} projections={projectionView} squad={squad} accuracy={accuracy}/>;
}
