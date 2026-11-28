// Launch Radar page. It values the raw snapshot (../data.js) with model.js and farm.js, the same code main.ts
// runs to write board.json, then renders the board (#/?filters), a protocol (#/p/<slug>) and the method.
(function () {
  'use strict';
  const S = window.SNAPSHOT, R = window.Radar;
  const view = document.getElementById('view');
  if (!S || !R) { view.innerHTML = '<div class="empty">No snapshot: run <code>node main.ts</code> to write data.js.</div>'; return; }
  const M = R.MODEL;
  const V = R.valueBoard(S);
  const rows = V.rows;
  for (const r of rows) r.plan = R.planFor(r, M);
  const N = rows.length, bySlug = new Map(rows.map((r) => [r.p.slug, r]));
  const preTokens = S.protocols.filter(R.isPreToken).length;

  // ---------- formatting ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  function usd(n) {
    const a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k';
    return '$' + n.toFixed(a >= 10 ? 0 : 2);
  }
  const pct = (x) => (x === null ? '—' : (x > 0 ? '+' : '') + x.toFixed(1) + '%');
  const cls = (x) => (!x ? 'dim' : x > 0 ? 'pos' : 'neg');
  const mult = (x) => x.toFixed(x < 0.1 ? 3 : 2) + '×';
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const hue = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
  const initials = (n) => n.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const avatar = (r) => `<span class="av" style="background:hsl(${hue(r.p.slug)} 62% 64%)">${esc(initials(r.p.name))}</span>`;
  const tags = (r) => (r.watch ? '<span class="tag wl">WATCH</span>' : '') + (r.linked ? `<span class="tag lk">${esc(r.linked.symbol)} TRADES</span>` : '') + (r.age !== null && r.age < 120 ? '<span class="tag new">NEW</span>' : '');
  const conf = (c) => `<span class="conf ${c[0]}">${c}</span>`;
  const basisLabel = (b) => (b.level === 'category' ? `${b.key} · ${b.n} comps` : b.level === 'sector' ? `${b.key} sector · ${b.n} comps` : `market · ${b.n} comps`);
  const status = (r) => (r.linked ? 'lk' : r.watch ? 'wl' : 'early');

  // ---------- state in the hash ----------
  const DEF = { q: '', seg: 'all', cat: '', chain: '', grow: '', tvl: '', sort: 'iv', dir: 'desc' };
  function parse() {
    const [path, qs] = (location.hash.replace(/^#/, '') || '/').split('?');
    const st = Object.assign({}, DEF);
    new URLSearchParams(qs || '').forEach((v, k) => { if (k in st) st[k] = v; });
    const m = path.match(/^\/p\/(.+)$/);
    return { page: m ? 'detail' : path === '/method' ? 'method' : 'board', slug: m && decodeURIComponent(m[1]), st };
  }
  function boardHash(st) {
    const p = new URLSearchParams();
    for (const k in DEF) if (st[k] !== DEF[k]) p.set(k, st[k]);
    return '#/' + (p.toString() ? '?' + p : '');
  }
  let lastBoard = '#/';

  const SORT = { r: (r) => r.rank, tvl: (r) => r.p.tvl_usd, d7: (r) => (r.p.change_7d === null ? -1e9 : r.p.change_7d), age: (r) => (r.age === null ? -1 : r.age), m: (r) => r.f.multiple, iv: (r) => r.implied };
  function filtered(st) {
    const q = st.q.trim().toLowerCase(), minTvl = Number(st.tvl) || 0;
    const out = rows.filter(({ p, watch, age }) =>
      !(st.seg === 'wl' && !watch) && !(st.seg === 'early' && watch) && !(st.seg === 'new' && !(age !== null && age < 180)) &&
      !(st.cat && p.category !== st.cat) && !(st.chain && !p.chains.includes(st.chain)) && !(st.grow && !(p.change_7d > 0)) &&
      p.tvl_usd >= minTvl && (!q || (p.name + ' ' + p.slug + ' ' + p.category).toLowerCase().includes(q)));
    const key = SORT[st.sort] || SORT.iv, sign = st.dir === 'asc' ? 1 : -1;
    return out.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) * sign || a.rank - b.rank);
  }
  function countBy(list, fn) {
    const m = new Map();
    for (const r of list) for (const k of [].concat(fn(r))) if (k) m.set(k, (m.get(k) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  }

  // ---------- header and KPIs ----------
  function chrome() {
    const tvl = sum(rows.map((r) => r.p.tvl_usd)), iv = sum(rows.map((r) => r.implied)), wl = rows.filter((r) => r.watch).length;
    document.getElementById('meta').innerHTML = `<span class="chip"><i></i>Snapshot ${esc(S.as_of)}</span><span class="chip">DefiLlama · ${S.protocols.length} protocols</span><span class="chip">Model ${M.version}</span>`;
    const k = [
      ['Ranked launches', N, `${wl} watchlist + ${N - wl} early finds`],
      ['Watchlist covered', `${wl}<em>/${S.watchlist.length}</em>`, `every slug ≥ ${usd(S.floor_usd)} TVL ranked`],
      ['Pre-token TVL', usd(tvl), `median ${usd(median(rows.map((r) => r.p.tvl_usd)))} per protocol`],
      ['Aggregate implied value', usd(iv), `${(iv / tvl).toFixed(3)}× blended TVL multiple`, 'accent'],
      ['Comparables', V.comps.market.n, `tokened, with mcap · median ${mult(V.comps.market.raw)}`],
      ['Token already trades', V.tokened, 'kept off the board · comps only'],
    ];
    document.getElementById('kpis').innerHTML = k.map(([l, v, s, c]) => `<div class="kpi ${c || ''}"><label>${l}</label><div class="v">${v}</div><div class="s">${s}</div></div>`).join('');
    document.getElementById('foot').innerHTML = `<span>${esc(S.source)}</span><span>Implied value is this radar's estimate if the record held, not a forecast that a token launches.</span>`;
  }

  // ---------- board ----------
  const COLS = [['r', '#', 'l'], ['', 'Protocol', 'l'], ['tvl', 'TVL'], ['d7', '7d TVL Δ'], ['age', 'No token'], ['m', 'Comp ×'], ['iv', 'Implied value · P25–P75'], ['', 'Conf.'], ['', 'Farm plan · net of costs', 'l']];
  function boardView(st, list) {
    const segN = { all: N, wl: rows.filter((r) => r.watch).length, early: rows.filter((r) => !r.watch).length, new: rows.filter((r) => r.age !== null && r.age < 180).length };
    const seg = [['all', 'All'], ['wl', 'Watchlist'], ['early', 'Early'], ['new', '< 180d']].map(([k, l]) => `<button data-seg="${k}" class="${st.seg === k ? 'on' : ''}">${l}<b>${segN[k]}</b></button>`).join('');
    const opt = (list2, cur, label) => `<option value="">${label}</option>` + list2.map(([k, n]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(k)} (${n})</option>`).join('');
    const tvlOpts = [['', 'Any TVL'], ['10000000', 'TVL ≥ $10M'], ['50000000', 'TVL ≥ $50M'], ['250000000', 'TVL ≥ $250M']].map(([v, l]) => `<option value="${v}" ${st.tvl === v ? 'selected' : ''}>${l}</option>`).join('');
    const chips = [];
    if (st.q) chips.push(`Search “${esc(st.q)}”`);
    if (st.seg !== 'all') chips.push({ wl: 'Watchlist only', early: 'Below the $50M floor', new: 'Listed < 180 days' }[st.seg]);
    if (st.cat) chips.push('Category: ' + esc(st.cat));
    if (st.chain) chips.push('Chain: ' + esc(st.chain));
    if (st.grow) chips.push('7d TVL growth > 0');
    if (st.tvl) chips.push('TVL ≥ ' + usd(Number(st.tvl)));
    const top = Math.log10(rows[0].implied);
    const head = COLS.map(([k, l, a]) => `<th class="${a || ''} ${st.sort === k ? 'sorted ' + st.dir : ''}" ${k ? `data-sort="${k}"` : ''}>${l}</th>`).join('');
    const body = list.map((r) => {
      const { p, plan } = r, d = p.change_7d;
      return `<tr data-slug="${esc(p.slug)}"><td class="rk l">${r.rank}</td>
<td class="l"><div class="pn">${avatar(r)}<div><b>${esc(p.name)}${tags(r)}</b><small>${esc(p.category || 'Uncategorised')} · ${p.chains.length} chain${p.chains.length === 1 ? '' : 's'}</small></div></div></td>
<td class="num">${usd(p.tvl_usd)}</td>
<td class="num"><span class="d7 ${cls(d)}"><s style="width:${d === null ? 0 : Math.min(28, Math.abs(d) * 1.4)}px"></s>${pct(d)}</span></td>
<td class="num dim">${r.age === null ? '—' : r.age + 'd'}</td>
<td class="num dim" title="${esc(basisLabel(r.basis))}">${mult(r.f.multiple)}<sup>${r.basis.level[0].toUpperCase()}</sup></td>
<td><div class="ivc"><span class="bar"><i style="width:${Math.max(3, ((Math.log10(r.implied) - 5) / (top - 5)) * 100)}%"></i></span><span><b class="num iv">${usd(r.implied)}</b><small class="num rng">${usd(r.low)}–${usd(r.high)}</small></span></div></td>
<td>${conf(r.conf)}</td>
<td class="l plan"><span class="pill">${plan.label}</span> <span class="num ${plan.net > 0 ? 'pos' : 'neg'}">${plan.net > 0 ? '+' : '−'}${usd(Math.abs(plan.net))}</span><small>${esc(plan.route)} · ${usd(plan.size)} · ${plan.horizon}d</small></td></tr>`;
    }).join('') || `<tr><td colspan="9" class="empty">No protocol matches these filters.</td></tr>`;
    return `<div class="board"><section class="main">
<div class="toolbar">
  <label class="search"><svg width="12" height="12" viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg><input id="q" type="search" placeholder="Search" value="${esc(st.q)}" aria-label="Search"></label>
  <div class="seg" role="group" aria-label="Segment">${seg}</div>
  <select id="cat" class="${st.cat ? 'set' : ''}" aria-label="Category">${opt(countBy(rows, (r) => r.p.category), st.cat, 'All categories')}</select>
  <select id="chain" class="${st.chain ? 'set' : ''}" aria-label="Chain">${opt(countBy(rows, (r) => r.p.chains).slice(0, 24), st.chain, 'All chains')}</select>
  <select id="tvl" class="${st.tvl ? 'set' : ''}" aria-label="Minimum TVL">${tvlOpts}</select>
  <button id="grow" class="toggle ${st.grow ? 'on' : ''}">▲ Growing 7d</button>
  <span class="count"><b>${list.length}</b> of ${N}${chips.length ? ' <button class="reset" id="reset">Reset</button>' : ''}</span>
</div>
${chips.length ? `<div class="active"><label>Filters</label>${chips.map((c) => `<span>${c} ×</span>`).join('')}</div>` : ''}
<table class="grid"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
</section><aside class="rail">${rail(list, chips.length > 0)}</aside></div>`;
  }

  // Launch map: x = days tracked with no token (sqrt scale), y = 7-day TVL change, bubble area = implied value.
  function launchMap(list, hi) {
    const W = 318, H = 176, L = 34, B = 20, T = 8, Rt = 8;
    const xMax = Math.ceil(Math.max(...rows.map((r) => r.age || 0)) / 365) * 365;
    const X = (d) => L + Math.sqrt(d / xMax) * (W - L - Rt);
    const Y = (g) => T + ((30 - Math.max(-30, Math.min(30, g))) / 60) * (H - T - B);
    const rad = (v) => 1.6 + Math.sqrt(v / rows[0].implied) * 13;
    let g = `<rect x="${L}" y="${T}" width="${X(365) - L}" height="${Y(0) - T}" fill="rgba(69,212,168,.05)"/>`;
    for (const d of [0, 30, 90, 180, 365, 730, 1460].filter((d) => d <= xMax)) g += `<line class="gl" x1="${X(d)}" x2="${X(d)}" y1="${T}" y2="${H - B}"/><text x="${X(d)}" y="${H - 6}" text-anchor="middle">${d < 365 ? d + 'd' : d / 365 + 'y'}</text>`;
    for (const v of [-30, 0, 30]) g += `<line class="gl" x1="${L}" x2="${W - Rt}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 4}" y="${Y(v) + 3}" text-anchor="end">${v > 0 ? '+' : ''}${v}%</text>`;
    g += `<text x="${L + 5}" y="${T + 11}" style="fill:var(--teal)">young · growing</text><text x="${W - Rt - 4}" y="${H - B - 5}" text-anchor="end">mature · bleeding</text>`;
    const inSet = new Set(list), color = { wl: 'var(--violet)', early: 'var(--amber)', lk: 'var(--coral)' };
    const pts = rows.slice().reverse().filter((r) => r.age !== null && r.p.change_7d !== null).map((r) => {
      const on = !hi || inSet.has(r);
      return `<circle class="pt" cx="${X(r.age).toFixed(1)}" cy="${Y(r.p.change_7d).toFixed(1)}" r="${rad(r.implied).toFixed(1)}" fill="${on ? color[status(r)] : '#2a3341'}" fill-opacity="${on ? 0.7 : 0.45}"><title>${esc(r.p.name)}: ${usd(r.implied)}</title></circle>`;
    }).join('');
    let lastY = -99; // labels closer than 11px are pushed down so none overlap
    const labels = list.filter((r) => r.age !== null && r.p.change_7d !== null).slice(0, 3).sort((a, b) => b.p.change_7d - a.p.change_7d).map((r) => {
      const x = X(r.age), right = x > W * 0.6, y = (lastY = Math.max(Y(r.p.change_7d) + 3, lastY + 11));
      return `<text class="lb" x="${(x + (right ? -1 : 1) * (rad(r.implied) + 3)).toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${right ? 'end' : 'start'}">${esc(r.p.name.split(' ').slice(0, 2).join(' '))}</text>`;
    }).join('');
    return `<svg class="map" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Launch map">${g}${pts}${labels}</svg>`;
  }

  // Where every snapshot protocol went: ranked here, set aside as a product of a live token, or a comparable.
  function tokenSplit() {
    const aside = preTokens - N, wl = rows.filter((r) => r.watch).length;
    const parts = [['wl', wl, 'Watchlist, ranked'], ['early', N - wl, 'Early finds, ranked'], ['aside', aside, 'Pre-token wrappers, set aside'], ['tok', V.tokened, `Token trades · ${V.comps.market.n} priced as comps`]];
    const total = S.protocols.length;
    return `<div class="card"><h3>Token status <small>${total} protocols in the snapshot</small></h3><div class="split">${parts.map(([c, n]) => `<i class="${c}" style="width:${(n / total) * 100}%"></i>`).join('')}</div>
${parts.map(([c, n, l]) => `<div class="srow"><i class="${c}"></i><span>${l}</span><b class="num">${n}</b></div>`).join('')}</div>`;
  }

  function rail(list, active) {
    const parts = [];
    if (active) {
      const tvl = sum(list.map((r) => r.p.tvl_usd)), iv = sum(list.map((r) => r.implied)), g = list.filter((r) => r.p.change_7d !== null).map((r) => r.p.change_7d);
      const cell = (l, v, c) => `<div><label>${l}</label><b class="num ${c || ''}">${v}</b></div>`;
      parts.push(`<div class="card"><h3>Filtered set <small>${list.length} of ${N}</small></h3><div class="sum">${cell('TVL', usd(tvl))}${cell('Implied value', usd(iv), 'am')}${cell('Blended multiple', tvl ? (iv / tvl).toFixed(3) + '×' : '—')}${cell('Median 7d change', pct(median(g)), cls(median(g)))}${cell('Net on plans', usd(sum(list.map((r) => r.plan.net))), 'pos')}${cell('High confidence', list.filter((r) => r.conf === 'High').length + ' of ' + list.length)}</div></div>`);
    } else parts.push(tokenSplit());
    parts.push(`<div class="card"><h3>Launch map <small>age × 7d growth · size = implied</small></h3>${launchMap(list, active)}<div class="legend"><span><i style="background:var(--violet)"></i>Watchlist</span><span><i style="background:var(--amber)"></i>Early find</span><span><i style="background:var(--coral)"></i>Brand trades</span></div></div>`);
    const byCat = new Map();
    for (const r of list) byCat.set(r.p.category || 'Uncategorised', (byCat.get(r.p.category || 'Uncategorised') || 0) + r.implied);
    const top = [...byCat].sort((a, b) => b[1] - a[1]).slice(0, 5), mx = top.length ? top[0][1] : 1;
    const cats = `<div class="card"><h3>Implied value by category <small>${active ? 'filtered' : 'whole board'}</small></h3>${top.map(([c, v]) => `<div class="hbar"><span>${esc(c)}</span><span class="track"><i style="width:${(v / mx) * 100}%"></i></span><b class="num">${usd(v)}</b></div>`).join('')}</div>`;
    if (active) parts.push(cats);
    else parts.push(`<div class="card"><h3>Comparable multiples <small>mcap / TVL by sector</small></h3><table class="mini"><tr><th>Sector</th><th>Comps</th><th>Model ×</th><th>P25 – P75</th></tr>${[...V.comps.sectors.values()].map((s) => `<tr><td>${s.key}</td><td class="num">${s.n}</td><td class="num am">${mult(s.m)}</td><td class="num dim">${s.lo.toFixed(2)} – ${s.hi.toFixed(2)}</td></tr>`).join('')}</table><div class="note">A category with ≥ ${M.min_comps} comps is priced on its own multiple (<b>C</b>), else on its sector's (<b>S</b>); each is shrunk toward the level above with ${M.shrink} pseudo-comps.</div></div>`, cats);
    return parts.join('');
  }

  // ---------- detail ----------
  // Value against comparables: every comp's mcap/TVL on a log axis, the basis group's P25–P75 band, the
  // basis multiple and this protocol's effective multiple (implied ÷ TVL).
  function compChart(r) {
    const W = 600, H = 112, L = 10, Rt = 10, lo = -2.5, hi = 1.2, b = r.basis;
    const X = (x) => L + ((Math.log10(Math.max(x, 0.0032)) - lo) / (hi - lo)) * (W - L - Rt);
    const mine = new Set(b.peers), eff = r.implied / r.p.tvl_usd;
    let g = `<rect x="${X(b.lo)}" y="14" width="${X(b.hi) - X(b.lo)}" height="66" class="band"/>`;
    for (const t of [0.01, 0.1, 1, 10]) g += `<line class="gl" x1="${X(t)}" x2="${X(t)}" y1="10" y2="84"/><text x="${X(t)}" y="98" text-anchor="middle">${t}×</text>`;
    g += V.comps.comps.map((c, i) => `<circle cx="${X(c.ratio).toFixed(1)}" cy="${22 + ((i * 37) % 9) * 6.5}" r="${mine.has(c) ? 3.6 : 2.4}" class="${mine.has(c) ? 'cp' : 'co'}"><title>${esc(c.name)} ${mult(c.ratio)}</title></circle>`).join('');
    g += `<line x1="${X(b.m)}" x2="${X(b.m)}" y1="10" y2="84" class="bm"/><text x="${X(b.m) + 4}" y="20" class="bt">basis ${mult(b.m)}</text>`;
    g += `<path d="M${X(eff)} 40l7 7-7 7-7-7z" class="me"/><text x="${X(eff) + 10}" y="${eff > 1 ? 64 : 51}" class="mt">${esc(r.p.name.split(' ')[0])} ${mult(eff)}</text>`;
    return `<svg class="vc" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Value against comparables">${g}</svg>`;
  }

  function detailView(r) {
    const { p, f, basis: b, plan } = r;
    const prev = rows[r.rank - 2], next = rows[r.rank];
    const steps = [
      ['TVL', 'DefiLlama, ' + S.as_of, null, p.tvl_usd],
      ['× Comp multiple', basisLabel(b) + (b.level !== 'category' ? ` (own category: ${(V.comps.categories.get(p.category) || { n: 0 }).n})` : ''), f.multiple],
      ['× 7-day growth', p.change_7d === null ? 'not reported: neutral' : `${pct(p.change_7d)} TVL${Math.abs(p.change_7d) > M.growth_cap ? `, capped at ${M.growth_cap}%` : ''}`, f.growth],
      ['× Maturity', r.age === null ? `listing date unknown: median ${V.medianAge}d` : `${r.age} days tracked with no token`, f.maturity],
      ['× Chain reach', `${p.chains.length} chain${p.chains.length === 1 ? '' : 's'}`, f.reach],
      ['× Brand linkage', r.linked ? `brand trades as ${r.linked.symbol}` : 'no live token shares the brand', f.linkage],
    ];
    let run = 0;
    const vals = steps.map(([, , k, v]) => (run = k === null ? v : run * k)), vmax = Math.max(...vals);
    const build = steps.map(([label, why, k], i) => {
      const a = i ? vals[i - 1] : 0, v = vals[i], lo = Math.min(a, v), w = Math.abs(v - a);
      const bar = k === null ? `<i style="left:0;width:${(v / vmax) * 100}%"></i>` : `<i class="${k >= 1 ? 'up' : 'dn'}" style="left:${(lo / vmax) * 100}%;width:${Math.max(0.8, (w / vmax) * 100)}%"></i>`;
      return `<tr><td>${label}</td><td>${esc(why)}</td><td class="num ${k === null ? '' : k > 1.0001 ? 'pos' : k < 0.9999 ? 'neg' : 'dim'}">${k === null ? '' : k.toFixed(3)}</td><td><div class="wf">${bar}</div></td><td class="num">${usd(v)}</td></tr>`;
    }).join('');
    const span = Math.log10(r.high / r.low) || 1, P = (v) => 8 + ((Math.log10(v / r.low)) / span) * 84;
    const sameCat = rows.filter((x) => x.p.category === p.category);
    const cell = (l, v, s, c) => `<div><label>${l}</label><b class="${c || ''}">${v}</b><small>${s}</small></div>`;
    return `<div class="detail">
<div class="crumbs"><a href="${lastBoard}">← Board</a><span>/</span><a href="#/?cat=${encodeURIComponent(p.category || '')}">${esc(p.category || 'Uncategorised')}</a><span>/</span><span class="cur">${esc(p.name)}</span>
<span class="nav">${prev ? `<a class="btn" href="#/p/${encodeURIComponent(prev.p.slug)}">‹ #${prev.rank} ${esc(prev.p.name)}</a>` : ''}${next ? `<a class="btn" href="#/p/${encodeURIComponent(next.p.slug)}">#${next.rank} ${esc(next.p.name)} ›</a>` : ''}</span></div>
<section class="hero"><div class="card"><div class="id">${avatar(r)}<div><h1>${esc(p.name)}</h1><div class="badges"><span class="pill am">#${r.rank} of ${N}</span>${r.watch ? '<span class="tag wl">WATCHLIST</span>' : '<span class="tag new">EARLY FIND</span>'}<span class="pill">${esc(p.category || 'Uncategorised')} · ${R.sectorOf(p.category)} sector</span>${r.linked ? `<span class="tag lk">BRAND TRADES · ${esc(r.linked.symbol)}</span>` : '<span class="pill">Records no token</span>'}<span class="faint">listed ${esc(p.listed_at || 'n/a')}</span></div></div></div>
<p class="lede">${esc(p.name)} holds <b>${usd(p.tvl_usd)}</b> on ${p.chains.length} chain${p.chains.length === 1 ? '' : 's'}, <span class="${cls(p.change_7d)}">${pct(p.change_7d)}</span> on the week, ${r.age === null ? 'listing date unknown' : `tracked ${r.age} days with no token`}. Its tokened peers trade at <b>${mult(b.m)}</b> TVL (${esc(basisLabel(b))}); adjusted for growth, maturity and reach that prices its token at <b class="am">${usd(r.implied)}</b> if the record held.</p>
<div class="chains">${p.chains.slice(0, 16).map((x) => `<span class="${x === plan.route ? 'rt' : ''}">${esc(x)}${x === plan.route ? ' · route' : ''}</span>`).join('')}${p.chains.length > 16 ? `<span>+${p.chains.length - 16}</span>` : ''}</div></div>
<div class="valuebox"><label>Implied token value</label><div class="big">${usd(r.implied)}<small>${mult(r.implied / p.tvl_usd)} TVL</small></div>
<div class="rangebar"><span class="t"></span><span class="f" style="left:8%;width:84%"></span><span class="m" style="left:${P(r.implied)}%"></span></div>
<div class="lbl"><span>P25 ${usd(r.low)}</span><span>P75 ${usd(r.high)}</span></div>
<div class="sum">${cell('Confidence', conf(r.conf), '', '')}${cell('Rank in category', `${sameCat.indexOf(r) + 1} of ${sameCat.length}`, '')}</div></div></section>
<section class="stats">${cell('TVL', usd(p.tvl_usd), r.watch ? 'above the ' + usd(S.floor_usd) + ' floor' : 'below the watchlist floor')}${cell('7-day change', pct(p.change_7d), 'growth × ' + f.growth.toFixed(3), cls(p.change_7d))}${cell('Days without token', r.age === null ? '—' : r.age, 'maturity × ' + f.maturity.toFixed(3))}${cell('Chains', p.chains.length, 'reach × ' + f.reach.toFixed(2))}${cell('Drop per $1k', usd(plan.perK), `${M.community_share * 100}% community share`, 'am')}${cell('Plan net', (plan.net > 0 ? '+' : '−') + usd(Math.abs(plan.net)), `${usd(plan.drop)} drop − ${usd(plan.cost)} cost`, plan.net > 0 ? 'pos' : 'neg')}</section>
<section class="cols"><div class="stack">
<div class="card"><h3>Value build-up <small>TVL × multiple × growth × maturity × reach × linkage</small></h3><table class="build">${build}<tr class="tot"><td>Implied value</td><td>P25 ${usd(r.low)} · P75 ${usd(r.high)}</td><td></td><td></td><td class="num">${usd(r.implied)}</td></tr></table></div>
<div class="card"><h3>Value vs comparables <small>mcap/TVL · <i class="dot cp"></i>${esc(b.key)} <i class="dot co"></i>other comps</small></h3>${compChart(r)}
<table class="mini"><tr><th>Comparable</th><th>Token</th><th>Mcap</th><th>TVL</th><th>Mcap/TVL</th></tr>${b.peers.slice(0, 5).map((c) => `<tr><td>${esc(c.name)} <span class="faint">${esc(c.category)}</span></td><td class="dim">${esc(c.symbol)}</td><td class="num">${usd(c.mcap)}</td><td class="num dim">${usd(c.tvl)}</td><td class="num">${mult(c.ratio)}</td></tr>`).join('')}</table></div>
</div>
<div class="card"><h3>Farm plan · ${plan.label} <small>${plan.steps.length} steps · cost, time and risk each</small></h3>
<div class="planhead">${[['Route', esc(plan.route)], ['Position', usd(plan.size)], ['Horizon', plan.horizon + ' days'], ['All-in cost', usd(plan.cost)], ['Expected drop', usd(plan.drop)]].map(([l, v]) => `<div><label>${l}</label><b>${v}</b></div>`).join('')}</div>
<ol class="steps">${plan.steps.map((s) => `<li><p><span class="k">${s.kind}</span>${esc(s.text)}<small class="why">Risk: ${esc(s.why)}</small></p><div class="meta2"><span class="c">${esc(s.cost)}</span><span class="t">${esc(s.time)}</span><span class="r ${s.risk}">${s.risk} risk</span></div></li>`).join('')}</ol>
<div class="note">Position ≈ TVL ÷ 20,000, so it never moves the pool. Drop = implied × ${M.community_share * 100}% × your share of TVL; yield earned is not counted.</div></div>
</section></div>`;
  }

  // ---------- method ----------
  function methodView() {
    const li = (k, v) => `<li><b>${k}</b> ${v}</li>`;
    return `<div class="method"><div class="card"><h3>Implied value <small>model.js · valueBoard()</small></h3><div class="formula">implied = TVL × multiple × growth × maturity × reach × linkage</div><ul>
${li('multiple', `log mcap/TVL of ${V.comps.market.n} tokened comps (no exchanges or canonical bridges: their TVL is custody), winsorised P10–P90; own category if ≥ ${M.min_comps} comps, else sector; shrunk upward with ${M.shrink} pseudo-comps.`)}
${li('growth', `1 + ${M.growth_amp}·tanh(min(Δ7d, ${M.growth_cap}%) / ${M.growth_scale})`)}${li('maturity', `${M.maturity_floor} + ${M.maturity_span}·min(days with no token, ${M.maturity_days}) / ${M.maturity_days}`)}
${li('reach', `1 + ${M.reach_step}·min(chains − 1, ${M.reach_cap})`)}${li('linkage', `${M.linked_discount} when the brand already trades`)}${li('range', "the basis group's P25 and P75 multiples")}</ul>
<p>The board holds all ${S.watchlist.length} watchlist slugs and every pre-token protocol below the floor that passes the watchlist's rule; ${V.tokened} that trade a token are comps only. Set aside: ${Object.entries(V.setAside).map(([k, v]) => `${esc(k)} ${v}`).join(', ')}.</p></div>
<div class="card"><h3>Comparable multiples <small>categories with ≥ ${M.min_comps} comps</small></h3><table class="mini"><tr><th>Category</th><th>Comps</th><th>Median</th><th>Model ×</th><th>P25 – P75</th></tr>${[...V.comps.categories.values()].filter((c) => c.n >= M.min_comps).sort((x, y) => y.n - x.n).map((c) => `<tr><td>${esc(c.key)}</td><td class="num">${c.n}</td><td class="num dim">${mult(c.raw)}</td><td class="num am">${mult(c.m)}</td><td class="num dim">${c.lo.toFixed(2)} – ${c.hi.toFixed(2)}</td></tr>`).join('')}</table></div></div>`;
  }

  // ---------- render and events ----------
  function render() {
    const { page, slug, st } = parse();
    document.body.dataset.page = page;
    document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === (page === 'method' ? 'method' : 'board')));
    if (page === 'detail' && bySlug.has(slug)) { view.innerHTML = detailView(bySlug.get(slug)); document.title = bySlug.get(slug).p.name + ' · Launch Radar'; }
    else if (page === 'method') view.innerHTML = methodView();
    else { lastBoard = boardHash(st); view.innerHTML = boardView(st, filtered(st)); bindBoard(st); }
  }
  let refocus = false;
  const go = (st, keep) => { refocus = !!keep; location.hash = boardHash(st); };
  function bindBoard(st) {
    const q = document.getElementById('q');
    let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => go(Object.assign({}, st, { q: q.value }), true), 180); });
    if (refocus) { q.focus(); refocus = false; }
    for (const id of ['cat', 'chain', 'tvl']) document.getElementById(id).addEventListener('change', (e) => go(Object.assign({}, st, { [id]: e.target.value })));
    document.getElementById('grow').addEventListener('click', () => go(Object.assign({}, st, { grow: st.grow ? '' : '1' })));
    view.querySelectorAll('[data-seg]').forEach((b) => b.addEventListener('click', () => go(Object.assign({}, st, { seg: b.dataset.seg }))));
    view.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
      const k = th.dataset.sort;
      go(Object.assign({}, st, { sort: k, dir: st.sort === k && st.dir === 'desc' ? 'asc' : 'desc' }));
    }));
    const reset = document.getElementById('reset');
    if (reset) reset.addEventListener('click', () => go(Object.assign({}, DEF)));
    view.querySelector('tbody').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-slug]'); if (tr) location.hash = '#/p/' + encodeURIComponent(tr.dataset.slug); });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { const q = document.getElementById('q'); if (q) { e.preventDefault(); q.focus(); } }
    if (e.key === 'Escape' && parse().page !== 'board') location.hash = lastBoard;
  });
  window.addEventListener('hashchange', () => { render(); if (parse().page !== 'board') window.scrollTo(0, 0); });
  chrome();
  render();
})();
