import "server-only";
import { unstable_cache } from "next/cache";
import { fetchPinnedProjection } from "./history-projection.mjs";

const load=unstable_cache(fetchPinnedProjection,["fpl-optimized-personal-projections-v2"],{revalidate:3600});

export async function loadProjections(start:number|null) {
  if(start===null)return null;
  try{return await load(start)}
  catch(error){
    console.warn("Projections unavailable:",error instanceof Error?error.message:"unknown source error");
    return null;
  }
}
