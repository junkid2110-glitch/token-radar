// Launch Radar page: refits model.js & farm.js on ../data.js, verifies board.json, renders board & detail.
(function () {
  'use strict';
  const S = window.SNAPSHOT, R = window.Radar, $ = (id) => document.getElementById(id), view = $('view');
  if (!S || !R) { view.innerHTML = '<div class="empty">No snapshot: run <code>node main.ts</code>.</div>'; return; }
  const V = R.valueBoard(S), rows = V.rows, N = rows.length, bySlug = new Map(rows.map((r) => [r.p.slug, r]));
  const VERDICTS = { FARM: 0, MARGINAL: 0, SKIP: 0 }, ctrl = { size: 0, share: R.MODEL.share, horizon: 0 };
  let expandedSlug = '', lastBoard = '#/';

  function recomputePlans() {
    Object.assign(VERDICTS, { FARM: 0, MARGINAL: 0, SKIP: 0 });
    for (const r of rows) { r.plan = R.planFor(r, ctrl.share, ctrl.size || undefined, ctrl.horizon || undefined, S.as_of); VERDICTS[r.plan.verdict]++; }
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const usd = R.usd, pct = (x) => (x === null ? '—' : (x > 0 ? '+' : '') + x.toFixed(1) + '%'), pc = (x) => Math.round(x * 100) + '%';
  const times = (x) => '×' + x.toFixed(x < 0.1 ? 3 : 2), cls = (x) => (!x ? 'dim' : x > 0 ? 'pos' : 'neg');
  const age = (d) => (d === null ? '—' : d < 365 ? d + ' d' : (d / 365.25).toFixed(1) + ' yr');
  const sum = (xs) => xs.reduce((a, b) => a + b, 0), median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
  const hue = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
  const avatar = (r) => `<span class="av" style="background:hsl(${hue(r.p.slug)} 68% 87%);color:hsl(${hue(r.p.slug)} 58% 28%)">${esc(r.p.name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase())}</span>`;
  const tier = (r) => (r.watch ? 'wl' : r.group.includes('off-list') ? 'off' : 'early');
  const TIER = { wl: 'Watchlist', off: 'Off-list', early: 'Early' };
  const tags = (r) => `<span class="tag ${tier(r)}">${TIER[tier(r)]}</span>`, vd = (v) => `<span class="vd ${v}">${v}</span>`, fnTag = (n) => `<code class="fn">${n}</code>`;
  const td = (v, c = 'num') => `<td class="${c}">${v}</td>`, cell = (l, v, c = '') => `<div><label>${l}</label><b class="${c}">${v}</b></div>`;
  const compRow = (f) => `<tr>${td(`${esc(f.name)} <span class="faint">${esc(f.sym)}${f.n > 1 ? ` · ${f.n}r` : ''}</span>`, 'l')}${td(usd(f.tvl))}${td(usd(f.mcap))}${td(times(Math.exp(f.y)))}${td(times(Math.exp(V.vm.predict(f))), 'num dim')}</tr>`;
  const atTvl = (t) => Math.exp(V.vm.predict(Object.assign({}, V.comps[0], { lt: Math.log(t / 1e8), wlt: Math.log(t / 1e8) })));

  const renderKpis = () => {
    const [vb, vk, ob, ok] = [V.value.base, V.value.best, V.odds.base, V.odds.best], h = V.honesty, wl = rows.filter((r) => r.watch).length;
    $('kpis').innerHTML = [
      ['Held-out miss vs flat', `${times(vk[1])} <em>vs ${times(vb[1])}</em>`, `walk-fwd; LOO ${times(vk[0])} vs ${times(vb[0])}`],
      ['Range honesty', `${pc(h[0])} · ${pc(h[1])}`, 'P25–P75 · P10–P90 (50% · 80%)'],
      ['Token odds Brier', `${ok[1].toFixed(3)} <em>vs ${ob[1].toFixed(3)}</em>`, `walk-fwd; 10-fold ${ok[0].toFixed(3)} vs ${ob[0].toFixed(3)}`],
      ['Terms kept (2 tests)', `${V.value.kept.length}/${V.value.steps.length - 1} · ${V.odds.kept.length}/${V.odds.steps.length - 1}`, '100% applied kept; control dropped'],
      ['Worth farming net', `${VERDICTS.FARM} <em>of ${N}</em>`, `${VERDICTS.MARGINAL} marginal · ${VERDICTS.SKIP} skip ($${R.FARM.hourly}/h)`, 'accent'],
      ['Watchlist ranked', `${wl}<em>/${S.watchlist.length}</em>`, `+ ${N - wl} pre-token below floor`],
    ].map(([l, v, s, c]) => `<div class="kpi ${c || ''}"><label>${l}</label><div class="v">${v}</div><div class="s">${s}</div></div>`).join('');
  };

  const renderChecks = () => R.verifyBoard(S, V, window.BOARD_CHECK).map(([ok, t]) => `<span class="chk ${ok ? '' : 'bad'}">${ok ? '✓' : '✗'} ${esc(t)}</span>`).join('');
  const LORD = ['watchlist', 'off-list', 'early', 'priced comp', 'pooled', 'custody', 'no market cap', 'Left'];
  const LCOL = ['#6847d6', '#2463d8', '#c26a00', '#0b8f63', '#5fb898', '#a7d9c6', '#b4bcc8', '#7d8797', '#9aa3b1', '#c9cfd8', '#dde1e7'];
  const renderLedger = () => {
    const ord = (g) => LORD.findIndex((k) => g.includes(k)), groups = [...V.ledger].sort((a, b) => ord(a[0]) - ord(b[0]) || b[1] - a[1]), total = S.protocols.length;
    return `<div class="card"><h3><span>Protocol accounting ${fnTag('verifyBoard()')}</span><small>all ${total} snapshot protocols, each in one group</small></h3><div class="ledger">${groups.map(([g, n], i) => `<i style="width:${(n / total) * 100}%;background:${LCOL[i]}" title="${esc(g)}: ${n}"></i>`).join('')}</div><div class="legend">${groups.map(([g, n], i) => `<span><i style="background:${LCOL[i]}"></i>${esc(g)} <b>${n}</b></span>`).join('')}</div><div class="checks">${renderChecks()}</div></div>`;
  };

  const renderLadder = (L, base, head, fmt) => `<table class="ev"><tr><th>Term</th>${head.map((h) => `<th>${h}</th>`).join('')}<th>Sign</th><th>Status</th></tr>${L.steps.map((s, i) => `<tr class="${s.ok ? 'kept' : ''}"><td>${i ? '+ ' + esc(s.label) : base}</td>${s.s.map((x) => td(fmt(x))).join('')}${td(s.sign == null ? (s.carry ? '0-p' : '') : pc(s.sign))}${td(!i ? 'base' : s.ok ? 'kept' : s.why || 'dropped', s.ok ? 'pos' : i ? 'dim' : 'faint')}</tr>`).join('')}</table>`;

  const renderEvidence = () => `<div class="card"><h3><span>Out-of-sample evidence ${fnTag('valueBoard()')}</span><small>kept only when BOTH held-out tests improve &gt;1% (sign ≥${pc(R.MODEL.holds)}); every applied term is kept</small></h3><div class="evgrid"><div><h4>Value if launch · ${V.comps.length} comps</h4>${renderLadder(V.value, 'flat mcap/TVL', ['LOO', 'Walk-fwd'], times)}<p class="note">Fit: ${times(atTvl(1e8))} at $100M, ${times(atTvl(1e9))} at $1B. Winsorised per fold; week-on TVL passes both tests.</p></div><div><h4>Token odds · Brier (${V.pop.length} peers)</h4>${renderLadder(V.odds, 'base rate', ['10-fold', 'Walk-fwd'], (x) => x.toFixed(3))}<p class="note">7d growth stays out of odds (post-launch outflows); enters value via kept week-on carry.</p></div><div><h4>Age record</h4><table class="ev"><tr><th>Years</th><th>Peers</th><th>Token</th></tr>${V.ageTable.map(([a, z, n, s]) => `<tr><td>${z > 9 ? a + '+' : a + '–' + z}</td>${td(n)}<td><span class="bar sm"><i style="width:${s * 100}%"></i></span> ${pc(s)}</td></tr>`).join('')}</table><p class="note">${fnTag('impliedValue()')} = ${fnTag('valueIfLaunch()')} × ${fnTag('tokenOdds()')}. Names no protocol; traded tokens on own tab.</p></div></div></div>`;

  const DEF = { tab: '', q: '', v: '', tier: '', cat: '', chain: '', tvl: '', sort: 'iv', dir: 'desc', open: '' };
  function parseHash() {
    const [path, qs] = (location.hash.replace(/^#/, '') || '/').split('?'), st = Object.assign({}, DEF), m = path.match(/^\/p\/(.+)$/);
    new URLSearchParams(qs || '').forEach((v, k) => { if (k in st) st[k] = v; });
    return { slug: m && decodeURIComponent(m[1]), st };
  }
  const boardHash = (st) => { const p = new URLSearchParams(); for (const k in DEF) if (st[k] !== DEF[k]) p.set(k, st[k]); return '#/' + (p.toString() ? '?' + p : ''); };
  const SORT = { r: (r) => r.rank, tvl: (r) => r.p.tvl_usd, d7: (r) => r.p.change_7d ?? -1e9, age: (r) => r.days ?? -1, odds: (r) => r.odds, launch: (r) => r.launch, iv: (r) => r.implied, net: (r) => r.plan.net, pph: (r) => r.plan.perHour };

  function filterBoard(st) {
    const q = st.q.trim().toLowerCase(), min = Number(st.tvl) || 0, key = SORT[st.sort] || SORT.iv, sign = st.dir === 'asc' ? 1 : -1;
    return rows.filter((r) => {
      const { p, plan } = r;
      return (!st.v || plan.verdict === st.v) && (!st.tier || tier(r) === st.tier) && (!st.cat || p.category === st.cat) && (!st.chain || p.chains.includes(st.chain)) && p.tvl_usd >= min && (!q || (p.name + ' ' + p.slug + ' ' + (p.category || '') + ' ' + p.chains.join(' ')).toLowerCase().includes(q));
    }).sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) * sign || a.rank - b.rank);
  }
  const countBy = (fn) => { const m = new Map(); for (const r of rows) for (const k of [].concat(fn(r))) if (k) m.set(k, (m.get(k) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };

  function exportBoard(list, fmt) {
    const hdr = ['rank', 'slug', 'name', 'category', 'route', 'tvl_usd', 'change_7d', 'days_no_token', 'implied_usd', 'verdict', 'net_usd', 'net_per_hour', 'deposit', 'horizon_days'];
    const pick = (r) => [r.rank, r.p.slug, r.p.name, r.p.category || '', r.plan.route, r.p.tvl_usd, r.p.change_7d ?? '', r.days ?? '', r.implied, r.plan.verdict, Math.round(r.plan.net), Math.round(r.plan.perHour), r.plan.size, r.plan.horizon];
    const out = fmt === 'json' ? JSON.stringify(list.map((r) => Object.fromEntries(hdr.map((k, i) => [k, pick(r)[i]]))), null, 2) : [hdr.join(',')].concat(list.map((r) => pick(r).map((x) => (typeof x === 'string' && x.includes(',') ? `"${x.replace(/"/g, '""')}"` : x)).join(','))).join('\n');
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([out], { type: fmt === 'json' ? 'application/json' : 'text/csv' })), download: `launch-radar-${S.as_of}.${fmt}` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 500);
  }

  function renderPlanControls(pre) {
    const opt = (arr, cur) => arr.map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`).join('');
    return `<div class="pctrl"><label>Deposit <select id="${pre}sz">${opt([[0, 'Plan size'], [2500, '$2.5k'], [10000, '$10k'], [25000, '$25k']], ctrl.size)}</select></label><label>Drop <input id="${pre}sh" type="range" min="5" max="20" step="1" value="${Math.round(ctrl.share * 100)}"><b class="num">${pc(ctrl.share)}</b></label><label>Horizon <select id="${pre}hz">${opt([[0, 'Plan'], [30, '30d'], [60, '60d'], [90, '90d'], [180, '180d']], ctrl.horizon)}</select></label></div>`;
  }
  function bindPlanControls(pre, fn) {
    const go = () => { recomputePlans(); renderKpis(); fn(); };
    if ($(pre + 'sz')) $(pre + 'sz').onchange = (e) => { ctrl.size = +e.target.value; go(); };
    if ($(pre + 'sh')) $(pre + 'sh').oninput = (e) => { ctrl.share = +e.target.value / 100; go(); };
    if ($(pre + 'hz')) $(pre + 'hz').onchange = (e) => { ctrl.horizon = +e.target.value; go(); };
  }

  const renderStepTable = (plan) => `<table class="mini stbl"><thead><tr><th>When</th><th class="l">Step · ${esc(plan.label)} on ${esc(plan.route)}</th><th>Cost</th><th>Time</th><th>Risk</th><th>Run net</th></tr></thead><tbody>${plan.steps.map((s) => `<tr>${td(`<b>${esc(s.day)}</b>${s.dt ? `<small>${esc(s.dt)}</small>` : ''}`, 'num when')}${td(`<span class="k">${esc(s.kind)}</span>${esc(s.text)}`, 'l')}${td(esc(s.cost))}${td(esc(s.time), 'num dim')}${td(`<span class="r ${s.risk}">${s.risk}</span>`, '')}${td(usd(s.runNet), 'num ' + cls(s.runNet))}</tr>`).join('')}<tr class="tot"><td colspan="2" class="l">Budget: ${plan.steps.length} steps · ${plan.horizon}d on ${usd(plan.size)} (${plan.hours.toFixed(1)}h) · 4% T-bill ${usd(plan.tbillFull)}</td>${td(usd(plan.cash + plan.capital))}${td(plan.hours.toFixed(1) + 'h')}${td(vd(plan.verdict), '')}${td(usd(plan.net), 'num ' + cls(plan.net))}</tr></tbody></table>`;

  const COLS = [['r', '# · range', 'l'], ['', 'Protocol', 'l'], ['tvl', 'TVL'], ['d7', '7d'], ['age', 'No token'], ['launch', 'If launch'], ['odds', 'Odds'], ['iv', 'Implied · P25–P75'], ['net', 'Verdict · net', 'l'], ['pph', 'Plan · $/h', 'l']];
  const GROUP = `<tr class="grp"><th colspan="2"></th><th colspan="3">Snapshot's three figures</th><th colspan="3">implied = valueIfLaunch(TVL week on) × tokenOdds(age)</th><th colspan="2">planFor() · ${S.as_of}</th></tr>`;

  function renderBoard(st, list) {
    const seg = (k, opts) => `<div class="seg">${opts.map(([v, l, n]) => `<button data-k="${k}" data-v="${v}" class="${st[k] === v ? 'on' : ''}">${l}${n === undefined ? '' : `<b>${n}</b>`}</button>`).join('')}</div>`;
    const sel = (id, o) => `<select id="${id}" class="${st[id] ? 'set' : ''}">${o.map(([v, l]) => `<option value="${esc(v)}" ${st[id] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    const opt = (id, o, lbl) => sel(id, [['', lbl]].concat(o.map(([k, n]) => [k, `${k} (${n})`])));
    const chips = [st.q && `Search “${esc(st.q)}”`, st.v && 'Verdict: ' + st.v, st.tier && 'Tier: ' + TIER[st.tier], st.cat && 'Category: ' + esc(st.cat), st.chain && 'Chain: ' + esc(st.chain), st.tvl && 'TVL ≥ ' + usd(+st.tvl)].filter(Boolean);
    const head = COLS.map(([k, l, a]) => `<th class="${a || ''} ${st.sort === k ? 'sorted ' + st.dir : ''}" ${k ? `data-sort="${k}"` : ''}>${l}</th>`).join('');
    const body = list.map((r) => {
      const { p, plan } = r, open = (st.open || expandedSlug) === p.slug;
      return `<tr data-slug="${esc(p.slug)}" class="${open ? 'open' : ''}">${td(`${r.rank}<small>${r.rankLo}–${r.rankHi}</small>`, 'rk l')}${td(`<div class="pn">${avatar(r)}<div><b>${esc(p.name)}${tags(r)}</b><small>${esc(p.category || 'Uncategorised')} · ${esc(plan.route)}${p.chains.length > 1 ? ' +' + (p.chains.length - 1) : ''}</small></div></div>`, 'l')}${td(usd(p.tvl_usd))}${td(pct(p.change_7d), 'num ' + cls(p.change_7d))}${td(age(r.days))}${td(usd(r.launch), 'num dim')}<td><div class="odds"><span class="bar"><i style="width:${r.odds * 100}%"></i></span><b class="num">${pc(r.odds)}</b></div></td>${td(`<b class="iv">${usd(r.implied)}</b><small class="rng">${usd(r.low)}–${usd(r.high)}</small>`)}${td(`${vd(plan.verdict)} <b class="num ${cls(plan.net)}">${usd(plan.net)}</b><small>${plan.net > 0 ? `${usd(plan.drop)} − ${usd(plan.cash + plan.capital)} cost` : `breaks even >${(plan.even * 100).toFixed(0)}%`}</small>`, 'l')}${td(`<div class="prow"><span>${esc(plan.label)}<small>${usd(plan.size)} · ${plan.horizon}d · <b class="${cls(plan.perHour)}">${usd(plan.perHour)}/h</b></small></span><button class="exp" data-exp="${esc(p.slug)}" title="Expand dated plan">${open ? '▴' : '▾'}</button></div>`, 'l plan')}</tr>` + (open ? `<tr class="inplan"><td colspan="10">${renderStepTable(plan)}</td></tr>` : '');
    }).join('') || '<tr><td colspan="10" class="empty">No protocol matches these filters.</td></tr>';
    const tabs = `<div class="tabs">${[['', 'No token yet', N], ['t', 'Token trades', V.comps.length]].map(([v, l, n]) => `<button data-k="tab" data-v="${v}" class="${st.tab === v ? 'on' : ''}">${l} <b>${n}</b></button>`).join('')}${renderPlanControls('b_')}<span class="exbtns"><button class="btn sm" id="expCsv">CSV</button><button class="btn sm" id="expJson">JSON</button></span></div>`;
    return `${chips.length ? '' : renderLedger() + renderEvidence()}<section class="card board">${tabs}${st.tab ? `<table class="grid"><thead><tr><th class="l">Token · symbol</th><th>TVL (pooled)</th><th>Market cap</th><th>Mcap / TVL</th><th>Model at size</th></tr></thead><tbody>${V.comps.slice().sort((a, b) => b.mcap - a.mcap).map(compRow).join('')}</tbody></table></section>` : `<div class="toolbar" id="toolbar"><label class="search"><input id="q" type="search" placeholder="Search name, chain, category" value="${esc(st.q)}"></label>${seg('v', [['', 'All', N], ['FARM', 'Farm', VERDICTS.FARM], ['MARGINAL', 'Marginal', VERDICTS.MARGINAL], ['SKIP', 'Skip', VERDICTS.SKIP]])}${seg('tier', [['', 'All'], ['wl', 'Watchlist'], ['off', 'Off-list'], ['early', 'Early']])}${opt('cat', countBy((r) => r.p.category), 'All categories')}${opt('chain', countBy((r) => r.p.chains).slice(0, 30), 'All chains')}${sel('tvl', [['', 'Any TVL'], ['10000000', 'TVL ≥ $10M'], ['50000000', 'TVL ≥ $50M'], ['250000000', 'TVL ≥ $250M']])}<span class="count"><b>${list.length}</b>/${N} · ${usd(sum(list.map((r) => r.p.tvl_usd)))} TVL · ${usd(sum(list.map((r) => r.implied)))} implied${chips.length ? ' <button id="reset">Reset</button>' : ''}</span></div>${chips.length ? `<div class="active"><label>Active filters</label>${chips.map((c) => `<span>${c}</span>`).join('')}</div>` : ''}<table class="grid"><thead>${GROUP}<tr>${head}</tr></thead><tbody>${body}</tbody></table></section>`}`;
  }

  function renderCurve(r) {
    const W = 440, H = 175, L = 38, B = 20, T = 8, Rt = 10, xs = V.comps.map((f) => f.wlt).concat(r.wlt), x0 = Math.min(...xs), x1 = Math.max(...xs);
    const X = (v) => L + ((v - x0) / (x1 - x0)) * (W - L - Rt), Y = (v) => T + ((3 - Math.max(-5, Math.min(3, v))) / 8) * (H - T - B);
    const line = (d) => Array.from({ length: 21 }, (_, i) => x0 + ((x1 - x0) * i) / 20).map((v) => X(v).toFixed(1) + ',' + Y(V.vm.predict(Object.assign({}, r, { lt: v, wlt: v })) + d).toFixed(1));
    let g = `<polygon class="band" points="${line(V.vm.q[1]).concat(line(V.vm.q[2]).reverse()).join(' ')}"/><polyline class="fit" points="${line(0).join(' ')}"/>`;
    for (const m of [0.01, 0.1, 1, 10]) g += `<line class="gl" x1="${L}" x2="${W - Rt}" y1="${Y(Math.log(m))}" y2="${Y(Math.log(m))}"/><text x="${L - 4}" y="${Y(Math.log(m)) + 3}" text-anchor="end">${m}×</text>`;
    for (const t of [1e7, 1e8, 1e9, 1e10]) { const v = Math.log(t / 1e8); if (v >= x0 && v <= x1) g += `<text x="${X(v)}" y="${H - 5}" text-anchor="middle">${usd(t)}</text>`; }
    g += V.comps.map((f) => `<circle class="cp" cx="${X(f.wlt).toFixed(1)}" cy="${Y(f.yw1).toFixed(1)}" r="2.5"><title>${esc(f.name)} ${times(Math.exp(f.yw1))}</title></circle>`).join('');
    g += `<path class="me" d="M${X(r.wlt)} ${Y(r.yhat) - 6}l6 6-6 6-6-6z"/><text class="mt" x="${X(r.wlt) + (r.wlt > (x0 + x1) / 2 ? -9 : 9)}" y="${Y(r.yhat) - 8}" text-anchor="${r.wlt > (x0 + x1) / 2 ? 'end' : 'start'}">${esc(r.p.name)} ${times(Math.exp(r.yhat))}</text>`;
    return `<svg class="vc" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Fitted size curve against traded comps">${g}</svg>`;
  }

  function renderDetail(r) {
    const { p, plan } = r, prev = rows[r.rank - 2], next = rows[r.rank], bu = V.buildUp(r), dv = bu.map((b, i) => (i ? b[3] - bu[i - 1][3] : 0)), top = Math.max(1, ...dv.map(Math.abs));
    const FIG = [['Start: $100M peer, flat wk', esc(p.category)], ['+ TVL (size curve, kept)', usd(p.tvl_usd)], ['+ 7d growth (week-on, kept)', `${pct(p.change_7d)} → ${usd(r.week)}`], ['+ Time no token (odds, kept)', r.days === null ? "peers' med" : age(r.days)]];
    const gm = (t) => median(V.pop.filter((f) => f.tok === t).map((f) => f.g * 100));
    const near = V.comps.slice().sort((a, b) => Math.abs(a.lt - r.lt) - Math.abs(b.lt - r.lt)).slice(0, 5);
    const sens = [['As recorded', p.tvl_usd, p.change_7d, r.days], ['TVL −30%', p.tvl_usd * 0.7, p.change_7d, r.days], ['7d growth 0%', p.tvl_usd, 0, r.days], ['7d growth +20%', p.tvl_usd, 20, r.days], ['+6m, no token', p.tvl_usd, p.change_7d, (r.days ?? 365) + 183]].map(([l, tvl, g7, d]) => {
      const lv = V.valueIfLaunch(tvl, g7, r), od = V.tokenOdds(d, r, R.weekOn(tvl, g7)), iv = lv * od;
      return `<tr>${td(l, 'l')}${td(usd(lv), 'num dim')}${td(pc(od))}${td(`<b>${usd(iv)}</b>`)}${td(times(iv / r.implied), 'num ' + cls(iv - r.implied))}</tr>`;
    }).join('');
    const SIZES = [2500, 10000, 25000], WEEKS = [4, 8, 12, 24];
    const pay = (h, z, hz, on) => { const x = R.planFor(r, h, z, hz, S.as_of); return td(usd(x.net), `num ${x.verdict}${on ? ' on' : ''}`); };
    return `<div class="detail"><div class="crumbs"><a href="${lastBoard}">← Board</a><span>/</span><a href="#/?cat=${encodeURIComponent(p.category || '')}">${esc(p.category || 'Uncategorised')}</a><span>/</span><b>${esc(p.name)}</b><span class="nav">${prev ? `<a class="btn" href="#/p/${encodeURIComponent(prev.p.slug)}">‹ #${prev.rank} ${esc(prev.p.name)}</a>` : ''}${next ? `<a class="btn" href="#/p/${encodeURIComponent(next.p.slug)}">#${next.rank} ${esc(next.p.name)} ›</a>` : ''}</span></div>
<section class="hero"><div class="card"><div class="id">${avatar(r)}<div><h1>${esc(p.name)}</h1><div class="badges"><span class="pill am">#${r.rank}/${N} · range ${r.rankLo}–${r.rankHi}</span>${tags(r)}<span class="pill">${esc(p.category || 'Uncategorised')} · ${R.sectorOf(p.category)}</span><span class="pill">records no token</span><span class="faint">listed ${esc(p.listed_at || 'n/a')}</span></div></div></div><div class="planhead mt8">${cell('TVL', usd(p.tvl_usd))}${cell('7-day growth', pct(p.change_7d), cls(p.change_7d))}${cell('No token for', r.days === null ? 'unknown' : age(r.days))}${cell('Cheapest route · chains', `${esc(plan.route)} (${plan.token}) · ${p.chains.length}`)}</div></div>
<div class="valuebox"><label>Implied token value ${fnTag('impliedValue()')}</label><div class="big">${usd(r.implied)}</div><div class="eq">= ${usd(r.launch)} if launch × ${pc(r.odds)} odds</div><div class="rangebar"><span class="f"></span><span class="m" style="left:${(Math.log(r.implied / r.low) / Math.log(r.high / r.low)) * 100}%"></span></div><div class="lbl"><span>P25 ${usd(r.low)}</span><span>P75 ${usd(r.high)}</span></div><div class="vrow">${vd(plan.verdict)}<b class="num ${cls(plan.net)}">${usd(plan.net)} net (${usd(plan.perHour)}/h)</b><span class="faint">${usd(plan.size)} · ${plan.horizon}d</span></div></div></section>
<div class="card"><h3><span>Implied value from the three figures ${fnTag('buildUp()')}</span><small>every term applied passed both held-out tests</small></h3><table class="mini bu"><tr><th>Figure</th><th>Snapshot</th><th>If launch</th><th>Odds</th><th>Implied</th><th colspan="2">Contribution</th></tr>${bu.map(([, v, o, iv], i) => `<tr><td>${FIG[i][0]}</td>${td(FIG[i][1])}${td(v ? usd(v) : '—')}${td(pc(o))}${td(i ? usd(iv) : '—')}<td>${i ? `<div class="wf"><i class="${dv[i] < 0 ? 'n' : ''}" style="width:${(Math.abs(dv[i]) / top) * 100}%"></i></div>` : ''}</td>${td(i ? (dv[i] >= 0 ? '+' : '') + usd(dv[i]) : '', 'num ' + cls(Math.round(dv[i])))}</tr>`).join('')}<tr class="tot"><td colspan="4">= Implied value · #${r.rank} · P25 ${usd(r.low)} · P75 ${usd(r.high)}</td>${td(usd(r.implied))}<td colspan="2"></td></tr></table><p class="note">Kept: ln(TVL) + week-on carry (${times(Math.exp(r.yhat))} at ${usd(r.week)}); odds from age, size, category. Growth stays out of odds (tokened ${pct(gm(1))} vs pre-token ${pct(gm(0))}).</p></div>
<section class="cols"><div class="colstack"><div class="card"><h3><span>Value against comps</span><small>${V.comps.length} traded tokens, P25–P75</small></h3>${renderCurve(r)}<table class="mini"><tr><th>Nearest tokens</th><th>TVL</th><th>Mcap</th><th>Actual</th><th>Model</th></tr>${near.map(compRow).join('')}</table></div><div class="card"><h3><span>What moves value ${fnTag('impliedValue()')}</span><small>recomputed on snapshot changes</small></h3><table class="mini"><tr><th>Scenario</th><th>Launch</th><th>Odds</th><th>Implied</th><th>vs Now</th></tr>${sens}</table></div></div>
<div class="card"><h3><span>Dated farm plan · ${esc(plan.label)} ${fnTag('planFor()')}</span>${renderPlanControls('d_')}</h3><div class="planhead">${cell('Expected drop', usd(plan.drop), 'pos')}${cell('Gas + fees', usd(-plan.cash))}${cell(`Capital (${pc(plan.carry)} of ${usd(plan.tbillFull)} T-bill)`, usd(-plan.capital))}${cell('Net · $/hour', `${usd(plan.net)} · ${usd(plan.perHour)}/h`, cls(plan.net))}</div>${renderStepTable(plan)}<div class="sensgrid"><table class="mini pay"><tr><th>Share × deposit</th>${SIZES.map((z) => `<th>${usd(z)}</th>`).join('')}</tr>${[0.05, 0.1, 0.2].map((h) => `<tr><td>${pc(h)}</td>${SIZES.map((z) => pay(h, z, plan.horizon, Math.abs(h - ctrl.share) < 0.005 && z === plan.size)).join('')}</tr>`).join('')}</table><table class="mini pay"><tr><th>Weeks (${usd(plan.size)})</th>${WEEKS.map((w) => `<th>${w}w</th>`).join('')}</tr><tr><td>${pc(ctrl.share)} drop</td>${WEEKS.map((w) => pay(ctrl.share, plan.size, w * 7, Math.abs(w * 7 - plan.horizon) <= 4)).join('')}</tr><tr><td>$/hour</td>${WEEKS.map((w) => { const x = R.planFor(r, ctrl.share, plan.size, w * 7, S.as_of); return td(usd(x.perHour), 'num ' + cls(x.perHour)); }).join('')}</tr></table></div><p class="note">Breaks even at ${(plan.even * 100).toFixed(1)}% drop share; exit ${usd(plan.exitTvl)} TVL. 4% T-bill (${plan.horizon}d): ${usd(plan.tbillFull)}. FARM ≥ $${R.FARM.hourly}/h, MARGINAL &gt; $0, SKIP ≤ $0.</p></div></section></div>`;
  }

  function render() {
    const { slug, st } = parseHash();
    if (slug && bySlug.has(slug)) { const r = bySlug.get(slug); view.innerHTML = renderDetail(r); document.title = r.p.name + ' · Launch Radar'; bindPlanControls('d_', render); return; }
    lastBoard = boardHash(st); const list = filterBoard(st); view.innerHTML = renderBoard(st, list);
    document.title = 'Launch Radar · pre-token protocols ranked by implied value';
    const go = (p) => { location.hash = boardHash(Object.assign({}, st, p)); };
    view.querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => go({ [b.dataset.k]: b.dataset.v }); });
    bindPlanControls('b_', render);
    if ($('expCsv')) $('expCsv').onclick = () => exportBoard(list, 'csv');
    if ($('expJson')) $('expJson').onclick = () => exportBoard(list, 'json');
    if (st.tab) return;
    const q = $('q'); let t;
    q.oninput = () => { clearTimeout(t); t = setTimeout(() => go({ q: q.value }), 220); };
    if (st.q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
    for (const id of ['cat', 'chain', 'tvl']) $(id).onchange = (e) => go({ [id]: e.target.value });
    view.querySelectorAll('th[data-sort]').forEach((th) => { th.onclick = () => go({ sort: th.dataset.sort, dir: st.sort === th.dataset.sort && st.dir === 'desc' ? 'asc' : 'desc' }); });
    if ($('reset')) $('reset').onclick = () => { location.hash = '#/'; };
    view.querySelector('tbody').onclick = (e) => {
      const btn = e.target.closest('button[data-exp]');
      if (btn) { e.stopPropagation(); const cur = st.open || expandedSlug; expandedSlug = cur === btn.dataset.exp ? '' : btn.dataset.exp; go({ open: expandedSlug }); return; }
      const tr = e.target.closest('tr[data-slug]'); if (tr) location.hash = '#/p/' + encodeURIComponent(tr.dataset.slug);
    };
  }

  $('meta').innerHTML = `<span class="chip"><i></i>Snapshot ${esc(S.as_of)}</span><span class="chip">DefiLlama · ${S.protocols.length} protocols</span><span class="chip">Model ${R.MODEL.version} · refitted locally</span>`;
  $('foot').innerHTML = `<span>${esc(S.source)}</span><span>Implied value is this radar's estimate from the snapshot's record, not a forecast that a token launches.</span>`;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && parseHash().slug) location.hash = lastBoard; });
  window.addEventListener('hashchange', () => { render(); if (parseHash().slug) scrollTo(0, 0); });
  recomputePlans();
  renderKpis();
  render();
})();
