const PRIOR_MATCHES = 4;
const MIN_VENUE_MATCHES = 3;
const blankRecord = () => ({ played: 0, for: 0, against: 0 });

export function estimateTeamChances(history, fixtures) {
 const homeRecords = new Map();
 const awayRecords = new Map();
 let homeTotal = 0, awayTotal = 0, count = 0;

 function record(records, team, xgFor, xgAgainst) {
  const entry = records.get(team) ?? blankRecord();
  entry.played++;
  entry.for += xgFor;
  entry.against += xgAgainst;
  records.set(team, entry);
 }

 for (const { home, away, homeXg, awayXg } of history) {
  if (!Number.isFinite(homeXg) || homeXg < 0 || !Number.isFinite(awayXg) || awayXg < 0) continue;
  record(homeRecords, home, homeXg, awayXg);
  record(awayRecords, away, awayXg, homeXg);
  homeTotal += homeXg;
  awayTotal += awayXg;
  count++;
 }
 if (count === 0 || homeTotal <= 0 || awayTotal <= 0) return [];

 const leagueHome = homeTotal / count;
 const leagueAway = awayTotal / count;
 // Shrink each venue-specific rate towards its league average before combining
 // attack and opposition defence. Poisson P(0) is exp(-expected goals).
 const relativeRate = (entry, field, average) =>
  (entry[field] + PRIOR_MATCHES * average) / ((entry.played + PRIOR_MATCHES) * average);

 return fixtures.flatMap(({ gw, home, away, matchId }) => {
  const atHome = homeRecords.get(home);
  const awayFromHome = awayRecords.get(away);
  if (!atHome || !awayFromHome || atHome.played < MIN_VENUE_MATCHES || awayFromHome.played < MIN_VENUE_MATCHES) return [];
  const homeGoals = leagueHome * relativeRate(atHome, "for", leagueHome) * relativeRate(awayFromHome, "against", leagueHome);
  const awayGoals = leagueAway * relativeRate(awayFromHome, "for", leagueAway) * relativeRate(atHome, "against", leagueAway);
  const homeZero = Math.exp(-homeGoals);
  const awayZero = Math.exp(-awayGoals);

  return [
   { gw, ...(matchId ? {matchId} : {}), team: home, opponent: away, atHome: true, cleanSheet: awayZero, toScore: 1 - homeZero },
   { gw, ...(matchId ? {matchId} : {}), team: away, opponent: home, atHome: false, cleanSheet: homeZero, toScore: 1 - awayZero },
  ];
 });
}
