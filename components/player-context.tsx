import { useId } from "react";
import type { Fixture, Player } from "@/lib/types";
import { oneBookingFromBan } from "@/lib/discipline";

export function normalizeName(value: string) {
 return value.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  .replaceAll("ø","o").replaceAll("ß","ss").replaceAll("ł","l");
}

const shirts: Record<string, [string, string]> = {
 ARS: ["#dc334d", "#f5efe6"], AVL: ["#8b3650", "#abd6ed"], BOU: ["#d53948", "#192331"],
 BRE: ["#d53948", "#fff1e7"], BHA: ["#3475d4", "#eff5ff"], CHE: ["#315ce0", "#d7e4ff"],
 COV: ["#82c8ee", "#315781"], CRY: ["#3b5bb4", "#ec4a5e"], EVE: ["#305dc5", "#efefff"],
 FUL: ["#f0f0ed", "#263041"], HUL: ["#f8a940", "#293240"], IPS: ["#3a70d2", "#e5eefa"],
 LEE: ["#f3f3ed", "#e8c246"], LIV: ["#d93249", "#ffe3d8"], MCI: ["#83c5ee", "#e6f4ff"],
 MUN: ["#dc3a4e", "#263041"], NEW: ["#edeef1", "#273040"], NFO: ["#dc374a", "#fff2da"],
 SUN: ["#ee4057", "#f5f1ea"], TOT: ["#f2f2ef", "#36436a"],
};
const striped = new Set(["BOU", "BRE", "BHA", "CRY", "HUL", "NEW", "SUN"]);

export function Kit({ player }: { player: Player }) {
 const goalkeeper = player.position === "Goalkeeper";
 const [body, sleeves] = goalkeeper ? ["#f6ba33", "#dd8e19"] : shirts[player.team] ?? ["#8297b2", "#e2eaf5"];
 const stripes = !goalkeeper && striped.has(player.team);
 const contrastSleeve = !stripes && !goalkeeper && ["ARS", "AVL"].includes(player.team);
 const shade = useId();
 const shape = "M23 3 Q32 7 41 3 L53 7 63 21 52 29 48 24 49 56 Q32 60 15 56 L16 24 12 29 1 21 11 7Z";
 return <span className="kit" aria-hidden="true"><svg viewBox="0 0 64 61" fill="none">
  <defs>
   <linearGradient id={shade}>
    <stop stopColor="#000" stopOpacity=".22"/><stop offset=".17" stopColor="#fff" stopOpacity=".12"/>
    <stop offset=".25" stopColor="#000" stopOpacity=".33"/><stop offset=".34" stopColor="#fff" stopOpacity=".04"/>
    <stop offset=".48" stopColor="#fff" stopOpacity=".18"/><stop offset=".61" stopColor="#fff" stopOpacity="0"/>
    <stop offset=".76" stopColor="#000" stopOpacity=".35"/><stop offset=".86" stopColor="#fff" stopOpacity=".1"/>
    <stop offset="1" stopColor="#000" stopOpacity=".28"/>
   </linearGradient>
  </defs>
  <path d={shape} fill={body} stroke="#fff" strokeOpacity=".18" strokeLinejoin="round"/>
  {stripes && <path fill={sleeves} d="M18 5 23 3V57L17 56ZM29 6H35V58H29ZM41 3 46 5 47 56 41 57Z"/>}
  {contrastSleeve && <path fill={sleeves} d="M11 7 1 21 12 29 16 24Q17 12 11 7M53 7 63 21 52 29 48 24Q47 12 53 7"/>}
  <path stroke={sleeves} strokeWidth="2.6" d="M2 19 13 27M62 19 51 27"/>
  <path fill="#000" opacity=".23" d="M15 55Q32 58 49 55V57Q32 60 15 57ZM16 22 11 7 18 16ZM48 22 53 7 46 16Z"/>
  <path fill="#fff" opacity=".19" d="M11 7 23 3 24 7 13 10ZM41 3 53 7 51 10 40 7ZM21 33 20 54 24 51ZM44 31 41 51 45 55Z"/>
  <path fill="#131923" stroke={sleeves} strokeWidth="2" d="M24 3Q32 6 40 3Q39 10 32 12 25 10 24 3Z"/>
  <path fill={sleeves} d="M20 19 26 16 27 19ZM37 16H44V20L40.5 23 37 20Z"/>
  <path d="M38 17H43V19.5L40.5 21.5 38 19.5Z" fill={body}/>
  <path d={shape} fill={`url(#${shade})`}/>
 </svg></span>;
}

const availability: Record<string, string> = {
 d: "Doubtful", i: "Injured", s: "Suspended", u: "Unavailable", n: "Unavailable",
};
export function PlayerFlags({ player }: { player: Player }) {
 const label = availability[player.status ?? ""];
 const yellows = player.yellowCards;
 const atRisk = oneBookingFromBan(yellows, player.clubMatchesPlayed);
 if (!label && !yellows) return null;

 return <span className="player-flags">
  {label && <span className={`availability ${player.status === "i" || player.status === "s" ? "availability-out" : ""}`}
   title={player.news || undefined}>
   {label}{player.chanceNext != null ? ` · ${player.chanceNext}% next GW` : ""}
  </span>}
  {!!yellows && <span className={atRisk ? "booking-risk" : "booking-count"}>
   {yellows} {yellows === 1 ? "yellow" : "yellows"}{atRisk && " · 1 from ban"}
  </span>}
 </span>;
}

export function fixtureLabel(fixtures: Fixture[], team: string, gw: number) {
 const round = fixtures.filter(fixture => fixture.gw === gw);
 if (!round.length) return "—";
 const opponents = round.flatMap(({ home, away }) => home === team ? [`${away} (H)`] : away === team ? [`${home} (A)`] : []);
 return opponents.length ? opponents.join(" · ") : "Blank";
}
