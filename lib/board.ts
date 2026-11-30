// Board assembly. The value model and the farm plans live in dashboard/model.js and dashboard/farm.js, the
// same files the page runs, so board.json and every screen are computed by one piece of code. This module
// loads them, writes the gate's rows, and refuses a board the scorer would refuse.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInThisContext } from 'node:vm';

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  launch_value_usd: number;
  token_odds: number;
  verdict: string;
  net_usd: number;
  category: string | null;
  tvl_usd: number;
  change_7d: number | null;
  days_without_token: number | null;
  watchlist: boolean;
  farm_steps: string[];
}

/** Runs the dashboard's shared model and farm scripts in this process and returns their Radar namespace. */
export function loadRadar(dashboardDir: string): any {
  for (const file of ['model.js', 'farm.js']) runInThisContext(readFileSync(join(dashboardDir, file), 'utf8'), { filename: file });
  return (globalThis as any).Radar;
}

export function parseSnapshot(text: string): Snapshot {
  const doc = JSON.parse(text) as Partial<Snapshot>;
  if (typeof doc.as_of !== 'string' || !Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) throw new Error('snapshot lacks as_of, protocols or watchlist');
  for (const p of doc.protocols) {
    if (typeof p.slug !== 'string' || typeof p.tvl_usd !== 'number' || !Array.isArray(p.chains)) throw new Error(`malformed protocol ${JSON.stringify(p).slice(0, 80)}`);
  }
  return doc as Snapshot;
}

export function buildBoard(Radar: any, snapshot: Snapshot): { board: BoardRow[]; check: unknown } {
  const { rows } = Radar.valueBoard(snapshot);
  const board = rows.map((v: any) => {
    const plan = Radar.planFor(v, Radar.MODEL.share, undefined, undefined, snapshot.as_of);
    return {
      slug: v.p.slug,
      name: v.p.name,
      rank: v.rank,
      implied_value_usd: v.implied,
      implied_low_usd: v.low,
      implied_high_usd: v.high,
      launch_value_usd: Math.round(v.launch),
      token_odds: Math.round(v.odds * 1e4) / 1e4,
      verdict: plan.verdict,
      net_usd: Math.round(plan.net),
      category: v.p.category,
      tvl_usd: v.p.tvl_usd,
      change_7d: v.p.change_7d,
      days_without_token: v.days,
      watchlist: v.watch,
      farm_steps: plan.steps.map(Radar.stepText),
    };
  });
  return { board, check: Radar.digest(rows) };
}

/** The gate's checks, run before anything is written. Null when the board passes. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows, needs 100..4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const [i, r] of board.entries()) {
    if (!known.has(r.slug)) return `unknown slug ${r.slug}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (r.rank !== i + 1) return `rank ${r.rank} at position ${i + 1}`;
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 1e14) return `bad implied value on ${r.slug}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `implied value rises at rank ${r.rank}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} chars`;
  }
  if (new Set(board.map((r) => r.implied_value_usd)).size < 2) return 'all implied values equal';
  for (const w of snapshot.watchlist) if (!seen.has(w)) return `watchlist slug ${w} missing`;
  return null;
}

/** The page's data: the snapshot, which the page values with the same model.js, and the digest of the board
 * main.ts wrote, which the page recomputes and compares on screen. */
export function dataScript(snapshot: Snapshot, check: unknown): string {
  const { as_of, source, floor_usd, watchlist, protocols } = snapshot;
  return `window.SNAPSHOT=${JSON.stringify({ as_of, source, floor_usd, watchlist, protocols })};\nwindow.BOARD_CHECK=${JSON.stringify(check)};\n`;
}
