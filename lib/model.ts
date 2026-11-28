// Launch Radar value model.
//
// Every number here comes out of the sealed snapshot. There is no list of protocol names anywhere in the
// model: the same functions price every row.
//
//   comps      Tokened protocols that report a market cap are the comparables. For each category the model
//              takes the log of every comp's mcap/TVL, winsorises it to the global 10th..90th percentile and
//              shrinks the category mean toward the global median with SHRINK pseudo-observations. Thin
//              categories therefore lean on the whole market, deep ones speak for themselves.
//   growth     1 + 0.45 * tanh(change_7d / 20): +20% in a week is worth about +34%, -20% about -34%.
//   maturity   0.70 + 0.40 * min(age, 720) / 720: a protocol that has held TVL for two years with no token
//              has proven its deposits are sticky and has a larger unpaid points backlog.
//   reach      1 + 0.05 * min(chains - 1, 8): each extra chain widens the claimant base, capped at +40%.
//   linkage    0.35 when the protocol's brand already trades as a token elsewhere in the snapshot
//              (a product of a live token rarely gets a second, separate token).
//
//   implied    = TVL * multiple * growth * maturity * reach * linkage
//   low / high = the same chain with the category's shrunk 25th / 75th percentile multiple.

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

export const MODEL_VERSION = 'lr-2.1';

export const MODEL = {
  shrink: 4,
  growth_amp: 0.45,
  growth_scale: 20,
  maturity_floor: 0.7,
  maturity_span: 0.4,
  maturity_days: 720,
  reach_step: 0.05,
  reach_cap: 8,
  linked_discount: 0.35,
  multiple_floor: 0.03,
  multiple_cap: 3,
  community_share: 0.1,
};

const VERSION_TAIL = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const DERIVED_CATEGORY = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/**
 * Why a pre-token record is not a launch of its own, or null when it is. The watchlist's structural rule,
 * applied below the floor too: a bridge, a liquid-staking wrapper, an exchange's product or a versioned
 * deployment carries the token of something that already trades, so its "launch" would be someone else's.
 */
export function setAsideReason(p: SnapshotProtocol): string | null {
  if (DERIVED_CATEGORY.has(p.category ?? '')) return p.category === 'CEX' ? 'Exchange wallet' : 'Bridge or staking wrapper';
  if (EXCHANGE_PREFIX.test(p.name)) return 'Exchange product';
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'Bridge or staking wrapper';
  if (VERSION_TAIL.test(p.name)) return 'Versioned deployment';
  return null;
}

export interface Comp {
  slug: string;
  name: string;
  symbol: string;
  category: string;
  tvl: number;
  mcap: number;
  ratio: number;
}

export interface CategoryComps {
  category: string;
  n: number;
  raw_median: number | null;
  multiple: number;
  low: number;
  high: number;
  peers: Comp[];
}

export interface Factors {
  multiple: number;
  growth: number;
  maturity: number;
  reach: number;
  linkage: number;
}

export interface Valued {
  p: SnapshotProtocol;
  age: number | null;
  watch: boolean;
  linked: { name: string; symbol: string } | null;
  f: Factors;
  implied: number;
  low: number;
  high: number;
}

