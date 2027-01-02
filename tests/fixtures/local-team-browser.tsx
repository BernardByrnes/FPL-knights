/** Controlled fixture for actual React components and real browser IndexedDB; not a product route. */
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { type DatasetView, type Player, type ProjectionView } from "../../lib/types";
import { openLocalStore, watchBaseline, type LocalStore, type TeamRow, type WatchRow } from "../../lib/local-store";
import MyTeamEditor from "../../components/my-team-editor";
import Watchlist from "../../components/watchlist";
import WatchButton from "../../components/watch-button";
import "../../app/globals.css";

const season = "2026-2027";
const fixturePlayers: Player[] = Array.from({ length: 18 }, (_, i) => {
  const id = i + 1, name = id <= 2 ? "Álex Guard" : "Player " + id;
  const teamCode = id >= 17 ? 4 : i % 5;
  return {
    id, name, fullName: name, team: "C" + teamCode, teamCode,
    position: i < 2 ? "Goalkeeper" : i < 7 || id === 18 ? "Defender" : i < 12 ? "Midfielder" : "Forward",
    price: 5, ownership: 8, status: "a", news: "", points: null, minutes: null, starts: null, goals: null,
    assists: null, xg: null, xa: null, xgi: null, cleanSheets: null, defensive: null, form: null, ppg: null, weeks: [],
  };
});
function Fixture() {
  const [target, setTarget] = useState(20), [updates, update] = useState(0), [tab, select] = useState("team");
  const [store, setStore] = useState<LocalStore | null>(null), [rows, setRows] = useState<WatchRow[]>([]);
  const [team, setTeam] = useState<TeamRow | null>(null);
  const [lineupPreview, setLineupPreview] = useState<number[]>([]);
  useEffect(() => {
    let stale = false, close: (() => void) | undefined;
    void openLocalStore(season).then(async current => {
      if (stale) { current.close(); return; }
      const read = async () => {
        const [watch, row] = await Promise.all([current.readWatch(), current.readTeam()]);
        if (!stale) { setRows(watch); setTeam(row); }
      };
      const unsubscribe = current.subscribe(() => void read());
      close = () => { unsubscribe(); current.close(); };
      await read();
      if (!stale) setStore(current);
    }).catch(() => {});
    return () => { stale = true; close?.(); };
  }, []);
  const players = fixturePlayers.map(item => updates && item.id <= 2 ? {
    ...item, price: 5.2, ownership: 9.5, ...(item.id === 1 ? { status: "i", news: "Injury", chanceNext: 0 } : {}),
  } : item);
  const updatedAt = new Date(Date.UTC(2027, 0, 11 + updates)).toISOString();
  const data: DatasetView = { season, snapshotGameweek: 19, nextGameweek: target, completedGameweeks: [16, 17, 18], deadline: null, players, updatedAt };
  const projection: ProjectionView = {
    updatedAt, gameweeks: [target, target + 1],
    rows: players.map(p => ({ id: p.id, weeks: { [target]: { points: 4, minutes: 70 }, [target + 1]: { points: 4, minutes: 80 } } })),
  };
  const readWatch = async () => { if (store) setRows(await store.readWatch()); };
  const toggle = async (p: Player) => {
    if (!store) throw new Error("Saving unavailable.");
    if (rows.some(row => row.playerId === p.id)) await store.removeWatch(p.id);
    else await store.addWatch(p.id, watchBaseline(p, data, projection));
    await readWatch();
  };
  return <main className="content">
    <nav aria-label="Fixture controls">
      <button type="button" onClick={() => select("team")}>My Team</button>{" "}
      <button type="button" onClick={() => select("watch")}>Watchlist tab</button>{" "}
      <button type="button" onClick={() => update(n => n + 1)}>Refresh feed</button>{" "}
      <button type="button" onClick={() => setTarget(g => g + 1)}>Advance GW</button>
    </nav>
    <p data-qa-ready={store ? "yes" : "no"}>Fixture target GW{target}</p>
    <output aria-label="Fixture lineup preview">{lineupPreview.join(",")}</output>
    <MyTeamEditor active={tab === "team"} data={data} store={store} saved={team} onSaved={setTeam} onPreviewLineup={setLineupPreview}/>
    {tab === "watch" && <>
      <div role="group" aria-label="Fixture watch actions">{players.slice(0,2).map(p =>
        <WatchButton key={p.id} player={p} watched={rows.some(row => row.playerId === p.id)} disabled={!store} onToggle={toggle}/>)}</div>
      <Watchlist data={data} projection={projection} rows={rows} store={store} onPlayer={() => {}} onExplore={() => select("team")}
        onToggle={toggle} onChange={readWatch}/>
    </>}
  </main>;
}

createRoot(document.getElementById("fixture")!).render(<Fixture/>);
