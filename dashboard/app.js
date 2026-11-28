// Launch Radar page. It values the raw snapshot (../data.js) with model.js and farm.js, the same code main.ts
// runs for board.json, checks on screen that it rebuilt that exact board, and renders the board (#/?filters)
// and each protocol (#/p/<slug>).
(function () {
  'use strict';
  const S = window.SNAPSHOT, R = window.Radar, view = document.getElementById('view');
  if (!S || !R) { view.innerHTML = '<div class="empty">No snapshot: run <code>node main.ts</code> to write data.js.</div>'; return; }
  const V = R.valueBoard(S), rows = V.rows, N = rows.length, bySlug = new Map(rows.map((r) => [r.p.slug, r]));
  const VERDICTS = {};
  const plan = (share) => { Object.assign(VERDICTS, { FARM: 0, MARGINAL: 0, SKIP: 0 }); for (const r of rows) VERDICTS[(r.plan = R.planFor(r, share)).verdict]++; };

  // ---------- formatting ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  function usd(n) {
    const a = Math.abs(n), s = n < 0 ? '−$' : '$';
    if (a >= 1e9) return s + (a / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return s + (a / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e3) return s + (a / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k';
    return s + a.toFixed(a >= 10 ? 0 : 2);
  }
  const pct = (x) => (x === null ? '—' : (x > 0 ? '+' : '') + x.toFixed(1) + '%');
  const pc = (x) => Math.round(x * 100) + '%';
  const times = (x) => '×' + x.toFixed(x < 0.1 ? 3 : 2);
  const cls = (x) => (!x ? 'dim' : x > 0 ? 'pos' : 'neg');
  const age = (d) => (d === null ? '—' : d < 365 ? d + ' d' : (d / 365.25).toFixed(1) + ' yr');
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
  const hue = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
  const avatar = (r) => `<span class="av" style="background:hsl(${hue(r.p.slug)} 70% 86%);color:hsl(${hue(r.p.slug)} 60% 30%)">${esc(r.p.name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase())}</span>`;
  const tier = (r) => (r.watch ? 'wl' : r.group.includes('off-list') ? 'off' : 'early');
  const TIER = { wl: 'Watchlist', off: 'Off-list', early: 'Early' };
  const tags = (r) => `<span class="tag ${tier(r)}">${TIER[tier(r)]}</span>` + (r.days !== null && r.days < 120 ? '<span class="tag new">New</span>' : '');
  const vd = (v) => `<span class="vd ${v}">${v}</span>`;
  const atTvl = (tvl) => Math.exp(V.vm.predict(Object.assign({}, V.comps[0], { lt: Math.log(tvl / 1e8) })));

  // ---------- evidence: tiles, ledger, live checks, held-out ladders ----------
  function tiles() {
    const [vb, vk, ob, ok] = [V.value.base, V.value.best, V.odds.base, V.odds.best], h = V.honesty;
    const t = [
      ['Held-out miss vs flat', `${times(vk[1])} <em>vs ${times(vb[1])} flat</em>`, `walk-forward, later listings; leave-one-out ${times(vk[0])} vs ${times(vb[0])}`],
      ['Is the printed range honest?', `${pc(h[0])} · ${pc(h[1])}`, 'of later caps inside P25–P75 · P10–P90, stated 50% · 80%'],
      ['Token odds Brier vs base', `${ok[1].toFixed(3)} <em>vs ${ob[1].toFixed(3)}</em>`, `walk-forward; ten-fold ${ok[0].toFixed(3)} vs ${ob[0].toFixed(3)}`],
      ['Terms kept, both tests', `${V.value.kept.length} of ${V.value.steps.length - 1} · ${V.odds.kept.length} of ${V.odds.steps.length - 1}`, 'value · odds; the control term was dropped'],
      ['Worth farming after costs', `${VERDICTS.FARM} <em>of ${N}</em>`, `${VERDICTS.MARGINAL} marginal · ${VERDICTS.SKIP} skip at $${R.FARM.hourly} an hour`, 'accent'],
      ['Watchlist ranked', `${rows.filter((r) => r.watch).length}<em>/${S.watchlist.length}</em>`, `plus ${N - rows.filter((r) => r.watch).length} pre-token protocols it leaves out`],
    ];
    document.getElementById('kpis').innerHTML = t.map(([l, v, s, c]) => `<div class="kpi ${c || ''}"><label>${l}</label><div class="v">${v}</div><div class="s">${s}</div></div>`).join('');
  }

  function checks() {
    const d = R.digest(rows), b = window.BOARD_CHECK || {}, total = sum([...V.ledger.values()]), wl = S.watchlist.filter((s) => bySlug.has(s)).length;
    return [
      [d.fnv === b.fnv && d.n === b.n, `this table = board.json: ${d.n} of ${b.n || 0} rows recomputed here, checksum ${d.fnv}`],
      [rows.every((r, i) => r.rank === i + 1 && (!i || r.implied <= rows[i - 1].implied)), `ranks 1–${N} in order, values never rise`],
      [d.total === b.total, `totals equal: ${usd(d.total)}`],
      [wl === S.watchlist.length, `watchlist ${wl} of ${S.watchlist.length} ranked`],
      [total === S.protocols.length, `ledger ${total} of ${S.protocols.length} protocols`],
    ].map(([ok, t]) => `<span class="chk ${ok ? '' : 'bad'}">${ok ? '✓' : '✗'} ${t}</span>`).join('');
  }

  const LEDGER = ['watchlist', 'off-list', 'early', 'priced comp', 'pooled', 'custody', 'no market cap', 'Left'];
  const LEDGER_COLORS = ['#6847d6', '#2463d8', '#c26a00', '#0b8f63', '#5fb898', '#a7d9c6', '#b4bcc8', '#7d8797', '#9aa3b1', '#c9cfd8', '#dde1e7'];
  function ledger() {
    const order = (g) => LEDGER.findIndex((k) => g.includes(k));
    const groups = [...V.ledger].sort((a, b) => order(a[0]) - order(b[0]) || b[1] - a[1]), total = S.protocols.length;
    return `<div class="card"><h3>Protocol accounting <small>all ${total} snapshot protocols, each in exactly one group</small></h3>
<div class="ledger">${groups.map(([g, n], i) => `<i style="width:${(n / total) * 100}%;background:${LEDGER_COLORS[i]}" title="${esc(g)}: ${n}"></i>`).join('')}</div>
<div class="legend">${groups.map(([g, n], i) => `<span><i style="background:${LEDGER_COLORS[i]}"></i>${esc(g)} <b>${n}</b></span>`).join('')}</div>
<div class="checks">${checks()}</div></div>`;
  }

  const ladder = (L, base, head, fmt) => `<table class="ev"><tr><th>Term, added in order</th>${head.map((h) => `<th>${h}</th>`).join('')}<th>Sign holds</th><th></th></tr>${L.steps.map((s, i) =>
    `<tr class="${s.ok ? 'kept' : ''}"><td>${i ? '+ ' + esc(s.label) : base}</td>${s.s.map((x) => `<td class="num">${fmt(x)}</td>`).join('')}<td class="num">${s.sign == null ? '' : pc(s.sign)}</td><td class="${s.ok ? 'pos' : i ? 'dim' : 'faint'}">${!i ? 'baseline' : s.ok ? 'kept' : 'not kept'}</td></tr>`).join('')}</table>`;

  function evidence() {
    const [p, q] = [atTvl(1e8), atTvl(1e9)];
    return `<div class="card"><h3>Out-of-sample evidence <small>a term is kept only if it lowers the held-out miss in both tests and its sign holds in ${pc(R.MODEL.holds)} of ${R.MODEL.boot} bootstrap refits</small></h3><div class="evgrid">
<div><h4>Value if a token launches · typical miss on ${V.comps.length} traded tokens</h4>${ladder(V.value, 'flat mcap/TVL multiple', ['Leave-one-out', 'Walk-forward'], times)}
<p class="note">Fitted: ${times(p)} TVL at $100M, ${times(q)} at $1B: bigger pools price thinner. One comp per token, TVL pooled over its records; exchanges and canonical bridges are custody, not comps.</p></div>
<div><h4>Token odds · Brier score on ${V.pop.length} peers (lower is better)</h4>${ladder(V.odds, 'base rate of peers', ['Ten-fold', 'Walk-forward'], (x) => x.toFixed(3))}
<p class="note">Peers: every protocol the watchlist rule keeps, tokened or not. Odds are their record, not a forecast.</p></div>
<div><h4>The record behind the odds</h4><table class="ev"><tr><th>Years listed</th><th>Peers</th><th>Record a token</th></tr>${V.ageTable.map(([a, z, n, s]) => `<tr><td>${z > 9 ? a + ' or more' : a + ' to ' + z}</td><td class="num">${n}</td><td><span class="bar sm"><i style="width:${s * 100}%"></i></span> ${pc(s)}</td></tr>`).join('')}</table>
<h4>Is the printed range honest?</h4><table class="ev"><tr><th>Band, fitted on earlier listings</th><th>Stated</th><th>Held out</th></tr><tr><td>inside P25–P75</td><td class="num">50%</td><td class="num">${pc(V.honesty[0])}</td></tr><tr><td>inside P10–P90</td><td class="num">80%</td><td class="num">${pc(V.honesty[1])}</td></tr></table></div>
</div></div>`;
  }

  // ---------- board ----------
  const DEF = { q: '', v: '', tier: '', cat: '', chain: '', tvl: '', share: '', sort: 'iv', dir: 'desc' };
  function parse() {
    const [path, qs] = (location.hash.replace(/^#/, '') || '/').split('?'), st = Object.assign({}, DEF), m = path.match(/^\/p\/(.+)$/);
    new URLSearchParams(qs || '').forEach((v, k) => { if (k in st) st[k] = v; });
    return { slug: m && decodeURIComponent(m[1]), st };
  }
  const boardHash = (st) => { const p = new URLSearchParams(); for (const k in DEF) if (st[k] !== DEF[k]) p.set(k, st[k]); return '#/' + (p.toString() ? '?' + p : ''); };
  let lastBoard = '#/';
  const SORT = { r: (r) => r.rank, tvl: (r) => r.p.tvl_usd, d7: (r) => r.p.change_7d ?? -1e9, age: (r) => r.days ?? -1, odds: (r) => r.odds, launch: (r) => r.launch, iv: (r) => r.implied, net: (r) => r.plan.net };
  function filtered(st) {
    const q = st.q.trim().toLowerCase(), min = Number(st.tvl) || 0, key = SORT[st.sort] || SORT.iv, sign = st.dir === 'asc' ? 1 : -1;
    return rows.filter(({ p, plan, ...r }) => (!st.v || plan.verdict === st.v) && (!st.tier || tier(r) === st.tier) && (!st.cat || p.category === st.cat) && (!st.chain || p.chains.includes(st.chain)) &&
      p.tvl_usd >= min && (!q || (p.name + ' ' + p.slug + ' ' + p.category + ' ' + p.chains.join(' ')).toLowerCase().includes(q)))
      .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) * sign || a.rank - b.rank);
  }
  const countBy = (fn) => { const m = new Map(); for (const r of rows) for (const k of [].concat(fn(r))) if (k) m.set(k, (m.get(k) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };

  const COLS = [['r', '# · range', 'l'], ['', 'Protocol', 'l'], ['tvl', 'TVL'], ['d7', '7d'], ['age', 'No-token age'], ['odds', 'Token odds'], ['launch', 'If it launches'], ['iv', 'Implied value · P25–P75'], ['net', 'Verdict · net of costs', 'l'], ['', 'Farm plan', 'l']];
  function boardView(st, list) {
    const seg = (key, opts) => `<div class="seg">${opts.map(([v, l, n]) => `<button data-k="${key}" data-v="${v}" class="${st[key] === v ? 'on' : ''}">${l}${n === undefined ? '' : `<b>${n}</b>`}</button>`).join('')}</div>`;
    const opt = (id, list2, label) => `<select id="${id}" class="${st[id] ? 'set' : ''}"><option value="">${label}</option>${list2.map(([k, n]) => `<option value="${esc(k)}" ${k === st[id] ? 'selected' : ''}>${esc(k)} (${n})</option>`).join('')}</select>`;
    const chips = [st.q && `Search “${esc(st.q)}”`, st.v && 'Verdict: ' + st.v, st.tier && 'Tier: ' + TIER[st.tier], st.cat && 'Category: ' + esc(st.cat), st.chain && 'Chain: ' + esc(st.chain), st.tvl && 'TVL ≥ ' + usd(+st.tvl), st.share && 'Drop share ' + pc(+st.share)].filter(Boolean);
    const head = COLS.map(([k, l, a]) => `<th class="${a || ''} ${st.sort === k ? 'sorted ' + st.dir : ''}" ${k ? `data-sort="${k}"` : ''}>${l}</th>`).join('');
    const body = list.map((r) => { const { p, plan } = r; return `<tr data-slug="${esc(p.slug)}"><td class="rk l">${r.rank}<small>${r.rankLo}–${r.rankHi}</small></td>
<td class="l"><div class="pn">${avatar(r)}<div><b>${esc(p.name)}${tags(r)}</b><small>${esc(p.category || 'Uncategorised')} · ${esc(plan.route)}${p.chains.length > 1 ? ' +' + (p.chains.length - 1) : ''}</small></div></div></td>
<td class="num">${usd(p.tvl_usd)}</td><td class="num ${cls(p.change_7d)}">${pct(p.change_7d)}</td><td class="num dim">${age(r.days)}</td>
<td><div class="odds"><span class="bar"><i style="width:${r.odds * 100}%"></i></span><b class="num">${pc(r.odds)}</b></div></td>
<td class="num dim">${usd(r.launch)}</td>
<td class="num"><b class="iv">${usd(r.implied)}</b><small class="rng">${usd(r.low)}–${usd(r.high)}</small></td>
<td class="l">${vd(plan.verdict)} <b class="num ${cls(plan.net)}">${usd(plan.net)}</b><small>${usd(plan.drop)} drop − ${usd(plan.cash + plan.capital)} costs</small></td>
<td class="l plan">${plan.label}<small>${usd(plan.size)} · ${plan.horizon} d · ${usd(plan.perHour)}/h</small></td></tr>`; }).join('') || '<tr><td colspan="10" class="empty">No protocol matches these filters.</td></tr>';
    const tvl = sum(list.map((r) => r.p.tvl_usd)), iv = sum(list.map((r) => r.implied));
    const summary = chips.length ? `<div class="fsum">${[['Protocols', `${list.length} of ${N}`], ['TVL', usd(tvl)], ['Implied value', usd(iv)], ['Median odds', pc(median(list.map((r) => r.odds)))], ['FARM · MARGINAL · SKIP', ['FARM', 'MARGINAL', 'SKIP'].map((v) => list.filter((r) => r.plan.verdict === v).length).join(' · ')], ['Net on all plans', usd(sum(list.map((r) => r.plan.net)))]].map(([l, v]) => `<div><label>${l}</label><b class="num">${v}</b></div>`).join('')}</div>` : '';
    return `${chips.length ? '' : `<div class="lead"><b>Implied value</b> = value if a token launches (fitted on ${V.comps.length} traded tokens) × token odds (the record of ${V.pop.length} peers). Each term passed two held-out tests, below; this page refits both and checks the result against board.json.</div>${ledger()}${evidence()}`}
<section class="card board"><div class="toolbar" id="toolbar">
<label class="search"><input id="q" type="search" placeholder="Search name, chain, category" value="${esc(st.q)}"></label>
${seg('v', [['', 'All', N], ['FARM', 'Farm', VERDICTS.FARM], ['MARGINAL', 'Marginal', VERDICTS.MARGINAL], ['SKIP', 'Skip', VERDICTS.SKIP]])}
${seg('tier', [['', 'All tiers'], ['wl', 'Watchlist'], ['off', 'Off-list'], ['early', 'Early']])}
${opt('cat', countBy((r) => r.p.category), 'All categories')}${opt('chain', countBy((r) => r.p.chains).slice(0, 30), 'All chains')}
<select id="tvl" class="${st.tvl ? 'set' : ''}">${[['', 'Any TVL'], ['10000000', 'TVL ≥ $10M'], ['50000000', 'TVL ≥ $50M'], ['250000000', 'TVL ≥ $250M']].map(([v, l]) => `<option value="${v}" ${st.tvl === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
<select id="share" class="${st.share ? 'set' : ''}">${[['', 'Drop share 10%'], ['0.05', 'Drop share 5%'], ['0.15', 'Drop share 15%'], ['0.2', 'Drop share 20%']].map(([v, l]) => `<option value="${v}" ${st.share === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
<span class="count"><b>${list.length}</b> of ${N} rows · ${usd(tvl)} TVL · ${usd(iv)} implied${chips.length ? ' <button id="reset">Reset</button>' : ''}</span></div>
${chips.length ? `<div class="active"><label>Filters</label>${chips.map((c) => `<span>${c}</span>`).join('')}</div>${summary}` : ''}
<table class="grid"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></section>`;
  }

  // ---------- detail ----------
  // The size curve the value fit found, its held-out P25–P75 band, every traded comp, and this protocol on it.
  function curve(r) {
    const W = 460, H = 200, L = 40, B = 22, T = 8, Rt = 10, xs = V.comps.map((f) => f.lt).concat(r.lt), x0 = Math.min(...xs), x1 = Math.max(...xs);
    const X = (v) => L + ((v - x0) / (x1 - x0)) * (W - L - Rt), Y = (v) => T + ((3 - Math.max(-5, Math.min(3, v))) / 8) * (H - T - B);
    const line = (d) => Array.from({ length: 21 }, (_, i) => x0 + ((x1 - x0) * i) / 20).map((v) => X(v).toFixed(1) + ',' + Y(V.vm.predict(Object.assign({}, r, { lt: v })) + d).toFixed(1));
    let g = `<polygon class="band" points="${line(V.vm.q[1]).concat(line(V.vm.q[2]).reverse()).join(' ')}"/><polyline class="fit" points="${line(0).join(' ')}"/>`;
    for (const m of [0.01, 0.1, 1, 10]) g += `<line class="gl" x1="${L}" x2="${W - Rt}" y1="${Y(Math.log(m))}" y2="${Y(Math.log(m))}"/><text x="${L - 4}" y="${Y(Math.log(m)) + 3}" text-anchor="end">${m}×</text>`;
    for (const t of [1e7, 1e8, 1e9, 1e10]) { const v = Math.log(t / 1e8); if (v >= x0 && v <= x1) g += `<text x="${X(v)}" y="${H - 6}" text-anchor="middle">${usd(t)}</text>`; }
    g += V.comps.map((f) => `<circle class="cp" cx="${X(f.lt).toFixed(1)}" cy="${Y(f.y).toFixed(1)}" r="2.6"><title>${esc(f.name)} ${times(Math.exp(f.y))}</title></circle>`).join('');
    g += `<path class="me" d="M${X(r.lt)} ${Y(r.yhat) - 7}l7 7-7 7-7-7z"/><text class="mt" x="${X(r.lt) + (r.lt > (x0 + x1) / 2 ? -10 : 10)}" y="${Y(r.yhat) - 9}" text-anchor="${r.lt > (x0 + x1) / 2 ? 'end' : 'start'}">${esc(r.p.name)} ${times(Math.exp(r.yhat))}</text>`;
    return `<svg class="vc" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Fitted size curve against traded comps">${g}</svg>`;
  }

  const ODDS_INPUT = { base: (x) => 'all peers', age: (x) => x.toFixed(1) + ' yr listed', size: (x) => usd(Math.exp(x) * 1e8) + ' TVL', sector: (x) => pc(1 / (1 + Math.exp(-x))) + ' of sector', category: (x) => pc(1 / (1 + Math.exp(-x))) + ' of category', growth: (x) => pct(x * 100) + ' 7d', chains: (x) => Math.round(Math.exp(x)) + ' chains' };
  function detailView(r) {
    const { p, plan } = r, prev = rows[r.rank - 2], next = rows[r.rank];
    let run = p.tvl_usd;
    const build = [['TVL', 'DefiLlama, ' + S.as_of, null, run]].concat(V.vm.parts(r).map(([l, c]) => [l === 'base' ? '× multiple at $100M TVL' : '× ' + l, l === 'base' ? `fitted on ${V.comps.length} traded tokens` : l.includes('size') ? `${usd(p.tvl_usd)} vs $100M` : '', Math.exp(c), (run *= Math.exp(c))]));
    build.push(['= If a token launches', `P25–P75 ${usd(r.low / r.odds)}–${usd(r.high / r.odds)}`, null, r.launch], ['× Token odds', 'share of peers like it that record a token', r.odds, r.implied]);
    const vals = build.map((b) => b[3]), lo = Math.log(Math.min(...vals) / 2), span = Math.log(Math.max(...vals)) - lo; // log-scale bars
    let z = 0;
    const odds = V.om.parts(r).map(([k, l, x, c]) => `<tr><td>${k === 'base' ? 'Base rate' : '+ ' + esc(l)}</td><td class="dim">${ODDS_INPUT[k](x)}</td><td class="num ${cls(Math.round(c * 100))}">${(c >= 0.005 ? '+' : c <= -0.005 ? '−' : '') + Math.abs(c).toFixed(2)}</td><td><span class="bar sm"><i style="width:${(1 / (1 + Math.exp(-(z += c)))) * 100}%"></i></span> ${pc(1 / (1 + Math.exp(-z)))}</td></tr>`).join('');
    const near = V.comps.slice().sort((a, b) => Math.abs(a.lt - r.lt) - Math.abs(b.lt - r.lt)).slice(0, 5);
    const bucket = V.ageTable.findIndex(([a, zz]) => r.age >= a && r.age < zz);
    const cell = (l, v, c) => `<div><label>${l}</label><b class="${c || ''}">${v}</b></div>`;
    return `<div class="detail">
<div class="crumbs"><a href="${lastBoard}">← Board</a><span>/</span><a href="#/?cat=${encodeURIComponent(p.category || '')}">${esc(p.category || 'Uncategorised')}</a><span>/</span><b>${esc(p.name)}</b>
<span class="nav">${prev ? `<a class="btn" href="#/p/${encodeURIComponent(prev.p.slug)}">‹ #${prev.rank} ${esc(prev.p.name)}</a>` : ''}${next ? `<a class="btn" href="#/p/${encodeURIComponent(next.p.slug)}">#${next.rank} ${esc(next.p.name)} ›</a>` : ''}</span></div>
<section class="hero"><div class="card"><div class="id">${avatar(r)}<div><h1>${esc(p.name)}</h1><div class="badges"><span class="pill am">#${r.rank} of ${N} · range ${r.rankLo}–${r.rankHi}</span>${tags(r)}<span class="pill">${esc(p.category || 'Uncategorised')} · ${R.sectorOf(p.category)} sector</span><span class="pill">records no token</span><span class="faint">listed ${esc(p.listed_at || 'n/a')}</span></div></div></div>
<p class="lede">${esc(p.name)} holds <b>${usd(p.tvl_usd)}</b> on ${p.chains.length} chain${p.chains.length > 1 ? 's' : ''}, <span class="${cls(p.change_7d)}">${pct(p.change_7d)}</span> on the week, ${r.days === null ? 'listing date unknown' : 'listed ' + age(r.days) + ' with no token'}. Traded tokens of its size price at <b>${times(Math.exp(r.yhat))}</b> TVL, so a token would be worth <b>${usd(r.launch)}</b> if it launched; <b>${pc(r.odds)}</b> of peers like it record one, which puts the implied value at <b class="am">${usd(r.implied)}</b>.</p>
<div class="chains">${p.chains.slice(0, 14).map((c) => `<span class="${c === plan.route ? 'rt' : ''}">${esc(c)}${c === plan.route ? ' · route' : ''}</span>`).join('')}${p.chains.length > 14 ? `<span>+${p.chains.length - 14}</span>` : ''}</div></div>
<div class="valuebox"><label>Implied token value</label><div class="big">${usd(r.implied)}</div><div class="eq">= ${usd(r.launch)} if it launches × ${pc(r.odds)} odds</div>
<div class="rangebar"><span class="f"></span><span class="m" style="left:${(Math.log(r.implied / r.low) / Math.log(r.high / r.low)) * 100}%"></span></div><div class="lbl"><span>P25 ${usd(r.low)}</span><span>P75 ${usd(r.high)}</span></div>
<div class="vrow">${vd(plan.verdict)}<b class="num ${cls(plan.net)}">${usd(plan.net)} net</b><span class="faint">on ${usd(plan.size)} over ${plan.horizon} days</span></div></div></section>
<section class="cols"><div class="stack">
<div class="card"><h3>Value build-up <small>launch = TVL × fitted multiple; implied = launch × odds</small></h3><table class="build">${build.map(([l, why, f, v]) => `<tr${l[0] === '=' ? ' class="sub"' : ''}><td>${l}</td><td>${why}</td><td class="num">${f === null ? '' : f < 1 && l.includes('odds') ? pc(f) : times(f)}</td><td><div class="wf"><i style="width:${((Math.log(v) - lo) / span) * 100}%"></i></div></td><td class="num">${usd(v)}</td></tr>`).join('')}<tr class="tot"><td>Implied value</td><td>rank #${r.rank} · P25 ${usd(r.low)} · P75 ${usd(r.high)}</td><td></td><td></td><td class="num">${usd(r.implied)}</td></tr></table></div>
<div class="card"><h3>Value against comps <small>${V.comps.length} traded tokens, fitted curve and its held-out P25–P75 band</small></h3>${curve(r)}
<table class="mini"><tr><th>Nearest tokens by size</th><th>TVL</th><th>Mcap</th><th>Actual</th><th>Model</th></tr>${near.map((f) => `<tr><td>${esc(f.name)} <span class="faint">${esc(f.sym)}${f.n > 1 ? ` · ${f.n} records` : ''}</span></td><td class="num">${usd(f.tvl)}</td><td class="num">${usd(f.mcap)}</td><td class="num">${times(Math.exp(f.y))}</td><td class="num dim">${times(Math.exp(V.vm.predict(f)))}</td></tr>`).join('')}</table></div>
</div><div class="stack">
<div class="card"><h3>Token odds <small>logistic fit on ${V.pop.length} peers, terms that passed both tests</small></h3><table class="mini od"><tr><th>Term</th><th>This protocol</th><th>Log-odds</th><th>Running odds</th></tr>${odds}</table>
<table class="mini"><tr><th>Years listed</th><th>Peers</th><th>Record a token</th></tr>${V.ageTable.map(([a, zz, n, s], i) => `<tr class="${i === bucket ? 'me' : ''}"><td>${zz > 9 ? a + '+' : a + '–' + zz}${i === bucket ? ' · this one' : ''}</td><td class="num">${n}</td><td class="num">${pc(s)}</td></tr>`).join('')}</table></div>
<div class="card"><h3>Farm verdict · ${plan.label} ${vd(plan.verdict)}</h3>
<div class="planhead">${cell('Expected drop', usd(plan.drop), 'pos')}${cell('Gas + fees', usd(-plan.cash))}${cell(`Capital time (${pc(plan.carry)} of T-bill)`, usd(-plan.capital))}${cell('Net · per hour', `${usd(plan.net)} · ${usd(plan.perHour)}/h`, cls(plan.net))}</div>
<ol class="steps">${plan.steps.map((s) => `<li><p><span class="k">${s.kind}</span>${esc(s.text)}</p><div class="meta2"><span class="c">${esc(s.cost)}</span><span class="t">${esc(s.time)}</span><span class="r ${s.risk}">${s.risk} risk</span></div></li>`).join('')}</ol>
<p class="note">FARM: net beats $${R.FARM.hourly} for each of ${plan.hours.toFixed(1)} hours of work; MARGINAL: above zero; SKIP: costs exceed the drop.</p></div>
</div></section></div>`;
  }

  // ---------- render and events ----------
  function render() {
    const { slug, st } = parse();
    if (slug && bySlug.has(slug)) { view.innerHTML = detailView(bySlug.get(slug)); document.title = bySlug.get(slug).p.name + ' · Launch Radar'; return; }
    lastBoard = boardHash(st);
    plan(+st.share || R.MODEL.share);
    tiles();
    view.innerHTML = boardView(st, filtered(st));
    const go = (patch) => { location.hash = boardHash(Object.assign({}, st, patch)); };
    const q = document.getElementById('q');
    let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { go({ q: q.value }); }, 250); });
    if (st.q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
    for (const id of ['cat', 'chain', 'tvl', 'share']) document.getElementById(id).addEventListener('change', (e) => go({ [id]: e.target.value }));
    view.querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => go({ [b.dataset.k]: b.dataset.v }); });
    view.querySelectorAll('th[data-sort]').forEach((th) => { th.onclick = () => go({ sort: th.dataset.sort, dir: st.sort === th.dataset.sort && st.dir === 'desc' ? 'asc' : 'desc' }); });
    const reset = document.getElementById('reset');
    if (reset) reset.onclick = () => { location.hash = '#/'; };
    view.querySelector('tbody').onclick = (e) => { const tr = e.target.closest('tr[data-slug]'); if (tr) location.hash = '#/p/' + encodeURIComponent(tr.dataset.slug); };
  }
  document.getElementById('meta').innerHTML = `<span class="chip"><i></i>Snapshot ${esc(S.as_of)}</span><span class="chip">DefiLlama · ${S.protocols.length} protocols</span><span class="chip">Model ${R.MODEL.version}, refitted in this page</span>`;
  document.getElementById('foot').innerHTML = `<span>${esc(S.source)}</span><span>Implied value is this radar's estimate from the snapshot's record, not a forecast that a token launches.</span>`;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && parse().slug) location.hash = lastBoard; });
  window.addEventListener('hashchange', () => { render(); if (parse().slug) scrollTo(0, 0); });
  plan(R.MODEL.share);
  tiles();
  render();
})();
