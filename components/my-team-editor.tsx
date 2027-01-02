"use client";

import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DatasetView, Player } from "../lib/types";
import { type LocalStore, type TeamRow } from "../lib/local-store";
import { confirmedFinance, LookupSession, quotas, rosterErrors, validateTeam, type LookupContext, type LookupPreview } from "../lib/team";
import { changeRoster, inspectDraft, openDraft, revokeFinance, type TeamDraft } from "../lib/team-editor-draft";
import { normalizeName, PlayerFlags } from "./player-context";
import s from "./my-team-editor.module.css";

type Props = {
  data: DatasetView;
  store: LocalStore | null;
  saved: TeamRow | null;
  onSaved: (row: TeamRow | null) => void;
  active: boolean;
  editRequest?: number;
  onPreviewLineup?: (ids: number[]) => void;
};
type LookupState =
  | { kind: "idle" | "pending" }
  | { kind: "error"; text: string }
  | { kind: "preview"; value: LookupPreview; basis: LookupSession["lastBasis"]; through: number | null };

const positions = Object.keys(quotas);
const playerLabel = (p: Player) => p.name + " (" + p.team + ")";
const money = (p: Player) => p.price == null ? "Price unavailable" : "£" + p.price.toFixed(1) + "m";
const conflictError = (e: unknown) => e instanceof Error && e.message.includes("saved team changed");
const marker = { kind: "idle" } as const;

