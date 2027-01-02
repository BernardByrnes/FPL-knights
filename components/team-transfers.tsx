"use client";

import { useMemo, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { money, number } from "../lib/metrics";
import { legalRoster, lineupIssue, validateTransfer, type PlanInput, type TransferChoice, type TransferResult, type WeekLineup } from "../lib/planning";
import { estimatedSales, namedLineupIssue, parseBank10, restrictWindow, salesConfirmed, transferFundsConfirmed, type PlannerData } from "../lib/planning-view";
import { fixturesFor, Risk } from "./planner-lineup";
import PlannerLineup from "./planner-lineup";
import type { PlannerStudioProps } from "./planner-studio";
import styles from "./planner-studio.module.css";
import { usePlannerJob } from "./use-planner-job";

const signed = (value: number) => (value > 0 ? "+" : "") + number(value, 2);
const retainedChoice = (result: Exclude<TransferResult, {kind:"unavailable"}>, i: number) =>
  i === 0 ? result : result.alternatives[i - 1];
function estimatePossible(view: PlannerData) {
  return legalRoster(view.roster) && view.roster.every(p => p.price10 !== null);
}
type Props = PlannerStudioProps & { view: PlannerData; panelActive: boolean };

export default function TeamTransfers({ view, team, data, panelActive, adviceReady, current, onEdit, onFinder, onProfile, onCompare, onTrack }: Props) {
  const [horizon, setHorizon] = useState(5);
  const [maxMoves, setMaxMoves] = useState(2);
  const [estimate, setEstimate] = useState(false);
  const [hypotheticalBank, setHypotheticalBank] = useState("");
  const [hypotheticalFT, setHypotheticalFT] = useState("");
  const [checkedRevision, setCheckedRevision] = useState(view.revision);
  if (checkedRevision !== view.revision) {
    setCheckedRevision(view.revision);
    setHorizon(5);
    setEstimate(false);
    setHypotheticalBank(""); setHypotheticalFT("");
  }
  const estimated = estimate && estimatePossible(view);
  const input = useMemo((): PlanInput => {
    const cropped = restrictWindow(view.input, horizon);
    return estimated ? { ...estimatedSales(cropped), maxMoves, financeGW: cropped.gw[0],
      bank10: parseBank10(hypotheticalBank), ft: /^[0-5]$/.test(hypotheticalFT) ? Number(hypotheticalFT) : NaN }
      : { ...cropped, maxMoves };
  }, [view, horizon, maxMoves, estimated, hypotheticalBank, hypotheticalFT]);
  const key = JSON.stringify([view.revision, adviceReady, horizon, maxMoves, estimated, hypotheticalBank, hypotheticalFT]);
  const [answer, setAnswer] = useState<{ key: string; result: TransferResult } | null>(null);
  const [preview, setPreview] = useState<{ key: string; choice: number; gw: number } | null>(null);
  const [tracking, setTracking] = useState<{ key: string; busy: boolean; message: string } | null>(null);
  if (answer && answer.key !== key) setAnswer(null);
  if (preview && preview.key !== key) setPreview(null);
  if (tracking && tracking.key !== key) setTracking(null);
  const job = usePlannerJob(key, panelActive && adviceReady, current);
  const byId = useMemo(() => new Map(input.players.map(p => [p.id, p])), [input]);
  const issue = !team ? "Save or preview a legal 15-player squad first."
    : !adviceReady || !input.gw.length ? "A current forecast is unavailable. No advice has been calculated."
    : !legalRoster(view.roster) ? namedLineupIssue(view, 0)
    : estimated && !transferFundsConfirmed(input) ? "Enter a hypothetical bank (£0.0m–£999.9m) and 0–5 free transfers."
    : !estimated && (!salesConfirmed(view) || !transferFundsConfirmed(view.input))
      ? "Confirm bank, remaining free transfers and each player's sale value for the target gameweek."
      : input.gw.map((gw, i) => lineupIssue(view.roster, i) ? "GW" + gw + ": " + namedLineupIssue(view, i) : "").find(Boolean) ?? "";
  const raw = !issue && answer?.key === key ? answer.result : null;
  const result = raw?.kind === "unavailable" ? null : raw;
  const selected = result && preview?.key === key ? retainedChoice(result, preview.choice) : null;
  const selectedWeek = selected?.weeks.find(w => w.gw === preview?.gw);
  function reset() {
    job.cancel("");
    setAnswer(null); setPreview(null); setTracking(null);
  }
  function calculate() {
    if (issue || job.busy) return;
    setAnswer(null); setPreview(null); setTracking(null);
    job.run((jobs, fresh) => jobs.submit({ kind: "transfer", input, revision: key }, fresh).result,
      value => setAnswer({ key, result: value }));
  }
  async function track(choice: TransferChoice) {
    if (!onTrack || !result || estimated || team?.preview || !current() || !validateTransfer(input, result) || tracking?.busy) return;
    setTracking({ key, busy: true, message: "Saving this idea on this device…" });
    try {
      await onTrack({ input, choice, baseline: result.baseline, forecastRevision: view.forecastRevision });
      setTracking(last => last?.key === key ? { key, busy: false, message: "Decision tracked on this device. No transfer was executed." } : last);
    } catch {
      setTracking(last => last?.key === key ? { key, busy: false, message: "Could not save this idea. Nothing changed; verify the deadline or retry." } : last);
    }
  }
  function scoreSummary(choice: TransferChoice) {
    return <dl className={styles.metrics}>
      <div><dt>Hold total</dt><dd>{number(choice.hold, 2)}</dd></div>
      <div><dt>Proposed total</dt><dd>{number(choice.hold + choice.gross, 2)}</dd></div>
      <div><dt>Gross gain</dt><dd>{signed(choice.gross)}</dd></div>
      <div><dt>Transfer hit</dt><dd>{number(choice.hit, 0)}</dd></div>
      <div><dt>Net vs hold</dt><dd className={choice.net > 0 ? styles.good : choice.net < 0 ? styles.caution : ""}>{signed(choice.net)}</dd></div>
      <div><dt>Budget left</dt><dd>{money(choice.remaining10 / 10)}</dd></div>
    </dl>;
  }
  function pair(choice: TransferChoice, outId: number, i: number) {
    const inId = choice.in[i], out = view.players.get(outId), incoming = view.players.get(inId);
    if (!out || !incoming) return null;
    const normal = byId.get(inId)!;
    return <li key={outId} className={styles.pair} data-out={outId} data-in={inId}>
      <p><strong>{out.name}</strong> ({out.team}, {money((byId.get(outId)?.sell10 ?? 0) / 10)} sale)
        {" → "}<strong>{incoming.name}</strong> ({incoming.team}, {money(normal.price10 === null ? null : normal.price10 / 10)} buy)</p>
      <p className={styles.muted}>{input.gw.map(g => "GW" + g + ": " + fixturesFor(data, incoming.team, g)).join(" · ")}</p>
      <Risk normal={normal} player={incoming} ix={0}/>
      <button onClick={() => onCompare(outId, inId)} aria-label={"Compare " + out.name + " and " + incoming.name}><ArrowLeftRight size={14} aria-hidden/> Compare pair</button>
    </li>;
  }
  function displayChoice(choice: TransferChoice, i: number) {
    const title = i === 0 ? "Top recommendation" : "Alternative " + i;
    return <article className={styles.brief} key={i} aria-label={title}>
      <h3>{title} · {choice.kind === "hold" ? "Hold" : choice.out.length + (choice.out.length > 1 ? " moves" : " move")}</h3>
      {choice.kind === "move" ? <ul className={styles.pairs}>{choice.out.map((id, j) => pair(choice, id, j))}</ul>
        : <p className={styles.muted}>No transfer. The baseline keeps all 15 players.</p>}
      {scoreSummary(choice)}
      <ul className={styles.weekScores} aria-label="Projected totals by gameweek">{choice.weeks.map((w: WeekLineup, wi) =>
        <li key={w.gw}>GW{w.gw}: <b>{number(w.score, 2)}</b> vs {number(result?.baseline[wi].score, 2)} hold</li>)}</ul>
      <div className={styles.actions}>
        <button onClick={() => setPreview({ key, choice: i, gw: choice.weeks[0].gw })}>Preview lineup</button>
        {onTrack && !estimated && !team?.preview && i === 0 &&
          <button disabled={tracking?.busy} onClick={() => { void track(choice); }}>Track this decision</button>}
      </div>
    </article>;
  }
  return <section className={"panel " + styles.section} aria-label="Personalised transfers">
    <h2>Personalised transfers</h2>
    <p className={styles.muted}>Compare one decision now with holding the whole squad. Each week gets a new XI and captain. No chip, price forecast or transfer is executed.</p>
    {team?.preview && <p className={styles.notice}>Unsaved squad preview. No saved team will be changed.</p>}
    <div className={styles.controls}>
      <label>Forecast horizon
        <select aria-label="Forecast horizon" value={horizon} onChange={e => { reset(); setHorizon(Number(e.target.value)); }}>
          <option value={1}>1 GW</option><option value={3}>3 GWs</option><option value={5}>5 GWs</option>
        </select>
      </label>
      <label>Maximum transfers
        <select aria-label="Maximum transfers" value={maxMoves} onChange={e => { reset(); setMaxMoves(Number(e.target.value)); }}>
          <option value={0}>0 · Hold only</option><option value={1}>1 move</option><option value={2}>2 simultaneous moves</option>
        </select>
      </label>
      <button onClick={onEdit}>Edit team</button>
    </div>
    <p className={styles.muted}>{input.gw.length ? "Using " + input.gw.map(g => "GW" + g).join(", ") + ". " : ""}
      All eligible singles; pairs use a shortlist of up to 12 incoming players per position.</p>
    {estimatePossible(view) && !estimated && (!salesConfirmed(view) || !transferFundsConfirmed(view.input)) &&
      <div><button onClick={() => { reset(); setEstimate(true); }}>Use current prices as estimates</button></div>}
    {estimated && <div className={styles.notice}>
      <p className={styles.caution}>Hypothetical preview: buy prices are used as estimated receipts, not your confirmed budget. This cannot be tracked or saved as a transfer decision.</p>
      <div className={styles.controls}>
        <label>Hypothetical bank (£m)
          <input inputMode="decimal" value={hypotheticalBank} onChange={e => { reset(); setHypotheticalBank(e.target.value); }}/>
        </label>
        <label>Hypothetical free transfers
          <input inputMode="numeric" value={hypotheticalFT} onChange={e => { reset(); setHypotheticalFT(e.target.value); }}/>
        </label>
        <button onClick={() => { reset(); setEstimate(false); }}>Return to confirmed finances</button>
      </div>
    </div>}
    {issue && <div className={styles.notice} role="status"><p>{issue}</p>
      {onFinder && <button onClick={onFinder}>Open standalone Transfer Finder</button>}
    </div>}
    <div className={styles.actions}>
      <button className="primary" disabled={!!issue || job.busy} onClick={calculate}>Calculate transfers</button>
      {job.busy && <button onClick={() => job.cancel()}>Cancel calculation</button>}
    </div>
    <p className={styles.status + (job.error ? " " + styles.error : "")} role="status" aria-live="polite">{job.message}</p>
    {raw?.kind === "unavailable" && <p className={styles.notice} role="status">{raw.reason}</p>}
    {result && <>
      <p className={styles.notice}>{result.explanation} {result.coverage.considered} considered ({result.coverage.singles} singles, {result.coverage.pairs} pairs); {result.coverage.feasible} feasible.
        {" "}{result.coverage.incoming} eligible incoming, {result.coverage.pairPool} in the paired shortlist. Not a global optimum for pairs.</p>
      {displayChoice(result, 0)}
      {!!result.alternatives.length && <details className={styles.details}>
        <summary>Ranked alternatives ({result.alternatives.length})</summary>
        {result.alternatives.map((choice, idx) => displayChoice(choice, idx + 1))}
      </details>}
      <p className={styles.status} role="status" aria-live="polite">{tracking?.message ?? ""}</p>
    </>}
    {selected && selectedWeek && <section className={styles.brief} aria-label="Transfer lineup preview">
      <h3>Transfer lineup preview · unsaved</h3>
      <p className={styles.muted}>This comparison leaves the saved squad unchanged.</p>
      <div className={styles.controls}>
        <label>Preview gameweek
          <select aria-label="Preview gameweek" value={selectedWeek.gw} onChange={e => setPreview(p => p && { ...p, gw: Number(e.target.value) })}>
            {selected.weeks.map(w => <option key={w.gw} value={w.gw}>GW{w.gw}</option>)}
          </select>
        </label>
        <button onClick={() => setPreview(null)}>Cancel preview</button>
      </div>
      <PlannerLineup lineup={selectedWeek} data={data} byId={view.players} normalized={byId}
        index={input.gw.indexOf(selectedWeek.gw)} week={selectedWeek.gw} onProfile={onProfile}/>
    </section>}
  </section>;
}
