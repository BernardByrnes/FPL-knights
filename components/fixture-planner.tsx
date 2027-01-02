"use client";

import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import type { DatasetView } from "../lib/types";
import { windowGws } from "../lib/advice";
import { ease, fixtureWeek, grade, rankSwings, swing, weekEase } from "../lib/fixtures";
import type { ClubMatch, ClubWeek, FixtureMode } from "../lib/fixtures";
import s from "./fixture-planner.module.css";

const modes = ["overall", "attack", "defence", "swings"] as const;
type View = typeof modes[number];
const titles = { overall: "Overall", attack: "Attack", defence: "Defence", swings: "Swings" };
const hints = {
  overall: "Average of the chances to score and keep a clean sheet.",
  attack: "Chance of scoring at least once.",
  defence: "Chance of keeping a clean sheet.",
  swings: "Change in overall ease: the average for weeks 3 and 4 minus the average for weeks 1 and 2. Positive means easier later.",
};
const percent = (p: number | null) => p == null ? "Unknown" : (p * 100).toFixed(1) + "%";
const points = (p: number) => (p > 0 ? "+" : "") + (p * 100).toFixed(1) + " pp";
const venue = (m: ClubMatch) => m.atHome ? "H" : "A";

function Grade({ value }: { value: number | null }) {
  const result = grade(value);
  return <span className={s.grade} data-grade={result ?? "unknown"}>{result == null ? "No grade" : "Grade " + result}</span>;
}
function Round({ week, mode }: { week: ClubWeek; mode: FixtureMode }) {
  return <div className={s.round} aria-label={"GW" + week.gw}>
    <span className={s.week}>GW{week.gw}</span>
    {week.state === "scheduled" ? <>
      {week.matches.map((m, i) => <div key={m.matchId ?? m.opponent + "-" + i} className={s.leg}>
        <span>{m.opponent} ({venue(m)})</span>
        <Grade value={ease(m, mode)} />
        <span className="sr-only">Model chance to score: {percent(m.toScore)}; clean sheet: {percent(m.cleanSheet)}.</span>
      </div>)}
      {week.coverage !== "complete" && <small className={s.note}>Partial schedule</small>}
    </> : <span className={s.absent}>{week.state === "blank" ? "Blank" : "Unknown"}</span>}
  </div>;
}
function SwingReason({ weeks }: { weeks: ClubWeek[] }) {
  if (weeks.length < 4) return <span>Fewer than four upcoming weeks.</span>;
  const missing = weeks.slice(0, 4).find(w => weekEase(w) == null);
  if (!missing) return null;
  const why = missing.state === "blank" ? "confirmed blank" : missing.coverage !== "complete" ? "schedule not verified" : "model estimate missing";
  return <span>GW{missing.gw}: {why}.</span>;
}
function ClubDetails({ team, weeks, mode, id }: { team: string; weeks: ClubWeek[]; mode: FixtureMode; id: string }) {
  return <section id={id} className={s.detail} aria-label={team + " probability details"}>
    <h3>{team} · model probabilities</h3>
    {weeks.map(w => <div className={s.detailRound} key={w.gw}>
      <strong>GW{w.gw}</strong><div>
        {w.matches.map((m, i) => <div className={s.detailLeg} key={m.matchId ?? m.opponent + "-" + i}>
          <b>{m.opponent} ({venue(m)})</b><span>To score: {percent(m.toScore)}</span><span>Clean sheet: {percent(m.cleanSheet)}</span>
        </div>)}
        {w.state !== "scheduled" && <p>{w.state === "blank" ? "Blank · confirmed no fixture." : "Unknown · schedule not verified."}</p>}
        {w.state === "scheduled" && <>
          <p>{titles[mode]} week ease: {percent(weekEase(w, mode))}{w.matches.length > 1 ? " · mean across all fixtures" : ""}</p>
          {w.coverage !== "complete" && <p>Known fixture(s) only; the full round is not verified.</p>}
        </>}
      </div>
    </div>)}
  </section>;
}