export class SnapshotError extends Error {}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const d = (Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${listedAt}T00:00:00Z`)) / 86_400_000;
  return Number.isFinite(d) ? Math.max(0, Math.round(d)) : null;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** The brand: the first word of a name with any version tail removed, lowercased, letters and digits only. */
function brand(name: string): string {
  const first = name.replace(VERSION_TAIL, '').toLowerCase().split(/\s+/)[0] ?? '';
  return first.replace(/[^a-z0-9]/g, '');
}

/** Comparable multiples per category, from the snapshot's tokened protocols. */
export function buildComps(snapshot: Snapshot): { byCategory: Map<string, CategoryComps>; global: CategoryComps } {
  const comps: Comp[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    comps.push({ slug: p.slug, name: p.name, symbol: p.symbol ?? p.gecko_id ?? '?', category: p.category ?? 'Uncategorised', tvl: p.tvl_usd, mcap: p.mcap_usd, ratio: p.mcap_usd / p.tvl_usd });
  }
  const logs = comps.map((c) => Math.log(c.ratio)).sort((a, b) => a - b);
  const wLo = quantile(logs, 0.1);
  const wHi = quantile(logs, 0.9);
  const gMed = quantile(logs, 0.5);
  const gQ1 = quantile(logs, 0.25);
  const gQ3 = quantile(logs, 0.75);
  const bound = (x: number) => clamp(Math.exp(x), MODEL.multiple_floor, MODEL.multiple_cap);
  const global: CategoryComps = {
    category: 'All tokened protocols',
    n: comps.length,
    raw_median: Math.exp(gMed),
    multiple: bound(gMed),
    low: bound(gQ1),
    high: bound(gQ3),
    peers: [...comps].sort((a, b) => b.mcap - a.mcap),
  };
  const groups = new Map<string, Comp[]>();
  for (const c of comps) {
    const list = groups.get(c.category) ?? [];
    list.push(c);
    groups.set(c.category, list);
  }
  const byCategory = new Map<string, CategoryComps>();
  for (const [category, peers] of groups) {
    const w = peers.map((c) => clamp(Math.log(c.ratio), wLo, wHi)).sort((a, b) => a - b);
    const n = w.length;
    const k = MODEL.shrink;
    const mean = w.reduce((s, x) => s + x, 0) / n;
    const mix = (own: number, glob: number) => (n * own + k * glob) / (n + k);
    byCategory.set(category, {
      category,
      n,
      raw_median: Math.exp(quantile(peers.map((c) => Math.log(c.ratio)).sort((a, b) => a - b), 0.5)),
      multiple: bound(mix(mean, gMed)),
      low: bound(mix(quantile(w, 0.25), gQ1)),
      high: bound(mix(quantile(w, 0.75), gQ3)),
      peers: [...peers].sort((a, b) => b.mcap - a.mcap),
    });
  }
  return { byCategory, global };
}

/** Brands that already trade as a token, with the token they trade under. */
function liveBrands(snapshot: Snapshot): Map<string, { name: string; symbol: string }> {
  const out = new Map<string, { name: string; symbol: string }>();
  for (const p of snapshot.protocols) {
    if (isPreToken(p)) continue;
    const b = brand(p.name);
    if (b.length < 4 || out.has(b)) continue;
    out.set(b, { name: p.name, symbol: p.symbol ?? p.gecko_id ?? '?' });
  }
  return out;
}

export function factorsFor(p: SnapshotProtocol, age: number | null, comps: CategoryComps, linked: boolean, medianAge: number): Factors {
  const g = clamp(p.change_7d ?? 0, -80, 200);
  const a = Math.min(age ?? medianAge, MODEL.maturity_days);
  return {
    multiple: comps.multiple,
    growth: 1 + MODEL.growth_amp * Math.tanh(g / MODEL.growth_scale),
    maturity: MODEL.maturity_floor + (MODEL.maturity_span * a) / MODEL.maturity_days,
    reach: 1 + MODEL.reach_step * Math.min(Math.max(p.chains.length - 1, 0), MODEL.reach_cap),
    linkage: linked ? MODEL.linked_discount : 1,
  };
}

/** Value every pre-token protocol the radar can farm; the board is these, ranked. */
export function valueAll(snapshot: Snapshot): { rows: Valued[]; byCategory: Map<string, CategoryComps>; global: CategoryComps; medianAge: number; setAside: Record<string, number> } {
  const { byCategory, global } = buildComps(snapshot);
  const brands = liveBrands(snapshot);
  const watch = new Set(snapshot.watchlist);
  const setAside: Record<string, number> = {};
  const candidates = snapshot.protocols.filter((p) => {
    if (watch.has(p.slug)) return true;
    if (!isPreToken(p)) return false;
    const why = setAsideReason(p);
    if (why !== null) setAside[why] = (setAside[why] ?? 0) + 1;
    return why === null;
  });
  const ages = candidates.map((p) => ageDays(snapshot.as_of, p.listed_at)).filter((x): x is number => x !== null).sort((a, b) => a - b);
  const medianAge = Math.round(quantile(ages, 0.5));
  const rows: Valued[] = candidates.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const c = byCategory.get(p.category ?? 'Uncategorised') ?? global;
    const link = brands.get(brand(p.name)) ?? null;
    const f = factorsFor(p, age, c, link !== null, medianAge);
    const rest = f.growth * f.maturity * f.reach * f.linkage;
    return {
      p,
      age,
      watch: watch.has(p.slug),
      linked: link,
      f,
      implied: Math.max(1, Math.round(p.tvl_usd * f.multiple * rest)),
      low: Math.max(1, Math.round(p.tvl_usd * c.low * rest)),
      high: Math.max(1, Math.round(p.tvl_usd * c.high * rest)),
    };
  });
  rows.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
  return { rows, byCategory, global, medianAge, setAside };
}