export default function MyTeamEditor({ data, store, saved, onSaved, active, editRequest = 0, onPreviewLineup }: Props) {
  const target = data.nextGameweek;
  const [draft, setDraft] = useState<TeamDraft | null>(null);
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState("");
  const [swap, setSwap] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [clear, setClear] = useState<number | null>(null);
  const [entry, setEntry] = useState("");
  const [lookup, setLookup] = useState<LookupState>(marker);
  const [session] = useState(() => new LookupSession());
  const [previous, setPrevious] = useState({ season: data.season, target, active, editRequest });
  const operation = useRef(false);
  const generation = useRef(0);
  const bumpGeneration = useCallback(() => ++generation.current, []);
  const context = useRef<LookupContext>({ season: data.season, targetGW: target, draftRevision: 0 });
  const focusNext = useRef<"search" | "heading" | "clear" | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const clearButton = useRef<HTMLButtonElement>(null);
  const idPrefix = useId();
  const byId = useMemo(() => new Map(data.players.map(p => [p.id, p])), [data.players]);

  // Draft belongs to a single season, and a navigation or gameweek change ends any lookup.
  // Set derived UI state before paint; abort in the corresponding layout-effect cleanup.
  if (previous.season !== data.season || previous.target !== target || previous.active !== active || previous.editRequest !== editRequest) {
    setPrevious({ season: data.season, target, active, editRequest });
    if (previous.season !== data.season) {
      setDraft(null); setEntry(""); setQuery(""); setPosition(""); setSwap(null); setMessage(""); setClear(null);
    } else {
      if (previous.target !== target && draft) setDraft(revokeFinance(draft));
      if (!active) { setClear(null); setEntry(""); }
      if (active && previous.editRequest !== editRequest && !draft) setDraft(openDraft(saved));
    }
    if (previous.target !== target || previous.season !== data.season || previous.active !== active) setLookup(marker);
  }
  useLayoutEffect(() => {
    context.current = { season: data.season, targetGW: target, draftRevision: context.current.draftRevision };
    return () => { bumpGeneration(); session.invalidate(); };
  }, [data.season, target, active, session, bumpGeneration]);
  useLayoutEffect(() => {
    const pending = focusNext.current;
    if (!active || !pending) return;
    const element = pending === "search" ? search.current : pending === "clear" ? clearButton.current : title.current;
    if (element) { element.focus(); focusNext.current = null; }
  });

  function invalidate() {
    bumpGeneration();
    session.invalidate();
    setLookup(marker);
  }
  function restart(row: TeamRow | null, note = "") {
    invalidate(); setDraft(openDraft(row)); setQuery(""); setPosition(""); setSwap(null); setClear(null); setMessage(note);
    focusNext.current = "search";
  }
  function edit(next: TeamDraft) {
    ++context.current.draftRevision;
    invalidate(); setClear(null); setDraft(next); setMessage("");
  }
  function finish(note: string) {
    setDraft(null); setEntry(""); setQuery(""); setPosition(""); setSwap(null); setClear(null); setMessage(note);
    focusNext.current = "heading";
  }
  async function save() {
    if (!draft || !store || operation.current) return;
    invalidate(); setClear(null);
    const checked = inspectDraft(draft, data.players);
    if (!checked.valid) { setMessage("Team not saved. Correct the roster and highlighted fields, then retry Save team."); return; }
    const value = checked.value;
    // Finances can be saved incomplete, but only a current, explicit confirmation may drive real transfer advice.
    if (!target || !confirmedFinance(value, data.players, target)) { value.financeGW = null; value.financeAt = null; }
    operation.current = true; setBusy(true); setMessage("");
    let row: TeamRow;
    try {
      row = await store.saveTeam(value, draft.expectedRevision, data.players);
    } catch (error) {
      setMessage(conflictError(error)
        ? "The saved team changed. Your draft is still here. Reload saved team before trying to save again."
        : "Team not saved. Your previous team and this draft are unchanged. Retry Save team.");
      return;
    } finally { operation.current = false; setBusy(false); }
    finish("Team saved on this device.");
    onSaved(row);
  }
  async function confirmClear() {
    if (!store || clear === null || operation.current) return;
    invalidate(); operation.current = true; setBusy(true); setMessage("");
    try {
      await store.clearTeam(clear);
    } catch (error) {
      setMessage(conflictError(error)
        ? "The saved team changed and was not cleared. Reload saved team before trying again."
        : "Team not cleared. Your saved team and draft are unchanged. Retry Confirm clear team.");
      return;
    } finally { operation.current = false; setBusy(false); }
    finish("Team cleared. Your watchlist and tracked decisions were kept.");
    onSaved(null);
  }
  async function reloadSaved() {
    if (!store || operation.current) return;
    invalidate(); operation.current = true; setBusy(true);
    try {
      const row = await store.readTeam();
      onSaved(row); restart(row, "Saved squad reloaded. The previous open draft was discarded.");
    } catch { setMessage("Saved team could not be reloaded; your draft is unchanged. Retry Reload saved team."); }
    finally { operation.current = false; setBusy(false); }
  }
  async function requestLookup() {
    if (!draft || operation.current || !active) return;
    const tag = bumpGeneration();
    setLookup({ kind: "pending" });
    try {
      const result = await session.request(entry.trim(), { ...context.current }, () => context.current);
      if (result && tag === generation.current) setLookup({ kind: "preview", value: result, basis: session.lastBasis, through: session.lastThroughGW });
    } catch (error) {
      if (tag === generation.current) setLookup({ kind: "error", text: error instanceof Error ? error.message : "Lookup failed. Your draft is unchanged; retry or build manually." });
    }
  }
  function applyPreview(preview: LookupPreview) {
    if (!draft) return;
    if (preview.season !== data.season || rosterErrors(preview.ids, data.players).length) {
      invalidate(); setMessage("Published squad is no longer valid with the current player data. Your draft was kept; retry lookup or edit it."); return;
    }
    edit(changeRoster(draft, preview.ids, true)); setEntry(""); setSwap(null); setPosition(""); setQuery("");
    setMessage("Published squad copied to the draft. Financial inputs were cleared. Save team to keep this squad on this device.");
    focusNext.current = "search";
  }
  function previewLineup(picks: number[]) {
    if (!onPreviewLineup || rosterErrors(picks, data.players).length) return;
    invalidate();
    onPreviewLineup([...picks]);
  }
  function select(id: number) {
    if (!draft || draft.ids.includes(id) || (swap === null && draft.ids.length >= 15)) return;
    if (swap !== null && !draft.ids.includes(swap)) return;
    edit(changeRoster(draft, swap === null ? [...draft.ids, id] : draft.ids.map(existing => existing === swap ? id : existing)));
    setSwap(null); setQuery(""); focusNext.current = "search";
  }

  if (!active) return null;

  const ids = draft?.ids ?? saved?.ids ?? [];
  const selected = new Set(ids);
  const clubs = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const id of ids) {
    const player = byId.get(id);
    if (player) {
      clubs.set(player.team, (clubs.get(player.team) ?? 0) + 1);
      counts.set(player.position, (counts.get(player.position) ?? 0) + 1);
    }
  }
  const checked = draft && inspectDraft(draft, data.players);
  const confirmation = Boolean(target && (checked?.value ?? saved) && confirmedFinance((checked?.value ?? saved)!, data.players, target));
  const rosterIssues = checked?.errors ?? (saved ? validateTeam(saved, data.players) : []);
  const shown = normalizeName(query);
  const matches = draft && (shown || position)
    ? data.players.filter(p => !selected.has(p.id) && (!position || p.position === position)
      && (!shown || normalizeName(p.name + " " + p.fullName + " " + p.team).includes(shown))).slice(0, 10)
    : [];
  const conflicted = Boolean(draft && draft.expectedRevision !== (saved?.revision ?? null));
  const stalePreview = lookup.kind === "preview" && (lookup.value.gw < (lookup.through ?? lookup.value.gw)
    || (target !== null && lookup.value.gw < target));

  return <section aria-labelledby={idPrefix + "-title"} className={s.editor}>
    <header className={s.header}>
      <div><small>MY TEAM / ON THIS DEVICE</small><h2 tabIndex={-1} ref={title} id={idPrefix + "-title"}>Squad</h2>
      <p>Saved in this browser, visible on this device. Clearing site data deletes your saved squad.</p></div>
      {!draft && <button type="button" className={s.primary} disabled={busy} onClick={() => restart(saved)}>{saved ? "Edit team" : "Build squad"}</button>}
    </header>
    {!store && <p className={s.warning} role="status">Saving unavailable. You can edit a squad in this session; nothing will be written to this browser.</p>}
    <div className={s.counts} aria-label="Squad composition">
      <strong>{ids.length} / 15 players</strong>
      {positions.map(pos => <span key={pos} data-over={(counts.get(pos) ?? 0) > quotas[pos]}>{pos}: {counts.get(pos) ?? 0}/{quotas[pos]}</span>)}
    </div>
    {clubs.size > 0 && <p className={s.clubs}><b>Club limits (max 3):</b> {[...clubs].sort(([a],[b]) => a.localeCompare(b)).map(([club, count]) =>
      <span key={club} data-over={count > 3}>{club} {count}/3{count > 3 ? " · over limit" : ""}</span>)}</p>}
    {draft && <>
      <fieldset disabled={busy} className={s.panel}>
        <legend>{swap === null ? "Find squad players" : "Choose replacement"}</legend>
        {swap !== null && <div className={s.controls}><p>Swapping {byId.get(swap) ? playerLabel(byId.get(swap)!) : "unavailable player #" + swap}.</p><button type="button" onClick={() => { setSwap(null); setPosition(""); }}>Cancel swap</button></div>}
        <div className={s.controls}>
          <label>Search squad players<input ref={search} type="search" value={query} placeholder="Player name or club" onChange={e => setQuery(e.target.value)}/></label>
          <label>Position<select value={position} onChange={e => setPosition(e.target.value)}><option value="">Any position</option>
            {positions.map(pos => <option key={pos}>{pos}</option>)}</select></label>
        </div>
        {(shown || position) && (matches.length ? <ul aria-label="Matching players" className={s.results}>{matches.map(p =>
          <li key={p.id}><div><strong>{p.name}</strong><small>{p.team} · {p.position} · {money(p)}</small><PlayerFlags player={p}/></div>
            <button type="button" disabled={ids.length >= 15 && swap === null}
              aria-label={(swap === null ? "Add " : "Select ") + playerLabel(p)}
              onClick={() => select(p.id)}>{swap === null ? "Add" : "Select"}</button></li>
        )}</ul> : <p>No matching selectable players.</p>)}
        {ids.length >= 15 && swap === null && <p>Your 15 places are filled. Swap or remove a player to change your squad.</p>}
      </fieldset>
      <form className={s.panel} aria-label="Published squad lookup" onSubmit={e => { e.preventDefault(); void requestLookup(); }}>
        <h3>Team ID lookup</h3>
        <p>Only the ID is sent. Lookup can show published picks, not your current squad, transfers or sale prices.</p>
        <div className={s.controls}>
          <label>Team ID<input inputMode="numeric" autoComplete="off" maxLength={10} value={entry} disabled={busy}
            onChange={e => { invalidate(); setEntry(e.target.value); }}/></label>
          <button type="submit" disabled={busy || !entry.trim()}>Look up team</button>
          {lookup.kind === "pending" && <button type="button" onClick={invalidate}>Cancel lookup</button>}
        </div>
        {lookup.kind === "pending" && <p role="status">Looking up the latest published squad…</p>}
        {lookup.kind === "error" && <p role="status" className={s.warning}>{lookup.text}</p>}
        {lookup.kind === "preview" && <section aria-label="Published squad preview" className={s.preview}>
          <h4>Published squad preview · GW{lookup.value.gw}</h4>
          <p>Latest published picks returned: GW{lookup.value.gw}. {lookup.through !== null &&
            (lookup.basis === "latest-checked" ? "Lookup limited to latest checked GW" : "Published deadline verified through GW") + lookup.through + "."}</p>
          {stalePreview && <p className={s.warning}>Older snapshot. These picks may not reflect your current squad.</p>}
          <ul>{lookup.value.ids.map(id => <li key={id}>{byId.get(id) ? playerLabel(byId.get(id)!) : "Unavailable player #" + id}</li>)}</ul>
          <p>Using these picks replaces the open draft and clears its financial inputs. Your saved team stays unchanged until you choose Save team.</p>
          <div className={s.controls}><button type="button" disabled={busy} onClick={() => applyPreview(lookup.value)}>Use this squad</button>
            <button type="button" disabled={busy} onClick={invalidate}>Cancel preview</button>
            {onPreviewLineup && !rosterErrors(lookup.value.ids, data.players).length && <button type="button" disabled={busy} onClick={() => previewLineup(lookup.value.ids)}>Preview published lineup</button>}</div>
        </section>}
      </form>
    </>}
    {ids.length > 0 ? <ol className={s.roster} aria-label={draft ? "Draft squad" : "Saved squad"}>{ids.map(id => {
      const p = byId.get(id);
      return <li key={id} data-team-player={id}>
        <div><strong>{p?.name ?? "Unavailable player #" + id}</strong>
          <small>{p ? p.team + " · " + p.position + " · " + money(p) : "Not in this season’s current data. Swap or remove this player."}</small>
          {p && <PlayerFlags player={p}/>}
        </div>
        {draft && <div className={s.controls}>
          <button type="button" disabled={busy} aria-label={"Swap " + (p ? playerLabel(p) : "unavailable player " + id)} onClick={() => {
            setSwap(id); setPosition(p?.position ?? ""); setQuery(""); search.current?.focus();
          }}>Swap</button>
          <button type="button" disabled={busy} aria-label={"Remove " + (p ? playerLabel(p) : "unavailable player " + id)} onClick={() => {
            edit(changeRoster(draft, draft.ids.filter(playerId => playerId !== id))); if (swap === id) setSwap(null);
            focusNext.current = "search";
          }}>Remove</button>
        </div>}
      </li>;
    })}</ol> : <p className={s.empty}>{draft ? "No players selected. Search above to start your squad." : "No team saved. Build a squad manually or preview published picks by team ID."}</p>}
    {rosterIssues.length > 0 && ids.length > 0 && <ul aria-label="Roster issues" className={s.errors}>
      {rosterIssues.map((e, i) => <li key={i}>{e}</li>)}</ul>}
    <p className={s.financeStatus}>{confirmation ? "Financial inputs confirmed for GW" + target + (draft ? ". Save to apply them." : ".")
      : target ? "Financial inputs not confirmed for GW" + target + ". You can still plan a lineup with a valid team." : "No target gameweek. Finance confirmation is unavailable."}</p>
    {draft && checked && <>
      <details className={s.panel}>
        <summary>Financial inputs (optional)</summary>
        <p>Use your actual sale prices, not market estimates. Unentered values stay blank. Only confirmed inputs are used for real transfer budgets.</p>
        <fieldset disabled={busy} className={s.finance}>
          <div className={s.controls}>
            <label>Bank (£m)<input aria-label="Bank (£m)" inputMode="decimal" value={draft.bank} aria-invalid={Boolean(checked.fields.bank)}
              aria-describedby={checked.fields.bank ? idPrefix + "-bank-error" : undefined}
              onChange={e => edit(revokeFinance({ ...draft, bank: e.target.value }))}/>
              {checked.fields.bank && <small className={s.warning} id={idPrefix + "-bank-error"}>{checked.fields.bank}</small>}</label>
            <label>Free transfers<input aria-label="Free transfers" inputMode="numeric" value={draft.ft} aria-invalid={Boolean(checked.fields.ft)}
              aria-describedby={checked.fields.ft ? idPrefix + "-ft-error" : undefined}
              onChange={e => edit(revokeFinance({ ...draft, ft: e.target.value }))}/>
              {checked.fields.ft && <small className={s.warning} id={idPrefix + "-ft-error"}>{checked.fields.ft}</small>}</label>
          </div>
          <div className={s.sales}>
            {ids.map(id => <label key={id}>Actual sale price (£m) · {byId.get(id) ? playerLabel(byId.get(id)!) : "#" + id}
              <input aria-label={"Actual sale price (£m) · " + (byId.get(id) ? playerLabel(byId.get(id)!) : "#" + id)} inputMode="decimal" value={draft.sales[id] ?? ""} aria-invalid={Boolean(checked.fields[id])}
                aria-describedby={checked.fields[id] ? idPrefix + "-sale-" + id : undefined}
                onChange={e => edit(revokeFinance({ ...draft, sales: { ...draft.sales, [id]: e.target.value } }))}/>
              {checked.fields[id] && <small className={s.warning} id={idPrefix + "-sale-" + id}>{checked.fields[id]}</small>}
            </label>)}
          </div>
          <button type="button" disabled={!target || !checked.valid || !checked.complete || confirmation}
            onClick={() => { if (target) edit({ ...draft, financeGW: target, financeAt: Date.now() }); }}>
            {target ? "Confirm finances for GW" + target : "Confirm finances"}</button>
          {!checked.complete && <p>For transfer advice, enter bank, free transfers and an actual sale price for all 15 players.</p>}
        </fieldset>
      </details>
      {Object.keys(checked.fields).length > 0 && <p className={s.warning}>Correct invalid entries under Financial inputs before saving.</p>}
      {conflicted && <p className={s.warning}>Another tab changed the saved team. This draft is independent; reload the saved team before saving.</p>}
      <div className={s.controls}>
        <button type="button" className={s.primary} disabled={!store || busy} onClick={() => void save()}>Save team</button>
        <button type="button" disabled={busy} onClick={() => { invalidate(); finish("Draft canceled. Saved team unchanged."); }}>Cancel</button>
        {onPreviewLineup && checked.errors.length === 0 && <button type="button" disabled={busy} onClick={() => previewLineup(draft.ids)}>Preview draft lineup</button>}
        {(conflicted || message.includes("Reload saved team")) &&
          <button type="button" disabled={!store || busy} onClick={() => void reloadSaved()}>Reload saved team</button>}
      </div>
    </>}
    {saved && clear === null && <button type="button" className={s.danger} disabled={!store || busy}
      onClick={() => { invalidate(); setClear(saved.revision); focusNext.current = "clear"; }}>Clear team</button>}
    {clear !== null && <div className={s.panel} role="group" aria-label="Confirm clear saved team">
      <p>Delete the saved squad and discard this draft? The watchlist and tracked decisions won’t change.</p>
      <div className={s.controls}><button ref={clearButton} type="button" className={s.danger} disabled={!store || busy} onClick={() => void confirmClear()}>Confirm clear team</button>
        <button type="button" disabled={busy} onClick={() => { setClear(null); focusNext.current = "heading"; }}>Keep team</button>
        {!draft && message.includes("Reload saved team") && <button disabled={!store || busy} onClick={() => void reloadSaved()}>Reload saved team</button>}
      </div>
    </div>}
    <p role="status" className={s.feedback}>{message}</p>
  </section>;
}
