// Launch Radar value model. main.ts runs this file to write board.json and the page runs it on the raw
// snapshot (../data.js), so every number on screen comes from here. No protocol name appears in it.
//   implied = TVL × multiple × growth × maturity × reach × linkage
(function (root) {
  'use strict';
  const MODEL = {
    version: 'lr-3.0',
    shrink: 4, // pseudo-comps pulling a thin group toward the level above it
    min_comps: 3, // a category with fewer comps is priced on its sector instead
    growth_amp: 0.45, growth_scale: 20, growth_cap: 200, // growth = 1 + 0.45·tanh(min(Δ7d, 200%) / 20)
    maturity_floor: 0.7, maturity_span: 0.4, maturity_days: 720, // 0.70 at day 0 → 1.10 at two years
    reach_step: 0.05, reach_cap: 8, // +5% per extra chain, at most +40%
    linked_discount: 0.35, // the brand already trades: a second token is unlikely
    multiple_floor: 0.03, multiple_cap: 3,
    community_share: 0.1, // share of the token assumed to reach farmers
  };

  // Sectors group DefiLlama categories whose tokens trade on similar mcap/TVL, so a category with one comp
  // borrows from its neighbours before it borrows from the whole market.
  const SECTORS = [
    ['Yield', /^(Risk Curators|Onchain Capital Allocator|Yield|Yield Aggregator|Basis Trading|Liquidity Manager|Leveraged Farming|Farm|Stablecoin Wrapper|Options Vault|Indexes)$/],
    ['Credit', /^(Lending|CDP|CDP Manager|Uncollateralized Lending|Collateral Management|Collateral Markets|Dual-Token Stablecoin|Algo-Stables)$/],
    ['Trading', /^(Dexs|Derivatives|Options|Prediction Market|Interest Rate Derivatives|OTC Marketplace|Launchpad|NFT Marketplace|Synthetics)$/],
    ['Real-world', /^(RWA|Payments|CeDeFi|Crypto Card Issuer|DOR|Insurance)$/],
    ['Staking', /^(Liquid Staking|Staking Pool|Restaking|Liquid Restaking|Restaked BTC|Anchor BTC|Decentralized BTC)$/],
  ];
  const sectorOf = (cat) => (SECTORS.find(([, re]) => re.test(cat || '')) || ['Infra'])[0];

  // Custody, not deposits: an exchange's or canonical bridge's TVL says nothing about its token's multiple.
  const NOT_COMPARABLE = /^(CEX|Canonical Bridge)$/;
  // The watchlist's structural rule, applied below the floor too: these carry a token that already trades.
  const DERIVED = /^(Bridge|Canonical Bridge|Liquid Staking|Liquid Restaking|Restaked BTC|CEX)$/;
  const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
  const VERSION = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

  const isPreToken = (p) => p.gecko_id === null && p.symbol === null;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const brand = (name) => (name.replace(VERSION, '').toLowerCase().split(/\s+/)[0] || '').replace(/[^a-z0-9]/g, '');

  function setAsideReason(p) {
    if (DERIVED.test(p.category || '')) return p.category === 'CEX' ? 'Exchange wallet' : 'Bridge or staking wrapper';
    if (EXCHANGE.test(p.name)) return 'Exchange product';
    if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'Bridge or staking wrapper';
    if (VERSION.test(p.name)) return 'Versioned deployment';
    return null;
  }

  function quantile(sorted, q) {
    const at = (sorted.length - 1) * q, lo = Math.floor(at), hi = Math.ceil(at);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
  }

  function ageDays(asOf, listedAt) {
    if (!listedAt) return null;
    const d = (Date.parse(asOf + 'T00:00:00Z') - Date.parse(listedAt + 'T00:00:00Z')) / 86400000;
    return Number.isFinite(d) ? Math.max(0, Math.round(d)) : null;
  }

  // Log mcap/TVL per comp, winsorised to the market's P10–P90. A group's mean, P25 and P75 are each mixed
  // with its parent's using `shrink` pseudo-observations: n = 1 leans on the parent, n = 15 mostly on itself.
  function buildComps(protocols) {
    const comps = protocols
      .filter((p) => !isPreToken(p) && p.mcap_usd > 0 && p.tvl_usd > 0 && !NOT_COMPARABLE.test(p.category || ''))
      .map((p) => ({ name: p.name, symbol: p.symbol || p.gecko_id, category: p.category || 'Uncategorised', sector: sectorOf(p.category), tvl: p.tvl_usd, mcap: p.mcap_usd, ratio: p.mcap_usd / p.tvl_usd }))
      .sort((a, b) => b.mcap - a.mcap);
    const all = comps.map((c) => Math.log(c.ratio)).sort((a, b) => a - b);
    const wLo = quantile(all, 0.1), wHi = quantile(all, 0.9);
    const bound = (x) => clamp(Math.exp(x), MODEL.multiple_floor, MODEL.multiple_cap);
    const stats = (list) => {
      const w = list.map((c) => clamp(Math.log(c.ratio), wLo, wHi)).sort((a, b) => a - b);
      return { n: w.length, mean: w.reduce((s, x) => s + x, 0) / w.length, q1: quantile(w, 0.25), q3: quantile(w, 0.75) };
    };
    const group = (key, level, list, parent) => {
      const s = stats(list), k = parent ? MODEL.shrink : 0;
      const mix = (own, up) => (parent ? (s.n * own + k * up) / (s.n + k) : own);
      const lm = mix(s.mean, parent && parent.lm), l1 = mix(s.q1, parent && parent.l1), l3 = mix(s.q3, parent && parent.l3);
      const raw = Math.exp(quantile(list.map((c) => Math.log(c.ratio)).sort((a, b) => a - b), 0.5));
      return { key, level, n: s.n, raw, lm, l1, l3, m: bound(lm), lo: bound(l1), hi: bound(l3), peers: list, parent };
    };
    const market = group('All comparables', 'market', comps, null);
    const sectors = new Map(), categories = new Map();
    for (const [name] of SECTORS.concat([['Infra']])) {
      const list = comps.filter((c) => c.sector === name);
      if (list.length) sectors.set(name, group(name, 'sector', list, market));
    }
    for (const cat of new Set(comps.map((c) => c.category))) {
      categories.set(cat, group(cat, 'category', comps.filter((c) => c.category === cat), sectors.get(sectorOf(cat)) || market));
    }
    return { comps, market, sectors, categories };
  }

  // The comparable basis a protocol is priced on: its own category when it has min_comps tokened peers,
  // else its sector, else the whole market. One odd comp never sets a category's price on its own.
  function basisFor(C, cat) {
    const own = C.categories.get(cat || 'Uncategorised');
    return own && own.n >= MODEL.min_comps ? own : C.sectors.get(sectorOf(cat)) || C.market;
  }

  function factors(p, age, basis, linked, medianAge) {
    const g = clamp(p.change_7d === null ? 0 : p.change_7d, -80, MODEL.growth_cap);
    const a = Math.min(age === null ? medianAge : age, MODEL.maturity_days);
    return {
      multiple: basis.m,
      growth: 1 + MODEL.growth_amp * Math.tanh(g / MODEL.growth_scale),
      maturity: MODEL.maturity_floor + (MODEL.maturity_span * a) / MODEL.maturity_days,
      reach: 1 + MODEL.reach_step * Math.min(Math.max(p.chains.length - 1, 0), MODEL.reach_cap),
      linkage: linked ? MODEL.linked_discount : 1,
    };
  }

  // How much of the valuation rests on evidence: depth of its comparables (5+ in its own category is 2
  // points; 3+ in it, or a 15+ sector, is 1), a known listing date and a reported weekly change.
  // 4 points is High, 3 Medium, less is Low.
  function confidence(basis, age, d7) {
    const depth = basis.level === 'category' ? (basis.n >= 5 ? 2 : 1) : basis.level === 'sector' && basis.n >= 15 ? 1 : 0;
    const pts = depth + (age !== null ? 1 : 0) + (d7 !== null ? 1 : 0);
    return pts >= 4 ? 'High' : pts === 3 ? 'Medium' : 'Low';
  }

  // Values every pre-token protocol the radar can farm and ranks them. Watchlist slugs always make the board.
  function valueBoard(snap) {
    const C = buildComps(snap.protocols);
    const watch = new Set(snap.watchlist);
    const live = new Map();
    for (const p of snap.protocols) if (!isPreToken(p) && brand(p.name).length >= 4 && !live.has(brand(p.name))) live.set(brand(p.name), { name: p.name, symbol: p.symbol || p.gecko_id });
    const setAside = {};
    const cands = snap.protocols.filter((p) => {
      if (watch.has(p.slug)) return true;
      if (!isPreToken(p)) return false;
      const why = setAsideReason(p);
      if (why) setAside[why] = (setAside[why] || 0) + 1;
      return !why;
    });
    const ages = cands.map((p) => ageDays(snap.as_of, p.listed_at)).filter((x) => x !== null).sort((a, b) => a - b);
    const medianAge = Math.round(quantile(ages, 0.5));
    const rows = cands.map((p) => {
      const age = ageDays(snap.as_of, p.listed_at);
      const basis = basisFor(C, p.category);
      const linked = live.get(brand(p.name)) || null;
      const f = factors(p, age, basis, linked !== null, medianAge);
      const rest = f.growth * f.maturity * f.reach * f.linkage;
      const val = (m) => Math.max(1, Math.round(p.tvl_usd * m * rest));
      return { p, age, watch: watch.has(p.slug), linked, basis, f, implied: val(f.multiple), low: val(basis.lo), high: val(basis.hi), conf: confidence(basis, age, p.change_7d) };
    });
    rows.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
    rows.forEach((r, i) => { r.rank = i + 1; });
    const tokened = snap.protocols.filter((p) => !isPreToken(p)).length;
    return { rows, comps: C, medianAge, setAside, tokened, sectorOf };
  }

  root.Radar = Object.assign(root.Radar || {}, { MODEL, valueBoard, buildComps, basisFor, sectorOf, isPreToken, ageDays });
})(typeof window !== 'undefined' ? window : globalThis);