export default function FixturePlanner({ data }: { data: DatasetView }) {
  const [view, setView] = useState<View>("overall");
  const [maxWeeks, setMaxWeeks] = useState(5);
  const [selected, setSelected] = useState<string | null>(null);
  const window = useMemo(() => windowGws(data.nextGameweek), [data.nextGameweek]);
  const rows = useMemo(() => {
    const teams = [...new Set([...data.players.map(p => p.team),
      ...(data.fixtures ?? []).flatMap(f => [f.home, f.away])])].filter(Boolean).sort();
    return teams.map(team => {
      const weeks = window.map(gw => fixtureWeek(data, team, gw));
      return { team, weeks, delta: swing(weeks.map(w => weekEase(w))) };
    });
  }, [data, window]);
  const count = Math.min(maxWeeks, window.length);
  const mode: FixtureMode = view === "swings" ? "overall" : view;
  const ranked = view === "swings" ? rankSwings(rows) : rows;
  return <section className={"panel " + s.planner} aria-labelledby="fixture-planner-title">
    <div className={s.intro}><div><h2 id="fixture-planner-title">Fixture planner</h2>
      <p>Compare upcoming opponents using xG model estimates. Select a club to see both probabilities.</p></div></div>
    {!window.length ? <p className={s.empty}>No upcoming gameweeks. There are no forward fixtures to grade.</p> : <>
      <div className={s.toolbar}>
        <div className={s.toggle} role="group" aria-label="Fixture view">{modes.map(m =>
          <button type="button" key={m} aria-pressed={view === m} onClick={() => setView(m)}>{titles[m]}</button>)}</div>
        {view !== "swings" && <label className={s.select}>Gameweeks to show
          <select value={count} onChange={e => setMaxWeeks(Number(e.target.value))}>
            {window.map((_, i) => <option value={i + 1} key={i}>{i + 1}</option>)}
          </select>
        </label>}
      </div>
      <p className={s.hint} aria-live="polite">{hints[view]}</p>
      <div className={s.legend} aria-label="Fixture grade legend">
        {(["≥80%", "≥60%", "≥40%", "≥20%", "<20%"] as const).map((min, i) =>
          <span className={s.grade} data-grade={i + 1} key={min}>{i + 1} · {min}</span>)}
        <span>1 easiest · 5 hardest. H = home, A = away. Grades use unrounded estimates.</span>
      </div>
      {ranked.length === 0 && <p className={s.empty}>No club or fixture data is available.</p>}
      <div className={s.clubs} aria-label={view === "swings" ? "Clubs ranked by fixture swing" : "Clubs in alphabetical order"}>
        {ranked.map(({ team, weeks, delta }) => {
          const shown = weeks.slice(0, view === "swings" ? 4 : count);
          const isOpen = selected === team;
          const detailId = "fixtures-detail-" + encodeURIComponent(team);
          return <article className={s.club} key={team} aria-label={team + " fixtures"}>
            <div className={s.row} style={{ "--fk-weeks": shown.length } as CSSProperties}>
              <button type="button" className={s.clubButton} aria-expanded={isOpen} aria-controls={isOpen ? detailId : undefined}
                onClick={() => setSelected(isOpen ? null : team)}>
                <strong>{team}</strong><span aria-hidden="true">{isOpen ? "−" : "+"}</span>
              </button>
              {view === "swings" && <div className={s.delta}>
                <strong>{delta == null ? "Swing unavailable" : points(delta)}</strong>
                {delta == null ? <SwingReason weeks={weeks} /> : <span>{delta > 0 ? "Easier later" : delta < 0 ? "Harder later" : "No change"}</span>}
              </div>}
              <div className={s.rounds}>{shown.map(week => <Round key={week.gw} week={week} mode={mode} />)}</div>
            </div>
            {isOpen && <ClubDetails id={detailId} team={team} mode={mode} weeks={shown} />}
          </article>;
        })}
      </div>
    </>}
  </section>;
}
