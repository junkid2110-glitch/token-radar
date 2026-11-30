// Launch Radar model (lr-6.0): run by main.ts for board.json & the page on ../data.js. Names no protocol.
// impliedValue(tvl, growth7d, noTokenDays, f) = valueIfLaunch(tvl, growth7d, f) * tokenOdds(noTokenDays, f, base)
(function (root) {
  'use strict';
  const MODEL = { version: 'lr-6.0', ridge: 3, prior: 5, slices: 5, folds: 10, gain: 0.01, boot: 50, holds: 0.9, share: 0.1 };
  const SECTORS = [
    ['Yield', /^(Risk Curators|Onchain Capital|Yield|Basis Trading|Liquidity Manager|Leveraged Farming|Farm|Stablecoin Wrapper|Options Vault|Indexes)/],
    ['Credit', /^(Lending|CDP|Uncollateralized Lending|Collateral M|Dual-Token|Algo-Stables)/],
    ['Trading', /^(Dexs|Derivatives|Options$|Prediction Market|Interest Rate|OTC|Launchpad|NFT|Synthetics)/],
    ['Real-world', /^(RWA|Payments|CeDeFi|Crypto Card|DOR|Insurance)/],
    ['Staking', /^(Liquid |Staking Pool|Restaking|Restaked|Anchor BTC|Decentralized BTC)/],
  ];
  const sectorOf = (c) => (SECTORS.find(([, re]) => re.test(c || '')) || ['Infra'])[0];
  const CUSTODY = /^(CEX|Canonical Bridge)$/, DERIVED = /^(Bridge|Canonical Bridge|Liquid Staking|Liquid Restaking|Restaked BTC|CEX)$/;
  const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/, VERSION = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  const isPreToken = (p) => p.gecko_id === null && p.symbol === null, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), mulv = (A, v) => A.map((r) => dot(r, v));
  const sigmoid = (z) => 1 / (1 + Math.exp(-z)), sorted = (xs) => xs.slice().sort((a, b) => a - b), mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const quantile = (s, q) => { const at = (s.length - 1) * q, lo = Math.floor(at); return s[lo] + (s[Math.ceil(at)] - s[lo]) * (at - lo); };
  const miss = (e) => Math.exp(quantile(sorted(e.map(Math.abs)), 0.5)), weekOn = (t, g) => t * (1 + clamp(g || 0, -50, 100) / 100);
  const setAsideReason = (p) => (DERIVED.test(p.category || '') ? (p.category === 'CEX' ? 'Exchange' : 'Bridge or staking wrapper') : EXCHANGE.test(p.name) ? 'Exchange' : /\b(wrapped|staked|staking)\b/i.test(p.name) ? 'Wrapped or staked name' : VERSION.test(p.name) ? 'Versioned release' : null);

  function inverse(A) {
    const n = A.length, M = A.map((r, i) => r.concat(r.map((_, j) => +(i === j))));
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]]; const d = M[c][c];
      for (let j = 0; j < 2 * n; j++) M[c][j] /= d;
      for (let r = 0; r < n; r++) if (r !== c && M[r][c]) { const f = M[r][c]; for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j]; }
    }
    return M.map((r) => r.slice(n));
  }

  function features(snap) {
    const asOf = Date.parse(snap.as_of + 'T00:00:00Z');
    const F = snap.protocols.map((p) => { const w = weekOn(p.tvl_usd, p.change_7d); return { p, tok: +!isPreToken(p), out: setAsideReason(p), sec: sectorOf(p.category), cat: p.category || 'None', yr: p.listed_at ? (asOf - Date.parse(p.listed_at + 'T00:00:00Z')) / 3.15576e10 : null, lt: Math.log(p.tvl_usd / 1e8), wlt: Math.log(w / 1e8), week: w, g: clamp(p.change_7d || 0, -50, 100) / 100, ch: Math.log(Math.max(1, p.chains.length)) }; });
    const mid = quantile(sorted(F.filter((f) => f.yr !== null).map((f) => f.yr)), 0.5);
    F.forEach((f) => { f.age = f.yr === null ? mid : f.yr; f.ctl = [...f.p.slug].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261) / 4294967296 - 0.5; });
    return F;
  }

  const CONTROL = { label: 'control: random noise', x: (f) => f.ctl }, logit = (s) => Math.log(s / (1 - s));
  const VALUE_TERMS = [
    { label: 'size curve, ln TVL', size: true, x: (f, uW) => (uW ? f.wlt : f.lt) },
    { label: '7-day growth: TVL a week on', carry: true },
    { label: 'extra 7-day growth slope', x: (f) => f.g },
    { label: 'sector effect, ridge', cat: (f) => f.sec },
    { label: 'category effect, ridge', cat: (f) => f.cat },
    { label: 'years listed', x: (f) => f.age }, { label: 'chain count, ln', x: (f) => f.ch }, CONTROL,
  ];
  const ODDS_TERMS = [
    { label: 'years listed', x: (f) => f.age }, { label: 'size, ln TVL', x: (f) => f.lt },
    { label: "sector's token share", x: (f, sh) => logit(sh(f)[0]) }, { label: "category's token share", x: (f, sh) => logit(sh(f)[1]) },
    { label: '7-day TVL growth', x: (f) => f.g, skip: 'excluded' }, { label: 'chain count, ln', x: (f) => f.ch }, CONTROL,
  ];

  function fitValue(train, terms) {
    const useW = terms.some((t) => t.carry), rawY = (f) => (useW ? f.yw1 : f.y);
    const ys = sorted(train.map(rawY)), wLo = quantile(ys, 0.05), wHi = quantile(ys, 0.95), cols = [{}], pen = [0];
    for (const t of terms) { if (t.carry) continue; if (t.x) { cols.push({ t }); pen.push(1e-6); } else for (const lv of new Set(train.map(t.cat))) { cols.push({ t, lv }); pen.push(MODEL.ridge); } }
    const row = (f) => cols.map((c) => (!c.t ? 1 : c.t.x ? c.t.x(f, useW) : +(c.t.cat(f) === c.lv)));
    const X = train.map(row), y = train.map((f) => clamp(rawY(f), wLo, wHi));
    const inv = inverse(pen.map((p, i) => pen.map((_, j) => X.reduce((s, r) => s + r[i] * r[j], 0) + (i === j ? p : 0))));
    const beta = mulv(inv, pen.map((_, i) => X.reduce((s, r, k) => s + r[i] * y[k], 0)));
    const loo = train.map((f, i) => { const r = X[i], h = dot(r, mulv(inv, r)); return rawY(f) - (y[i] - (y[i] - dot(r, beta)) / (1 - h)); });
    const q = [0.1, 0.25, 0.75, 0.9].map((x) => quantile(sorted(loo), x)), predict = (f) => dot(row(f), beta);
    return { useW, predict, predictMcapLog: (f) => Math.log(useW ? f.week : f.tvl) + predict(f), loo, q, coef: (t) => beta[cols.findIndex((c) => c.t === t)] };
  }

  function fitOdds(train, terms) {
    const sh = shares(train), row = (f) => [1].concat(terms.map((t) => t.x(f, sh))), X = train.map(row);
    let b = X[0].map(() => 0);
    for (let it = 0; it < 10; it++) {
      const p = X.map((r) => sigmoid(dot(r, b)));
      const H = b.map((_, i) => b.map((_, j) => X.reduce((s, r, k) => s + r[i] * r[j] * p[k] * (1 - p[k]), 0) + (i === j && i ? 0.1 : 0)));
      const g = b.map((x, i) => X.reduce((s, r, k) => s + r[i] * (train[k].tok - p[k]), 0) - (i ? 0.1 * x : 0));
      const step = mulv(inverse(H), g); b = b.map((x, i) => x + step[i]);
    }
    return { predict: (f) => sigmoid(dot(row(f), b)), coef: (t) => b[terms.indexOf(t) + 1] };
  }

  function shares(train) {
    const S = new Map(), C = new Map(), own = new Set(train.map((f) => f.p)), k = MODEL.prior, base = mean(train.map((f) => f.tok));
    const add = (m, key, t) => { const c = m.get(key) || [0, 0]; c[0] += t; c[1]++; m.set(key, c); };
    for (const f of train) { add(S, f.sec, f.tok); add(C, f.cat, f.tok); }
    return (f) => { const me = own.has(f.p), s = S.get(f.sec) || [0, 0], c = C.get(f.cat) || [0, 0], t = me ? f.tok : 0, n = +me, sec = (s[0] - t + k * base) / (s[1] - n + k); return [sec, (c[0] - t + k * sec) / (c[1] - n + k)]; };
  }

  function walkForward(rows, fit, score) {
    const dated = rows.filter((f) => f.yr !== null).sort((a, b) => b.yr - a.yr), k = MODEL.slices, out = [];
    for (let s = 1; s < k; s++) {
      const later = new Set(dated.slice(Math.floor((s * dated.length) / k))), m = fit(rows.filter((f) => !later.has(f)));
      for (const f of dated.slice(Math.floor((s * dated.length) / k), Math.floor(((s + 1) * dated.length) / k))) out.push(score(m, f));
    }
    return out;
  }

  const resampler = (seed) => (rows) => rows.map(() => rows[Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * rows.length)]);
  function signHolds(rows, fit, terms, t) {
    if (!t.x) return null;
    const pick = resampler(7), s0 = Math.sign(fit(rows, terms).coef(t)); let same = 0;
    for (let b = 0; b < MODEL.boot; b++) same += Math.sign(fit(pick(rows), terms).coef(t)) === s0;
    return same / MODEL.boot;
  }

  function ladder(terms, score, rows, fit) {
    let kept = [], best = score([]); const steps = [{ label: 'baseline', s: best }];
    for (const t of terms) {
      const s = score(kept.concat(t)), sign = signHolds(rows, fit, kept.concat(t), t);
      const ok = !t.skip && s.every((x, i) => x < best[i] * (1 - MODEL.gain)) && (sign === null || sign >= MODEL.holds);
      steps.push({ label: t.label, s, sign, ok, why: t.skip, carry: !!t.carry });
      if (ok) { kept = kept.concat(t); best = s; }
    }
    return { kept, steps, best, base: steps[0].s };
  }

  function valueBoard(snap) {
    const F = features(snap), watch = new Set(snap.watchlist), byToken = new Map(), comps = [];
    for (const f of F) if (f.tok) { const k = (f.p.symbol || f.p.gecko_id).toUpperCase(); byToken.set(k, (byToken.get(k) || []).concat(f)); }
    for (const [sym, fam] of byToken) {
      const h = fam.reduce((a, f) => ((f.p.mcap_usd || 0) > (a.p.mcap_usd || 0) ? f : a));
      if (!(h.p.mcap_usd > 0) || CUSTODY.test(h.p.category || '')) continue;
      const tvl = fam.reduce((s, f) => s + f.p.tvl_usd, 0), big = fam.reduce((a, f) => (f.p.tvl_usd > a.p.tvl_usd ? f : a)), week = weekOn(tvl, h.p.change_7d);
      fam.forEach((f) => { f.priced = f === h ? 'comp' : 'pooled'; });
      comps.push(Object.assign({}, h, { name: big.p.name, sym, n: fam.length, tvl, week, mcap: h.p.mcap_usd, lmc: Math.log(h.p.mcap_usd), lt: Math.log(tvl / 1e8), wlt: Math.log(week / 1e8), y: Math.log(h.p.mcap_usd / tvl), yw1: Math.log(h.p.mcap_usd / week) }));
    }
    const value = ladder(VALUE_TERMS, (terms) => [miss(fitValue(comps, terms).loo), miss(walkForward(comps, (tr) => fitValue(tr, terms), (m, f) => f.lmc - m.predictMcapLog(f)))], comps, fitValue);
    const vm = fitValue(comps, value.kept);
    const inside = walkForward(comps, (tr) => fitValue(tr, value.kept), (m, f) => { const e = f.lmc - m.predictMcapLog(f); return [e > m.q[1] && e < m.q[2], e > m.q[0] && e < m.q[3]]; });
    const honesty = [0, 1].map((i) => mean(inside.map((x) => +x[i])));
    const pop = F.filter((f) => !f.out), brier = (m, f) => (m.predict(f) - f.tok) ** 2;
    const folds = (terms) => { const e = []; for (let k = 0; k < MODEL.folds; k++) { const m = fitOdds(pop.filter((_, i) => i % MODEL.folds !== k), terms); pop.forEach((f, i) => { if (i % MODEL.folds === k) e.push(brier(m, f)); }); } return mean(e); };
    const odds = ladder(ODDS_TERMS, (terms) => [folds(terms), mean(walkForward(pop, (tr) => fitOdds(tr, terms), brier))], pop, fitOdds);
    const om = fitOdds(pop, odds.kept);

    const valueIfLaunch = (tvl, g7, f) => { const b = vm.useW ? weekOn(tvl, g7) : tvl; return b * Math.exp(vm.predict(Object.assign({}, f, { lt: Math.log(tvl / 1e8), wlt: Math.log(b / 1e8) }))); };
    const tokenOdds = (d, f, b = f.p.tvl_usd) => om.predict(Object.assign({}, f, { lt: Math.log(b / 1e8), age: d === null ? f.age : d / 365.25 }));
    const impliedValue = (tvl, g7, d, f) => valueIfLaunch(tvl, g7, f) * tokenOdds(d, f, vm.useW ? weekOn(tvl, g7) : tvl);
    function buildUp(f) {
      const d = f.yr === null ? null : f.yr * 365.25, tvl = f.p.tvl_usd, w = vm.useW ? weekOn(tvl, f.p.change_7d) : tvl;
      return [[0, tokenOdds(0, f, 1e8)], [valueIfLaunch(tvl, 0, f), tokenOdds(0, f, tvl)], [valueIfLaunch(tvl, f.p.change_7d, f), tokenOdds(0, f, w)], [valueIfLaunch(tvl, f.p.change_7d, f), tokenOdds(d, f, w)]].map(([v, o]) => [w, v, o, v * o]);
    }
    const ageTable = [[0, 1], [1, 2], [2, 3], [3, 99]].map(([a, z]) => { const g = pop.filter((f) => f.yr !== null && f.yr >= a && f.yr < z); return [a, z, g.length, mean(g.map((f) => f.tok))]; });
    const ranked = [];
    for (const f of F) {
      if (watch.has(f.p.slug) || (!f.tok && !f.out)) {
        f.group = watch.has(f.p.slug) ? 'Ranked · watchlist' : f.p.tvl_usd >= snap.floor_usd ? 'Ranked · off-list, above the floor' : 'Ranked · early, below the floor';
        const days = f.yr === null ? null : f.yr * 365.25, base = vm.useW ? f.week : f.p.tvl_usd, launch = valueIfLaunch(f.p.tvl_usd, f.p.change_7d, f), odd = tokenOdds(days, f, base), band = (d) => Math.max(1, Math.round(launch * Math.exp(d) * odd));
        Object.assign(f, { yhat: Math.log(launch / base), odds: odd, launch, implied: Math.max(1, Math.round(impliedValue(f.p.tvl_usd, f.p.change_7d, days, f))), low: band(vm.q[1]), high: band(vm.q[2]), watch: watch.has(f.p.slug), days: days === null ? null : Math.round(days) });
        ranked.push(f);
      } else f.group = !f.tok ? 'Left out · ' + f.out : f.priced === 'comp' ? 'Token trades · priced comp' : f.priced ? "Token trades · TVL pooled into its token's comp" : f.p.mcap_usd > 0 ? 'Token trades · custody TVL' : 'Token recorded · no market cap';
    }
    ranked.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
    ranked.forEach((r, i) => { r.rank = i + 1; });
    const pick = resampler(11), seen = ranked.map(() => []);
    for (let b = 0; b < 30; b++) {
      const v = fitValue(pick(comps), value.kept), o = fitOdds(pick(pop), odds.kept), iv = ranked.map((f) => { const base = v.useW ? f.week : f.p.tvl_usd, g = Object.assign({}, f, { lt: Math.log(base / 1e8) }); return base * Math.exp(v.predict(g)) * o.predict(g); });
      [...iv.keys()].sort((x, y) => iv[y] - iv[x]).forEach((i, k) => seen[i].push(k + 1));
    }
    ranked.forEach((f, i) => { const s = sorted(seen[i]); f.rankLo = s[3]; f.rankHi = s[26]; });
    const ledger = new Map(); for (const f of F) ledger.set(f.group, (ledger.get(f.group) || 0) + 1);
    return { rows: ranked, F, comps, pop, value, odds, vm, om, honesty, ageTable, ledger, valueIfLaunch, tokenOdds, impliedValue, buildUp, asOf: snap.as_of };
  }

  function digest(rows) {
    let h = 2166136261;
    for (const c of rows.map((r) => r.p.slug + ':' + r.rank + ':' + r.implied).join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return { n: rows.length, total: rows.reduce((s, r) => s + r.implied, 0), fnv: h.toString(16).padStart(8, '0') };
  }

  function verifyBoard(snap, V, expected) {
    const d = digest(V.rows), b = expected || {}, bySlug = new Set(V.rows.map((r) => r.p.slug)), lsum = [...V.ledger.values()].reduce((a, x) => a + x, 0), wl = snap.watchlist.filter((s) => bySlug.has(s)).length;
    return [
      [d.fnv === b.fnv && d.n === b.n, `this table = board.json: ${d.n}/${b.n || 0} rows recomputed, checksum ${d.fnv}`],
      [V.rows.every((r, i) => r.rank === i + 1 && (!i || r.implied <= V.rows[i - 1].implied)), `ranks 1–${V.rows.length} monotone`],
      [d.total === b.total, `totals match: ${root.Radar.usd ? root.Radar.usd(d.total) : d.total}`],
      [wl === snap.watchlist.length, `watchlist ${wl}/${snap.watchlist.length} ranked`],
      [lsum === snap.protocols.length, `ledger ${lsum}/${snap.protocols.length} protocols`],
    ];
  }

  root.Radar = Object.assign(root.Radar || {}, { MODEL, valueBoard, digest, verifyBoard, sectorOf, weekOn });
})(typeof window !== 'undefined' ? window : globalThis);
