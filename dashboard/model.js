// Launch Radar model, run by main.ts for board.json and by the page on the raw snapshot. It names no protocol.
//   impliedValue(tvl, growth7d, noTokenDays) = valueIfLaunch(tvl a week on) × tokenOdds(noTokenDays, …)
//   a week on     = TVL × (1 + 7d growth, capped −50%…+100%): the record carried forward one more week
//   valueIfLaunch = TVL × exp(fitted log mcap/TVL), a ridge fit on tokened comps; band = held-out P25–P75
//   tokenOdds     = a logistic fit of "records a token" on peers: time with no token, size, category
// A term enters either fit only if it lowers the held-out miss in both tests: leave-one-out (ten-fold for the
// odds) and walk-forward (fit on protocols DefiLlama listed earlier, test on those it listed later).
(function (root) {
  'use strict';
  const MODEL = { version: 'lr-4.1', ridge: 3, prior: 5, slices: 5, folds: 10, gain: 0.01, boot: 50, holds: 0.9, share: 0.1 };
  const SECTORS = [
    ['Yield', /^(Risk Curators|Onchain Capital Allocator|Yield|Yield Aggregator|Basis Trading|Liquidity Manager|Leveraged Farming|Farm|Stablecoin Wrapper|Options Vault|Indexes)$/],
    ['Credit', /^(Lending|CDP|CDP Manager|Uncollateralized Lending|Collateral Management|Collateral Markets|Dual-Token Stablecoin|Algo-Stables)$/],
    ['Trading', /^(Dexs|Derivatives|Options|Prediction Market|Interest Rate Derivatives|OTC Marketplace|Launchpad|NFT Marketplace|Synthetics)$/],
    ['Real-world', /^(RWA|Payments|CeDeFi|Crypto Card Issuer|DOR|Insurance)$/],
    ['Staking', /^(Liquid Staking|Staking Pool|Restaking|Liquid Restaking|Restaked BTC|Anchor BTC|Decentralized BTC)$/],
  ];
  const sectorOf = (cat) => (SECTORS.find(([, re]) => re.test(cat || '')) || ['Infra'])[0];
  const CUSTODY = /^(CEX|Canonical Bridge)$/; // TVL is custody, not deposits: no comparable multiple
  const DERIVED = /^(Bridge|Canonical Bridge|Liquid Staking|Liquid Restaking|Restaked BTC|CEX)$/;
  const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
  const VERSION = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  const isPreToken = (p) => p.gecko_id === null && p.symbol === null;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  const mulv = (A, v) => A.map((r) => dot(r, v));
  const sigmoid = (z) => 1 / (1 + Math.exp(-z));
  const sorted = (xs) => xs.slice().sort((a, b) => a - b);
  function quantile(s, q) { const at = (s.length - 1) * q, lo = Math.floor(at); return s[lo] + (s[Math.ceil(at)] - s[lo]) * (at - lo); }
  const miss = (errs) => Math.exp(quantile(sorted(errs.map(Math.abs)), 0.5)); // typical miss as a factor
  const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

  // The watchlist's structural rule, applied to every protocol: these carry a token that already trades.
  function setAsideReason(p) {
    if (DERIVED.test(p.category || '')) return p.category === 'CEX' ? 'Exchange' : 'Bridge or staking wrapper';
    if (EXCHANGE.test(p.name)) return 'Exchange';
    if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return 'Wrapped or staked name';
    return VERSION.test(p.name) ? 'Versioned release' : null;
  }

  function inverse(A) { // Gauss-Jordan with partial pivoting
    const n = A.length, M = A.map((r, i) => r.concat(r.map((_, j) => +(i === j))));
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      const d = M[c][c];
      for (let j = 0; j < 2 * n; j++) M[c][j] /= d;
      for (let r = 0; r < n; r++) if (r !== c && M[r][c]) { const f = M[r][c]; for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j]; }
    }
    return M.map((r) => r.slice(n));
  }

  function features(snap) {
    const asOf = Date.parse(snap.as_of + 'T00:00:00Z');
    const F = snap.protocols.map((p) => ({
      p, tok: +!isPreToken(p), out: setAsideReason(p), sec: sectorOf(p.category), cat: p.category || 'None',
      yr: p.listed_at ? (asOf - Date.parse(p.listed_at + 'T00:00:00Z')) / 3.15576e10 : null,
      lt: Math.log(p.tvl_usd / 1e8), g: clamp(p.change_7d || 0, -50, 100) / 100, ch: Math.log(Math.max(1, p.chains.length)),
    }));
    const mid = quantile(sorted(F.filter((f) => f.yr !== null).map((f) => f.yr)), 0.5);
    // The control is noise: a fixed hash of the slug mapped to −0.5..0.5, unrelated to anything real.
    F.forEach((f) => { f.age = f.yr === null ? mid : f.yr; f.ctl = [...f.p.slug].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261) / 4294967296 - 0.5; });
    return F;
  }

  // Candidate terms, tested in this order. The control is random noise: it must not survive.
  const CONTROL = { label: 'control: random noise', x: (f) => f.ctl };
  const VALUE_TERMS = [
    { label: 'size curve, ln TVL', x: (f) => f.lt },
    { label: 'sector effect, ridge', cat: (f) => f.sec },
    { label: 'category effect, ridge', cat: (f) => f.cat },
    { label: '7-day TVL growth', x: (f) => f.g },
    { label: 'years listed', x: (f) => f.age },
    { label: 'chain count, ln', x: (f) => f.ch }, CONTROL,
  ];
  const logit = (s) => Math.log(s / (1 - s));
  const ODDS_TERMS = [
    { label: 'years listed', x: (f) => f.age },
    { label: 'size, ln TVL', x: (f) => f.lt },
    { label: "sector's token share", x: (f, sh) => logit(sh(f)[0]) },
    { label: "category's token share", x: (f, sh) => logit(sh(f)[1]) },
    // Excluded whatever it scores: farmers leave after a launch, so it would read outflows as a coming token.
    { label: '7-day TVL growth', x: (f) => f.g, skip: 'excluded' },
    { label: 'chain count, ln', x: (f) => f.ch }, CONTROL,
  ];

  // Value fit: ridge least squares of winsorised log(mcap/TVL). Columns are an intercept, each numeric term,
  // and one penalised column per level a categorical term takes in the training rows.
  function fitValue(train, terms) {
    const cols = [{}], pen = [0];
    for (const t of terms) {
      if (t.x) { cols.push({ t }); pen.push(1e-6); } else for (const lv of new Set(train.map(t.cat))) { cols.push({ t, lv }); pen.push(MODEL.ridge); }
    }
    const row = (f) => cols.map((c) => (!c.t ? 1 : c.t.x ? c.t.x(f) : +(c.t.cat(f) === c.lv)));
    const X = train.map(row), y = train.map((f) => f.yw);
    const inv = inverse(pen.map((p, i) => pen.map((_, j) => X.reduce((s, r) => s + r[i] * r[j], 0) + (i === j ? p : 0))));
    const beta = mulv(inv, pen.map((_, i) => X.reduce((s, r, k) => s + r[i] * y[k], 0)));
    // Exact ridge leave-one-out: the held-out fit of row i is y_i − (y_i − ŷ_i) / (1 − h_ii).
    const loo = train.map((f, i) => { const r = X[i], h = dot(r, mulv(inv, r)); return f.y - (f.yw - (f.yw - dot(r, beta)) / (1 - h)); });
    const q = [0.1, 0.25, 0.75, 0.9].map((x) => quantile(sorted(loo), x));
    return { predict: (f) => dot(row(f), beta), loo, q, coef: (t) => beta[cols.findIndex((c) => c.t === t)] };
  }

  // Odds fit: ridge logistic regression by Newton steps. Shares are the training rows' own record.
  function fitOdds(train, terms) {
    const sh = shares(train), row = (f) => [1].concat(terms.map((t) => t.x(f, sh)));
    const X = train.map(row);
    let b = X[0].map(() => 0);
    for (let it = 0; it < 10; it++) {
      const p = X.map((r) => sigmoid(dot(r, b)));
      const H = b.map((_, i) => b.map((_, j) => X.reduce((s, r, k) => s + r[i] * r[j] * p[k] * (1 - p[k]), 0) + (i === j && i ? 0.1 : 0)));
      const g = b.map((x, i) => X.reduce((s, r, k) => s + r[i] * (train[k].tok - p[k]), 0) - (i ? 0.1 * x : 0));
      const step = mulv(inverse(H), g);
      b = b.map((x, i) => x + step[i]);
    }
    return { predict: (f) => sigmoid(dot(row(f), b)), coef: (t) => b[terms.indexOf(t) + 1] };
  }

  // Token shares by sector (shrunk toward the base rate) and category (toward its sector), with `prior`
  // pseudo-peers; a training row's own label is left out of its shares.
  function shares(train) {
    const S = new Map(), C = new Map(), own = new Set(train.map((f) => f.p)), k = MODEL.prior, base = mean(train.map((f) => f.tok));
    const add = (m, key, t) => { const c = m.get(key) || [0, 0]; c[0] += t; c[1]++; m.set(key, c); };
    for (const f of train) { add(S, f.sec, f.tok); add(C, f.cat, f.tok); }
    return (f) => {
      const me = own.has(f.p), s = S.get(f.sec) || [0, 0], c = C.get(f.cat) || [0, 0], t = me ? f.tok : 0, n = +me;
      const sec = (s[0] - t + k * base) / (s[1] - n + k);
      return [sec, (c[0] - t + k * sec) / (c[1] - n + k)];
    };
  }

  // Walk-forward: dated rows in `slices` parts by listing date; each later part is scored by a fit on every
  // row listed before it. Undated rows always train and are never scored.
  function walkForward(rows, fit, score) {
    const dated = rows.filter((f) => f.yr !== null).sort((a, b) => b.yr - a.yr), k = MODEL.slices, out = [];
    for (let s = 1; s < k; s++) {
      const later = new Set(dated.slice(Math.floor((s * dated.length) / k))), m = fit(rows.filter((f) => !later.has(f)));
      for (const f of dated.slice(Math.floor((s * dated.length) / k), Math.floor(((s + 1) * dated.length) / k))) out.push(score(m, f));
    }
    return out;
  }

  // Bootstrap resampler with a fixed seed: every run and the page draw the same resamples.
  const resampler = (seed) => (rows) => rows.map(() => rows[Math.floor((seed = (seed * 16807) % 2147483647) / 2147483647 * rows.length)]);

  // Share of `boot` bootstrap refits in which a numeric term's coefficient keeps the sign of the full fit.
  function signHolds(rows, fit, terms, t) {
    if (!t.x) return null;
    const pick = resampler(7), s0 = Math.sign(fit(rows, terms).coef(t));
    let same = 0;
    for (let b = 0; b < MODEL.boot; b++) same += Math.sign(fit(pick(rows), terms).coef(t)) === s0;
    return same / MODEL.boot;
  }

  // Forward selection in a fixed order: a term is kept only if both held-out scores improve by `gain` and,
  // for a numeric term, its sign holds in `holds` of the bootstrap refits. Noise passes one test, not both.
  function ladder(terms, score, rows, fit) {
    let kept = [], best = score([]);
    const steps = [{ label: 'baseline', s: best }];
    for (const t of terms) {
      const s = score(kept.concat(t)), sign = signHolds(rows, fit, kept.concat(t), t);
      const ok = !t.skip && s.every((x, i) => x < best[i] * (1 - MODEL.gain)) && (sign === null || sign >= MODEL.holds);
      steps.push({ label: t.label, s, sign, ok, why: t.skip });
      if (ok) { kept = kept.concat(t); best = s; }
    }
    return { kept, steps, best, base: steps[0].s };
  }

  function valueBoard(snap) {
    const F = features(snap), watch = new Set(snap.watchlist);
    // One comp per token: DefiLlama puts a token's mcap on one record, so its TVL is pooled over every record
    // that shares the symbol (a V2 deployment priced alone would carry its whole family's mcap).
    const byToken = new Map();
    for (const f of F) if (f.tok) { const k = (f.p.symbol || f.p.gecko_id).toUpperCase(); byToken.set(k, (byToken.get(k) || []).concat(f)); }
    const comps = [];
    for (const [sym, fam] of byToken) {
      const h = fam.reduce((a, f) => ((f.p.mcap_usd || 0) > (a.p.mcap_usd || 0) ? f : a));
      if (!(h.p.mcap_usd > 0) || CUSTODY.test(h.p.category || '')) continue;
      const tvl = fam.reduce((s, f) => s + f.p.tvl_usd, 0), big = fam.reduce((a, f) => (f.p.tvl_usd > a.p.tvl_usd ? f : a));
      fam.forEach((f) => { f.priced = f === h ? 'comp' : 'pooled'; });
      comps.push(Object.assign({}, h, { name: big.p.name, sym, n: fam.length, tvl, mcap: h.p.mcap_usd, lt: Math.log(tvl / 1e8), y: Math.log(h.p.mcap_usd / tvl) }));
    }
    const ys = sorted(comps.map((f) => f.y)), wLo = quantile(ys, 0.05), wHi = quantile(ys, 0.95);
    comps.forEach((f) => { f.yw = clamp(f.y, wLo, wHi); });
    const value = ladder(VALUE_TERMS, (terms) => [miss(fitValue(comps, terms).loo), miss(walkForward(comps, (tr) => fitValue(tr, terms), (m, f) => f.y - m.predict(f)))], comps, fitValue);
    const vm = fitValue(comps, value.kept);
    // Is the printed band honest? Share of later-listed caps inside a band fitted only on earlier ones.
    const inside = walkForward(comps, (tr) => fitValue(tr, value.kept), (m, f) => { const e = f.y - m.predict(f); return [e > m.q[1] && e < m.q[2], e > m.q[0] && e < m.q[3]]; });
    const honesty = [0, 1].map((i) => mean(inside.map((x) => +x[i])));

    const pop = F.filter((f) => !f.out);
    const brier = (m, f) => (m.predict(f) - f.tok) ** 2;
    const folds = (terms) => { const e = []; for (let k = 0; k < MODEL.folds; k++) { const m = fitOdds(pop.filter((_, i) => i % MODEL.folds !== k), terms); pop.forEach((f, i) => { if (i % MODEL.folds === k) e.push(brier(m, f)); }); } return mean(e); };
    const odds = ladder(ODDS_TERMS, (terms) => [folds(terms), mean(walkForward(pop, (tr) => fitOdds(tr, terms), brier))], pop, fitOdds);
    const om = fitOdds(pop, odds.kept);
    // Criterion 2's three figures, as in the header. `f` lends only its category; an unknown age is the median.
    const valueIfLaunch = (tvl, f) => tvl * Math.exp(vm.predict(Object.assign({}, f, { lt: Math.log(tvl / 1e8) })));
    const tokenOdds = (noTokenDays, f, tvl = f.p.tvl_usd) => om.predict(Object.assign({}, f, { lt: Math.log(tvl / 1e8), age: noTokenDays === null ? f.age : noTokenDays / 365.25 }));
    const weekOn = (tvl, growth7d) => tvl * (1 + clamp(growth7d || 0, -50, 100) / 100);
    const impliedValue = (tvl, growth7d, noTokenDays, f) => { const w = weekOn(tvl, growth7d); return valueIfLaunch(w, f) * tokenOdds(noTokenDays, f, w); };
    // Build-up: a new $100M peer in its category, flat week; add TVL, then 7-day growth (TVL a week on), then
    // time with no token. Each step's dollar change is that figure's contribution.
    function buildUp(f) {
      const d = f.yr === null ? null : f.yr * 365.25, tvl = f.p.tvl_usd, w = weekOn(tvl, f.p.change_7d);
      return [[0, tokenOdds(0, f, 1e8)], [valueIfLaunch(tvl, f), tokenOdds(0, f)], [valueIfLaunch(w, f), tokenOdds(0, f, w)], [valueIfLaunch(w, f), tokenOdds(d, f, w)]].map(([v, o]) => [w, v, o, v * o]);
    }
    const ageTable = [[0, 1], [1, 2], [2, 3], [3, 99]].map(([a, z]) => { const g = pop.filter((f) => f.yr !== null && f.yr >= a && f.yr < z); return [a, z, g.length, mean(g.map((f) => f.tok))]; });

    // Every snapshot protocol lands in exactly one ledger group.
    const ranked = [];
    for (const f of F) {
      if (watch.has(f.p.slug) || (!f.tok && !f.out)) {
        f.group = watch.has(f.p.slug) ? 'Ranked · watchlist' : f.p.tvl_usd >= snap.floor_usd ? 'Ranked · off-list, above the floor' : 'Ranked · early, below the floor';
        const days = f.yr === null ? null : f.yr * 365.25, w = weekOn(f.p.tvl_usd, f.p.change_7d), launch = valueIfLaunch(w, f), odd = tokenOdds(days, f, w), band = (d) => Math.max(1, Math.round(launch * Math.exp(d) * odd));
        Object.assign(f, { yhat: Math.log(launch / w), week: w, wlt: Math.log(w / 1e8), odds: odd, launch, implied: Math.max(1, Math.round(impliedValue(f.p.tvl_usd, f.p.change_7d, days, f))), low: band(vm.q[1]), high: band(vm.q[2]), watch: watch.has(f.p.slug), days: days === null ? null : Math.round(days) });
        ranked.push(f);
      } else f.group = !f.tok ? 'Left out · ' + f.out : f.priced === 'comp' ? 'Token trades · priced comp' : f.priced ? "Token trades · TVL pooled into its token's comp" : f.p.mcap_usd > 0 ? 'Token trades · custody TVL' : 'Token recorded · no market cap';
    }
    ranked.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
    ranked.forEach((r, i) => { r.rank = i + 1; });
    // Rank range: refit both models on 30 bootstrap resamples, re-rank the board each time, keep P10–P90.
    const pick = resampler(11), seen = ranked.map(() => []);
    for (let b = 0; b < 30; b++) {
      const v = fitValue(pick(comps), value.kept), o = fitOdds(pick(pop), odds.kept), iv = ranked.map((f) => { const g = Object.assign({}, f, { lt: f.wlt }); return f.week * Math.exp(v.predict(g)) * o.predict(g); });
      [...iv.keys()].sort((x, y) => iv[y] - iv[x]).forEach((i, k) => seen[i].push(k + 1));
    }
    ranked.forEach((f, i) => { const s = sorted(seen[i]); f.rankLo = s[3]; f.rankHi = s[26]; });
    const ledger = new Map();
    for (const f of F) ledger.set(f.group, (ledger.get(f.group) || 0) + 1);
    return { rows: ranked, F, comps, pop, value, odds, vm, om, honesty, ageTable, ledger, valueIfLaunch, tokenOdds, impliedValue, buildUp };
  }

  // A digest of the board both main.ts (into data.js) and the page compute, so the page can prove it matches.
  function digest(rows) {
    let h = 2166136261;
    for (const c of rows.map((r) => r.p.slug + ':' + r.rank + ':' + r.implied).join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return { n: rows.length, total: rows.reduce((s, r) => s + r.implied, 0), fnv: h.toString(16).padStart(8, '0') };
  }

  root.Radar = Object.assign(root.Radar || {}, { MODEL, valueBoard, digest, sectorOf });
})(typeof window !== 'undefined' ? window : globalThis);
