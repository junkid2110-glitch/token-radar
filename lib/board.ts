// Board assembly: ranked rows for the gate, the dashboard's data payload, and a self-check that refuses a
// board the scorer would refuse.

import { buildPlan, stepText, type Plan } from './farm.ts';
import { MODEL, MODEL_VERSION, SnapshotError, isPreToken, valueAll, type CategoryComps, type Snapshot, type Valued } from './model.ts';

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  category: string | null;
  tvl_usd: number;
  change_7d: number | null;
  days_without_token: number | null;
  watchlist: boolean;
  token_status: 'pre-token' | 'brand-trades';
  farm_steps: string[];
}

export function parseSnapshot(text: string): Snapshot {
  const doc = JSON.parse(text) as Partial<Snapshot>;
  if (typeof doc.as_of !== 'string' || !Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) {
    throw new SnapshotError('snapshot lacks as_of, protocols or watchlist');
  }
  for (const p of doc.protocols) {
    if (typeof p.slug !== 'string' || typeof p.tvl_usd !== 'number' || !Array.isArray(p.chains)) throw new SnapshotError(`malformed protocol ${JSON.stringify(p).slice(0, 80)}`);
  }
  return doc as Snapshot;
}

/** Compact comp for the page: [name, symbol, mcap, tvl]. */
const compRow = (c: CategoryComps['peers'][number]) => [c.name, c.symbol, c.mcap, c.tvl];

export function buildRadar(snapshot: Snapshot) {
  const { rows, byCategory, global, medianAge, setAside } = valueAll(snapshot);
  const plans: Plan[] = rows.map(buildPlan);
  const board: BoardRow[] = rows.map((v: Valued, i) => ({
    slug: v.p.slug,
    name: v.p.name,
    rank: i + 1,
    implied_value_usd: v.implied,
    implied_low_usd: v.low,
    implied_high_usd: v.high,
    category: v.p.category,
    tvl_usd: v.p.tvl_usd,
    change_7d: v.p.change_7d,
    days_without_token: v.age,
    watchlist: v.watch,
    token_status: v.linked ? 'brand-trades' : 'pre-token',
    farm_steps: plans[i]!.steps.map(stepText),
  }));

  const r4 = (x: number) => Math.round(x * 10_000) / 10_000;
  const live = snapshot.protocols.filter((p) => !isPreToken(p));
  const categories = [...byCategory.values()]
    .sort((a, b) => b.n - a.n || (a.category < b.category ? -1 : 1))
    .map((c) => ({ c: c.category, n: c.n, med: c.raw_median === null ? null : r4(c.raw_median), m: r4(c.multiple), lo: r4(c.low), hi: r4(c.high), peers: c.peers.slice(0, 6).map(compRow) }));

  const data = {
    meta: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor: snapshot.floor_usd,
      model: MODEL_VERSION,
      constants: MODEL,
      universe: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      live: live.length,
      live_with_mcap: global.n,
      pre_token: snapshot.protocols.filter(isPreToken).length,
      set_aside: setAside,
      median_age: medianAge,
      global: { m: r4(global.multiple), lo: r4(global.low), hi: r4(global.high) },
    },
    categories,
    live: global.peers.slice(0, 14).map(compRow),
    // The comps nearest the global median multiple, largest first: the fallback set a thin category borrows.
    mid: [...global.peers].sort((a, b) => Math.abs(Math.log(a.ratio / global.multiple)) - Math.abs(Math.log(b.ratio / global.multiple))).slice(0, 5).sort((a, b) => b.mcap - a.mcap).map(compRow),
    rows: rows.map((v, i) => {
      const plan = plans[i]!;
      return {
        s: v.p.slug,
        n: v.p.name,
        r: i + 1,
        c: v.p.category,
        ch: v.p.chains,
        tvl: v.p.tvl_usd,
        d7: v.p.change_7d,
        age: v.age,
        lst: v.p.listed_at,
        w: v.watch ? 1 : 0,
        lk: v.linked ? [v.linked.name, v.linked.symbol] : null,
        iv: v.implied,
        lo: v.low,
        hi: v.high,
        f: [r4(v.f.multiple), r4(v.f.growth), r4(v.f.maturity), r4(v.f.reach), r4(v.f.linkage)],
        pl: {
          pb: plan.playbook,
          rt: plan.route,
          gas: plan.gas,
          sz: plan.size,
          hz: plan.horizon,
          su: plan.setup_usd,
          sm: plan.setup_min,
          k: plan.drop_per_1k,
          ds: plan.drop_on_size,
          st: plan.steps.map((s) => [s.kind, s.text, s.cost, s.time]),
        },
      };
    }),
  };
  return { board, data };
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

export function dataScript(data: unknown): string {
  return `window.RADAR=${JSON.stringify(data)};\n`;
}
