import { market10, parseMoney10, validateTeam, type TeamData, type TeamPlayer } from "./team";
import type { TeamRow } from "./local-store";

export type TeamDraft = {
  ids: number[];
  bank: string;
  ft: string;
  sales: Record<number, string>;
  financeGW: number | null;
  financeAt: number | null;
  expectedRevision: number | null;
};

const moneyText = (value: number | null | undefined) => value == null ? "" : (value / 10).toFixed(1);
export function openDraft(row: TeamRow | null): TeamDraft {
  return {
    ids: [...(row?.ids ?? [])],
    bank: moneyText(row?.bank10),
    ft: row?.ft == null ? "" : String(row.ft),
    sales: Object.fromEntries(Object.entries(row?.sell10 ?? {}).map(([id, value]) => [id, moneyText(value)])),
    financeGW: row?.financeGW ?? null,
    financeAt: row?.financeAt ?? null,
    expectedRevision: row?.revision ?? null,
  };
}

export function revokeFinance(draft: TeamDraft): TeamDraft {
  return { ...draft, financeGW: null, financeAt: null };
}

export function changeRoster(draft: TeamDraft, ids: number[], imported = false): TeamDraft {
  return revokeFinance({
    ...draft, ids: [...ids], bank: imported ? "" : draft.bank, ft: imported ? "" : draft.ft,
    sales: imported ? {} : Object.fromEntries(ids.filter(id => Object.hasOwn(draft.sales, id)).map(id => [id, draft.sales[id]])),
  });
}

export function inspectDraft(draft: TeamDraft, players: readonly TeamPlayer[]) {
  const fields: Record<string, string> = {};
  const money = (value: string, field: string) => {
    try { return parseMoney10(value); }
    catch { fields[field] = "Use a number with at most one decimal place (0 to 999.9)."; return null; }
  };
  const byId = new Map(players.map(player => [player.id, player]));
  const sell10: TeamData["sell10"] = {};
  for (const id of draft.ids) {
    const input = draft.sales[id] ?? "";
    if (!input.trim()) continue;
    const value = money(input, String(id));
    const market = market10(byId.get(id));
    if (value !== null && (value <= 0 || market === null || !Number.isSafeInteger(market) || value > market)) {
      fields[id] = "Enter a positive actual sale price no higher than the current market price, or leave blank.";
    } else if (value !== null) sell10[id] = value;
  }
  const ft = draft.ft.trim();
  if (ft && !/^[0-5]$/.test(ft)) fields.ft = "Enter a whole number from 0 to 5.";
  const value: TeamData = {
    ids: [...draft.ids], sell10, bank10: money(draft.bank, "bank"),
    ft: ft && !fields.ft ? Number(ft) : null,
    financeGW: draft.financeGW, financeAt: draft.financeAt,
  };
  const errors = validateTeam(value, players);
  const complete = value.bank10 !== null && value.ft !== null && value.ids.every(id => value.sell10[id] != null);
  return { value, errors, fields, complete, valid: errors.length === 0 && Object.keys(fields).length === 0 };
}
