import { readSeason } from "@/lib/read-season";
import { handleTeamLookup, methodNotAllowed } from "@/lib/team-provider";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export function POST(request:Request) {
  return handleTeamLookup(request,{
    season:readSeason,
    enabled:process.env.FK_TEAM_PROVIDER_ENABLED==="1",
    providerOrigin:process.env.FK_TEAM_PROVIDER_ORIGIN,
  });
}
export const GET=methodNotAllowed;
export const PUT=methodNotAllowed;
export const PATCH=methodNotAllowed;
export const DELETE=methodNotAllowed;
export const HEAD=methodNotAllowed;
export const OPTIONS=methodNotAllowed;
