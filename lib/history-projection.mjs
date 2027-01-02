import { parseProjections } from "./projections.ts";

// One source, one immutable revision for metadata and content. Shared with the Next cache wrapper.
export async function fetchPinnedProjection(start) {
  if (!Number.isInteger(start) || start < 1 || start > 38) throw Error("Invalid projection gameweek");
  const path = `src/static/projection/2026-27/gw${start}.csv`;
  const metadata = await fetch(`https://api.github.com/repos/sertalpbilal/fpl_optimized/commits?sha=engine&path=${encodeURIComponent(path)}&per_page=1`, {cache:"no-store", signal:AbortSignal.timeout(10000)});
  if (!metadata.ok) throw Error("Projection metadata unavailable");
  const commit = (await metadata.json())?.[0];
  if (!/^[a-f0-9]{40}$/.test(commit?.sha) || !Number.isFinite(Date.parse(commit?.commit?.committer?.date))) throw Error("Invalid projection provenance");
  const res = await fetch(`https://raw.githubusercontent.com/sertalpbilal/fpl_optimized/${commit.sha}/${path}`, {cache:"no-store", signal:AbortSignal.timeout(15000)});
  if (!res.ok) throw Error("Projection source unavailable");
  const normalized = parseProjections(await res.text(), start);
  if (normalized.rows.length < 100) throw Error("Incomplete projection source");
  return {...normalized, sourceCommit:commit.sha, sourceUpdatedAt:commit.commit.committer.date, sourceUrl:`https://github.com/sertalpbilal/fpl_optimized/blob/${commit.sha}/${path}`};
}
