// Launch Radar dashboard. Reads window.RADAR (written by main.ts into ../data.js) and renders three views
// from the location hash: the board (#/?filters), a protocol's detail (#/p/<slug>) and the method (#/method).
(function () {
  'use strict';
  const R = window.RADAR;
  const view = document.getElementById('view');
  if (!R || !Array.isArray(R.rows)) {
    view.innerHTML = '<div class="empty">No board data: run <code>node main.ts</code> to write data.js beside the dashboard.</div>';
    return;
  }
  const M = R.meta;
  const rows = R.rows;
  const N = rows.length;
  const bySlug = new Map(rows.map((r) => [r.s, r]));
  const catInfo = new Map(R.categories.map((c) => [c.c, c]));
  const FACTOR = ['Category multiple', '7-day growth', 'Maturity', 'Chain reach', 'Brand linkage'];

  // ---------- formatting ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  function usd(n) {
    if (n === null || n === undefined) return '—';
    const a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(a >= 1e10 ? 1 : 2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k';
    return '$' + n.toFixed(a >= 10 ? 0 : 2);
  }
  const pct = (x) => (x === null ? '—' : (x > 0 ? '+' : '') + x.toFixed(1) + '%');
  const cls = (x) => (x === null || x === 0 ? 'dim' : x > 0 ? 'pos' : 'neg');
  const mult = (x) => x.toFixed(x < 0.1 ? 3 : 2) + '×';
  const initials = (n) => n.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  function hue(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return h;
  }
  const avatar = (r) => `<span class="av" style="background:hsl(${hue(r.s)} 62% 64%)">${esc(initials(r.n))}</span>`;
  const status = (r) => (r.lk ? 'lk' : r.w ? 'wl' : 'early');
  const tags = (r) => (r.w ? '<span class="tag wl">WATCH</span>' : '') + (r.lk ? `<span class="tag lk" title="Brand already trades as ${esc(r.lk[1])}">${esc(r.lk[1])}</span>` : '') + (r.age !== null && r.age < 120 ? '<span class="tag new">NEW</span>' : '');
  const PLAYBOOK = { vault: 'Vault deposit', lending: 'Supply + loop', dex: 'LP + volume', staking: 'Stake + reuse', rwa: 'KYC + mint', bridge: 'Bridge routes', network: 'Chain activity' };

  // ---------- state from the hash ----------
  const DEF = { q: '', seg: 'all', cat: '', chain: '', grow: '', tvl: '', sort: 'iv', dir: 'desc' };
  function parse() {
    const h = location.hash.replace(/^#/, '') || '/';
    const [path, qs] = h.split('?');
    const st = Object.assign({}, DEF);
    new URLSearchParams(qs || '').forEach((v, k) => { if (k in st) st[k] = v; });
    const m = path.match(/^\/p\/(.+)$/);
    return { page: m ? 'detail' : path === '/method' ? 'method' : 'board', slug: m ? decodeURIComponent(m[1]) : null, st };
  }
  function boardHash(st) {
    const p = new URLSearchParams();
    for (const k in DEF) if (st[k] !== DEF[k]) p.set(k, st[k]);
    const s = p.toString();
    return '#/' + (s ? '?' + s : '');
  }
  let lastBoard = '#/';

  // ---------- filtering and sorting ----------
  const KEYS = { r: (r) => r.r, n: (r) => r.n.toLowerCase(), tvl: (r) => r.tvl, d7: (r) => (r.d7 === null ? -1e9 : r.d7), age: (r) => (r.age === null ? -1 : r.age), m: (r) => r.f[0], iv: (r) => r.iv, k: (r) => r.pl.k };
  function filtered(st) {
    const q = st.q.trim().toLowerCase();
    const minTvl = Number(st.tvl) || 0;
    const out = rows.filter((r) => {
      if (st.seg === 'wl' && !r.w) return false;
      if (st.seg === 'early' && r.w) return false;
      if (st.seg === 'new' && !(r.age !== null && r.age < 180)) return false;
      if (st.cat && r.c !== st.cat) return false;
      if (st.chain && !r.ch.includes(st.chain)) return false;
      if (st.grow && !(r.d7 !== null && r.d7 > 0)) return false;
      if (r.tvl < minTvl) return false;
      if (q && !(r.n.toLowerCase().includes(q) || r.s.includes(q) || String(r.c).toLowerCase().includes(q))) return false;
      return true;
    });
    const key = KEYS[st.sort] || KEYS.iv;
    const sign = st.dir === 'asc' ? 1 : -1;
    out.sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * sign || a.r - b.r; });
    return out;
  }
  function countBy(list, fn) {
    const m = new Map();
    for (const r of list) for (const k of [].concat(fn(r))) if (k) m.set(k, (m.get(k) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  }
  const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);

  // ---------- header, KPIs, footer ----------
  function chrome() {
    const setAside = Object.values(M.set_aside || {}).reduce((a, b) => a + b, 0);
    document.getElementById('meta').innerHTML =
      `<span class="chip"><i></i>Snapshot ${esc(M.as_of)}</span><span class="chip">DefiLlama · ${M.universe} protocols</span><span class="chip">Model ${esc(M.model)}</span>`;
    const tvl = sum(rows.map((r) => r.tvl));
    const iv = sum(rows.map((r) => r.iv));
    const wl = rows.filter((r) => r.w).length;
    const grow = rows.filter((r) => r.d7 !== null && r.d7 > 0).length;
    const k = [
      ['Ranked launches', `${N}`, `${wl} watchlist + ${N - wl} early finds`],
      ['Watchlist covered', `${wl}<em>/${M.watchlist}</em>`, `floor ${usd(M.floor)} TVL · every slug ranked`],
      ['Pre-token TVL', usd(tvl), `median ${usd(median(rows.map((r) => r.tvl)))} per protocol`],
      ['Aggregate implied value', usd(iv), `${(iv / tvl).toFixed(3)}× blended TVL multiple`, 'accent'],
      ['Comparable set', `${M.live_with_mcap}`, `tokened comps · median ${mult(M.global.m)}`],
      ['Set aside', `${M.live + setAside}`, `${M.live} live tokens · ${setAside} wrappers`],
    ];
    document.getElementById('kpis').innerHTML = k.map(([l, v, s, c]) => `<div class="kpi ${c || ''}"><label>${l}</label><div class="v">${v}</div><div class="s">${s}</div></div>`).join('');
    document.getElementById('foot').innerHTML = `<span>${esc(M.source)}</span><span>${grow} of ${N} grew TVL over 7 days</span><span>Implied value is this radar's own estimate, not a forecast of whether or when a token launches.</span>`;
  }

  // ---------- board ----------
  const COLS = [['r', '#', 'l'], ['n', 'Protocol', 'l'], ['tvl', 'TVL'], ['d7', '7d Δ'], ['age', 'No token'], ['m', 'Comp ×'], ['iv', 'Implied value · range'], ['k', 'Drop/$1k', '', 0, 'Expected airdrop per $1,000 deposited: implied value × community share ÷ TVL'], ['pb', 'Farm plan', 'l', 1]];
  function boardView(st, list) {
    const cats = countBy(rows, (r) => r.c);
    const chains = countBy(rows, (r) => r.ch).slice(0, 24);
    const segN = { all: N, wl: rows.filter((r) => r.w).length, early: rows.filter((r) => !r.w).length, new: rows.filter((r) => r.age !== null && r.age < 180).length };
    const seg = [['all', 'All'], ['wl', 'Watchlist'], ['early', 'Early'], ['new', '< 180d']].map(([k, l]) => `<button data-seg="${k}" class="${st.seg === k ? 'on' : ''}">${l}<b>${segN[k]}</b></button>`).join('');
    const opt = (list2, cur, label) => `<option value="">${label}</option>` + list2.map(([k, n]) => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(k)} (${n})</option>`).join('');
    const tvlOpts = [['', 'Any TVL'], ['10000000', 'TVL ≥ $10M'], ['50000000', 'TVL ≥ $50M'], ['250000000', 'TVL ≥ $250M']].map(([v, l]) => `<option value="${v}" ${st.tvl === v ? 'selected' : ''}>${l}</option>`).join('');
    const chips = [];
    if (st.q) chips.push(`Search “${esc(st.q)}”`);
    if (st.seg !== 'all') chips.push({ wl: 'Watchlist only', early: 'Below the watchlist', new: 'Listed < 180 days' }[st.seg]);
    if (st.cat) chips.push('Category: ' + esc(st.cat));
    if (st.chain) chips.push('Chain: ' + esc(st.chain));
    if (st.grow) chips.push('7d TVL growth > 0');
    if (st.tvl) chips.push('TVL ≥ ' + usd(Number(st.tvl)));
    const maxIv = rows[0].iv;
    const head = COLS.map(([k, l, a, ns, tip]) => `<th class="${a || ''} ${st.sort === k ? 'sorted ' + st.dir : ''}" ${ns ? '' : `data-sort="${k}"`}${tip ? ` title="${tip}"` : ''}>${l}</th>`).join('');
    const body = list.length
      ? list.map((r) => {
          const w = Math.max(2, Math.round((Math.log10(r.iv) - 5) / (Math.log10(maxIv) - 5) * 100));
          const d = r.d7 === null ? 0 : Math.min(28, Math.abs(r.d7) * 1.4);
          return `<tr data-slug="${esc(r.s)}"><td class="rk l">${r.r}</td>
<td class="l"><div class="pn">${avatar(r)}<div><b>${esc(r.n)}${tags(r)}</b><small>${esc(r.c || 'Uncategorised')} · ${r.ch.length} chain${r.ch.length === 1 ? '' : 's'}</small></div></div></td>
<td class="num">${usd(r.tvl)}</td>
<td class="num"><span class="d7 ${cls(r.d7)}"><s style="width:${d}px;background:currentColor;opacity:.55"></s>${pct(r.d7)}</span></td>
<td class="num dim">${r.age === null ? '—' : r.age + 'd'}</td>
<td class="num dim">${mult(r.f[0])}</td>
<td><div class="ivc"><span class="bar"><i style="width:${w}%"></i></span><span><span class="num iv">${usd(r.iv)}</span><small class="num rng">${usd(r.lo)}–${usd(r.hi)}</small></span></div></td>
<td class="num">${usd(r.pl.k)}</td>
<td class="l plan"><span class="pill">${PLAYBOOK[r.pl.pb]}</span><small>${esc(r.pl.rt)} · ${usd(r.pl.sz)} · ${r.pl.hz}d</small></td></tr>`;
        }).join('')
      : `<tr><td colspan="9" class="empty">No protocol matches these filters.</td></tr>`;
    return `<div class="board"><section class="main">
<div class="toolbar">
  <label class="search"><svg width="12" height="12" viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg><input id="q" type="search" placeholder="Search protocol or category" value="${esc(st.q)}" aria-label="Search"></label>
  <div class="seg" role="group" aria-label="Segment">${seg}</div>
  <select id="cat" class="${st.cat ? 'set' : ''}" aria-label="Category">${opt(cats, st.cat, 'All categories')}</select>
  <select id="chain" class="${st.chain ? 'set' : ''}" aria-label="Chain">${opt(chains, st.chain, 'All chains')}</select>
  <select id="tvl" class="${st.tvl ? 'set' : ''}" aria-label="Minimum TVL">${tvlOpts}</select>
  <button id="grow" class="toggle ${st.grow ? 'on' : ''}">▲ Growing 7d</button>
  <span class="count"><b>${list.length}</b> of ${N}${chips.length ? ' <button class="reset" id="reset">Reset</button>' : ''}</span>
</div>
${chips.length ? `<div class="active">${chips.map((c) => `<span>${c}</span>`).join('')}</div>` : ''}
<table class="grid"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
</section><aside class="rail">${rail(st, list, chips.length > 0)}</aside></div>`;
  }

  // Launch map: x = days tracked with no token, y = 7-day TVL change, bubble area = implied value.
  function launchMap(list, hi) {
    const W = 318, H = 196, L = 34, B = 20, T = 8, Rt = 8;
    const ages = rows.filter((r) => r.age !== null).map((r) => r.age);
    const xMax = Math.ceil(Math.max(...ages) / 365) * 365;
    const X = (d) => L + (Math.sqrt(d) / Math.sqrt(xMax)) * (W - L - Rt);
    const Y = (g) => T + ((30 - Math.max(-30, Math.min(30, g))) / 60) * (H - T - B);
    const rad = (v) => 1.6 + Math.sqrt(v / rows[0].iv) * 13;
    let g = `<rect x="${L}" y="${T}" width="${X(365) - L}" height="${Y(0) - T}" fill="rgba(69,212,168,.05)"/>`;
    for (const d of [0, 30, 90, 180, 365, 730, 1460].filter((d) => d <= xMax)) g += `<line class="gl" x1="${X(d)}" x2="${X(d)}" y1="${T}" y2="${H - B}"/><text x="${X(d)}" y="${H - 6}" text-anchor="middle">${d < 365 ? d + 'd' : d / 365 + 'y'}</text>`;
    for (const v of [-30, -15, 0, 15, 30]) g += `<line class="gl" x1="${L}" x2="${W - Rt}" y1="${Y(v)}" y2="${Y(v)}"${v === 0 ? ' style="stroke:#2c3747"' : ''}/><text x="${L - 4}" y="${Y(v) + 3}" text-anchor="end">${v > 0 ? '+' : ''}${v}%</text>`;
    g += `<text x="${L + 5}" y="${T + 11}" style="fill:var(--teal)">young · growing</text><text x="${W - Rt - 4}" y="${H - B - 5}" text-anchor="end">mature · bleeding</text>`;
    const inSet = new Set(list.map((r) => r.s));
    const color = { wl: 'var(--violet)', early: 'var(--amber)', lk: 'var(--coral)' };
    const pts = rows.slice().reverse().filter((r) => r.age !== null && r.d7 !== null).map((r) => {
      const on = !hi || inSet.has(r.s);
      return `<circle class="pt" cx="${X(r.age).toFixed(1)}" cy="${Y(r.d7).toFixed(1)}" r="${rad(r.iv).toFixed(1)}" fill="${on ? color[status(r)] : '#2a3341'}" fill-opacity="${on ? 0.7 : 0.5}"><title>${esc(r.n)}: ${usd(r.iv)}</title></circle>`;
    }).join('');
    const labels = list.filter((r) => r.age !== null && r.d7 !== null).slice(0, 3).map((r) => {
      const x = X(r.age), right = x > W * 0.6;
      return `<text class="lb" x="${(x + (right ? -1 : 1) * (rad(r.iv) + 3)).toFixed(1)}" y="${(Y(r.d7) + 3).toFixed(1)}" text-anchor="${right ? 'end' : 'start'}">${esc(r.n.split(' ').slice(0, 2).join(' '))}</text>`;
    }).join('');
    return `<svg class="map" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Launch map: days without token against 7-day growth">${g}${pts}${labels}</svg>`;
  }

  function rail(st, list, active) {
    const parts = [];
    if (active) {
      const tvl = sum(list.map((r) => r.tvl)), iv = sum(list.map((r) => r.iv));
      const g = list.filter((r) => r.d7 !== null);
      parts.push(`<div class="card"><h3>Filtered set <small>${list.length} protocols</small></h3><div class="sum">
<div><label>TVL</label><b class="num">${usd(tvl)}</b></div><div><label>Implied value</label><b class="num" style="color:var(--amber)">${usd(iv)}</b></div>
<div><label>Blended multiple</label><b class="num">${tvl ? (iv / tvl).toFixed(3) + '×' : '—'}</b></div><div><label>Median 7d change</label><b class="num ${cls(median(g.map((r) => r.d7)))}">${g.length ? pct(median(g.map((r) => r.d7))) : '—'}</b></div>
<div><label>Watchlist / early</label><b class="num">${list.filter((r) => r.w).length} / ${list.filter((r) => !r.w).length}</b></div><div><label>Median no-token age</label><b class="num">${median(list.filter((r) => r.age !== null).map((r) => r.age))}d</b></div></div></div>`);
    }
    parts.push(`<div class="card"><h3>Launch map <small>age × 7d growth · size = implied</small></h3>${launchMap(list, active)}<div class="legend"><span><i style="background:var(--violet)"></i>Watchlist</span><span><i style="background:var(--amber)"></i>Early find</span><span><i style="background:var(--coral)"></i>Brand trades</span></div></div>`);
    const src = active ? list : rows;
    const byCat = new Map();
    for (const r of src) byCat.set(r.c || 'Uncategorised', (byCat.get(r.c || 'Uncategorised') || 0) + r.iv);
    const top = [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, active ? 5 : 7);
    const mx = top.length ? top[0][1] : 1;
    parts.push(`<div class="card"><h3>Implied value by category <small>${active ? 'filtered' : 'whole board'}</small></h3>${top.map(([c, v]) => `<div class="hbar"><span>${esc(c)}</span><span class="track"><i style="width:${(v / mx) * 100}%"></i></span><b class="num">${usd(v)}</b></div>`).join('')}</div>`);
    if (!active) {
      const used = new Set(rows.map((r) => r.c));
      const cs = R.categories.filter((c) => used.has(c.c)).slice(0, 6);
      parts.push(`<div class="card"><h3>Comp multiples <small>from tokened peers</small></h3><table class="mini"><tr><th>Category</th><th>Comps</th><th>Raw med.</th><th>Model ×</th></tr>${cs.map((c) => `<tr><td>${esc(c.c)}</td><td class="num">${c.n}</td><td class="num dim">${mult(c.med)}</td><td class="num" style="color:var(--amber)">${mult(c.m)}</td></tr>`).join('')}</table><div class="note">Shrunk toward the global ${mult(M.global.m)} with ${M.constants.shrink} pseudo-comps: thin categories borrow from the market.</div></div>`);
    }
    return parts.join('');
  }

  // ---------- detail ----------
  function detailView(r) {
    const ci = catInfo.get(r.c);
    const prev = rows[r.r - 2], next = rows[r.r];
    const [m, g, a, c, l] = r.f;
    const steps = [
      ['TVL', 'DefiLlama, ' + M.as_of, null, r.tvl],
      ['× ' + FACTOR[0], ci ? `${r.c}: ${ci.n} tokened comp${ci.n === 1 ? '' : 's'}, raw median ${mult(ci.med)}` : 'no tokened comps: global median', m],
      ['× ' + FACTOR[1], r.d7 === null ? 'not reported, neutral' : `${pct(r.d7)} TVL over 7 days`, g],
      ['× ' + FACTOR[2], r.age === null ? `listing date unknown: board median ${M.median_age}d` : `${r.age} days tracked with no token`, a],
      ['× ' + FACTOR[3], `${r.ch.length} chain${r.ch.length === 1 ? '' : 's'}`, c],
      ['× ' + FACTOR[4], r.lk ? `brand trades as ${r.lk[1]} (${r.lk[0]})` : 'no live token shares the brand', l],
    ];
    let run = 0;
    const vals = steps.map(([, , f, v]) => (run = f === null ? v : run * f));
    const vmax = Math.max(...vals);
    const build = steps.map(([label, why, f], i) => {
      const prevV = i ? vals[i - 1] : 0, v = vals[i];
      const lo = Math.min(prevV, v), hiV = Math.max(prevV, v);
      const kind = f === null ? '' : f >= 1 ? 'up' : 'dn';
      const bar = f === null ? `<i style="left:0;width:${(v / vmax) * 100}%"></i>` : `<i style="left:${(v / vmax) * 100 - 0.5}%;width:1.5%;background:var(--text)"></i><i class="${kind}" style="left:${(lo / vmax) * 100}%;width:${Math.max(0.8, ((hiV - lo) / vmax) * 100)}%"></i>`;
      return `<tr><td>${label}</td><td>${esc(why)}</td><td class="num ${f === null ? '' : f > 1.0001 ? 'pos' : f < 0.9999 ? 'neg' : 'dim'}">${f === null ? '' : f.toFixed(3)}</td><td><div class="wf">${bar}</div></td><td class="num">${usd(v)}</td></tr>`;
    }).join('');
    const lgLo = Math.log10(r.lo), lgHi = Math.log10(r.hi), span = lgHi - lgLo || 1;
    const pad = span * 0.15;
    const P = (v) => ((Math.log10(v) - (lgLo - pad)) / (span + 2 * pad)) * 100;
    const peers = rows.filter((x) => x.c === r.c);
    const near = peers.slice(Math.max(0, peers.indexOf(r) - 3), Math.max(0, peers.indexOf(r) - 3) + 7);
    const pl = r.pl;
    return `<div class="detail">
<div class="crumbs"><a href="${lastBoard}">← Board</a><span>/</span><a href="#/?cat=${encodeURIComponent(r.c || '')}">${esc(r.c || 'Uncategorised')}</a><span>/</span><span style="color:var(--text)">${esc(r.n)}</span>
<span class="nav">${prev ? `<a class="btn" href="#/p/${encodeURIComponent(prev.s)}">‹ #${prev.r} ${esc(prev.n)}</a>` : ''}${next ? `<a class="btn" href="#/p/${encodeURIComponent(next.s)}">#${next.r} ${esc(next.n)} ›</a>` : ''}</span></div>
<section class="hero"><div class="card"><div class="id">${avatar(r)}<div><h1>${esc(r.n)}</h1><div class="badges"><span class="pill" style="color:var(--amber)">#${r.r} of ${N}</span>${r.w ? '<span class="tag wl" style="margin:0">WATCHLIST</span>' : '<span class="tag new" style="margin:0">EARLY FIND</span>'}<span class="pill">${esc(r.c || 'Uncategorised')}</span>${r.lk ? `<span class="tag lk" style="margin:0">BRAND TRADES · ${esc(r.lk[1])}</span>` : '<span class="pill">Records no token</span>'}<span class="faint">listed ${esc(r.lst || 'n/a')}</span></div></div></div>
<p class="dim" style="margin:12px 0 0">${esc(r.n)} holds <b class="num" style="color:var(--text)">${usd(r.tvl)}</b> across ${r.ch.length} chain${r.ch.length === 1 ? '' : 's'}, <span class="${cls(r.d7)}">${pct(r.d7)}</span> over the week, ${r.age === null ? 'with an unknown listing date' : `tracked for ${r.age} days with no token`}. Priced at the ${esc(r.c || 'global')} comparable multiple of ${mult(m)} and adjusted for growth, maturity and reach, its token would be worth <b style="color:var(--amber)">${usd(r.iv)}</b> if the record held.</p>
<div class="chains">${r.ch.slice(0, 18).map((x) => `<span class="${x === pl.rt ? 'rt' : ''}">${esc(x)}${x === pl.rt ? ' · route' : ''}</span>`).join('')}${r.ch.length > 18 ? `<span>+${r.ch.length - 18}</span>` : ''}</div></div>
<div class="valuebox"><label>Implied token value</label><div class="big">${usd(r.iv)}<small>${(r.iv / r.tvl).toFixed(3)}× TVL</small></div>
<div class="rangebar"><span class="t"></span><span class="f" style="left:${P(r.lo)}%;width:${P(r.hi) - P(r.lo)}%"></span><span class="m" style="left:${P(r.iv)}%"></span></div>
<div class="lbl"><span>Low ${usd(r.lo)} · comps P25</span><span>High ${usd(r.hi)} · comps P75</span></div>
<div class="sum" style="margin-top:10px"><div><label>Board percentile</label><b class="num">top ${Math.max(1, Math.round((r.r / N) * 100))}%</b></div><div><label>Rank in ${esc(r.c || 'category')}</label><b class="num">${peers.indexOf(r) + 1} of ${peers.length}</b></div></div></div></section>
<section class="stats">
<div><label>TVL</label><b>${usd(r.tvl)}</b><small>${r.w ? 'above the ' + usd(M.floor) + ' floor' : 'below the watchlist floor'}</small></div>
<div><label>7-day change</label><b class="${cls(r.d7)}">${pct(r.d7)}</b><small>factor ${g.toFixed(3)}</small></div>
<div><label>Days without token</label><b>${r.age === null ? '—' : r.age}</b><small>since ${esc(r.lst || 'unknown')}</small></div>
<div><label>Chains</label><b>${r.ch.length}</b><small>route: ${esc(pl.rt)}</small></div>
<div><label>Drop per $1k</label><b style="color:var(--amber)">${usd(pl.k)}</b><small>${Math.round(M.constants.community_share * 100)}% community allocation</small></div>
<div><label>On ${usd(pl.sz)} position</label><b>${usd(pl.ds)}</b><small>over ${pl.hz} days</small></div></section>
<section class="cols"><div class="stack">
<div class="card"><h3>Value build-up <small>implied = TVL × multiple × growth × maturity × reach × linkage</small></h3><table class="build">${build}<tr class="tot"><td>Implied value</td><td>rank #${r.r}</td><td></td><td></td><td class="num">${usd(r.iv)}</td></tr></table></div>
<div class="card"><h3>Tokened comparables · ${esc(r.c || 'global')} <small>${ci ? ci.n + ' in snapshot' : 'none: global set'}</small></h3><table class="mini"><tr><th>Protocol</th><th>Token</th><th>Mcap</th><th>TVL</th><th>Mcap/TVL</th></tr>${(ci ? ci.peers : []).concat((ci ? ci.n : 0) < 3 ? R.mid.slice(0, 4 - (ci ? ci.n : 0)).map((p) => [p[0] + ' · median band', p[1], p[2], p[3]]) : []).map((p) => `<tr><td>${esc(p[0])}</td><td class="dim">${esc(p[1])}</td><td class="num">${usd(p[2])}</td><td class="num dim">${usd(p[3])}</td><td class="num">${mult(p[2] / p[3])}</td></tr>`).join('')}</table>
<div class="note">Model multiple ${mult(m)} (P25 ${mult(ci ? ci.lo : M.global.lo)}, P75 ${mult(ci ? ci.hi : M.global.hi)}) after winsorising and shrinking toward the global ${mult(M.global.m)}.</div></div>
<div class="card peers"><h3>Pre-token peers on the board <small>${peers.length} in ${esc(r.c || 'category')}</small></h3>${near.map((p) => `<a href="#/p/${encodeURIComponent(p.s)}" class="${p === r ? 'me' : ''}"><span class="num faint">#${p.r}</span><b>${esc(p.n)}</b><span class="num">${usd(p.iv)}</span><span class="num ${cls(p.d7)}">${pct(p.d7)}</span></a>`).join('')}</div>
</div>
<div class="card"><h3>Farm plan · ${PLAYBOOK[pl.pb]} <small>${pl.st.length} steps, each with cost and time</small></h3>
<div class="planhead"><div><label>Route</label><b>${esc(pl.rt)}</b></div><div><label>Position</label><b>${usd(pl.sz)}</b></div><div><label>Horizon</label><b>${pl.hz} days</b></div><div><label>Setup gas</label><b>${usd(pl.su[0])}–${usd(pl.su[1])}</b></div><div><label>Setup time</label><b>~${pl.sm} min</b></div></div>
<ol class="steps">${pl.st.map(([k, t, cost, time]) => `<li><p><span class="k">${esc(k)}</span>${esc(t)}</p><div class="meta2"><span class="c">${esc(cost)}</span><span class="t">${esc(time)}</span></div></li>`).join('')}</ol>
<div class="note">Position ≈ TVL ÷ 20,000 (between $500 and $25k). Gas ranges are per-transaction estimates for ${esc(pl.rt)} (${usd(pl.gas[0])}–${usd(pl.gas[1])}). Expected drop = implied value × ${Math.round(M.constants.community_share * 100)}% × your share of today's TVL.</div></div>
</section></div>`;
  }

  // ---------- method ----------
  function methodView() {
    const K = M.constants;
    const sa = Object.entries(M.set_aside || {}).map(([k, v]) => `<li>${esc(k)}: <b>${v}</b></li>`).join('');
    return `<div class="method"><div class="stack">
<div class="card"><h3>Implied value</h3><div class="formula">implied = TVL × multiple<sub>category</sub> × growth × maturity × reach × linkage</div>
<ul><li><b>multiple</b>: log mcap/TVL of the ${M.live_with_mcap} tokened protocols with a market cap, winsorised to the global P10–P90, category mean shrunk toward the global median (${mult(M.global.m)}) with <code>${K.shrink}</code> pseudo-comps, bounded ${K.multiple_floor}–${K.multiple_cap}×.</li>
<li><b>growth</b> = 1 + ${K.growth_amp} · tanh(change_7d / ${K.growth_scale}).</li>
<li><b>maturity</b> = ${K.maturity_floor} + ${K.maturity_span} · min(age, ${K.maturity_days}) / ${K.maturity_days}: days DefiLlama has tracked it with no token.</li>
<li><b>reach</b> = 1 + ${K.reach_step} · min(chains − 1, ${K.reach_cap}).</li>
<li><b>linkage</b> = ${K.linked_discount} when the brand already trades as a token in the snapshot.</li>
<li><b>range</b>: the same chain with the category's shrunk P25 and P75 multiples.</li></ul>
<p>No protocol name appears in the model: every row is priced by the same function from the snapshot's ten fields.</p></div>
<div class="card"><h3>Who is on the board</h3><p>All ${M.watchlist} watchlist slugs, plus every pre-token protocol below the ${usd(M.floor)} floor that passes the watchlist's own structural rule. ${M.live} protocols already trade a token and only serve as comparables. Set aside as products of a live token:</p><ul>${sa}</ul></div></div>
<div class="card"><h3>Comparable multiples <small>all categories</small></h3><table class="mini"><tr><th>Category</th><th>Comps</th><th>Raw median</th><th>P25</th><th>Model ×</th><th>P75</th></tr>${R.categories.map((c) => `<tr><td>${esc(c.c)}</td><td class="num">${c.n}</td><td class="num dim">${mult(c.med)}</td><td class="num dim">${mult(c.lo)}</td><td class="num" style="color:var(--amber)">${mult(c.m)}</td><td class="num dim">${mult(c.hi)}</td></tr>`).join('')}</table></div></div>`;
  }

  // ---------- render + events ----------
  function render() {
    const { page, slug, st } = parse();
    document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === (page === 'method' ? 'method' : 'board')));
    if (page === 'detail' && bySlug.has(slug)) {
      view.innerHTML = detailView(bySlug.get(slug));
      document.title = bySlug.get(slug).n + ' · Launch Radar';
    } else if (page === 'method') {
      view.innerHTML = methodView();
    } else {
      lastBoard = boardHash(st);
      view.innerHTML = boardView(st, filtered(st));
      bindBoard(st);
    }
  }
  let refocus = false;
  function go(st, keepFocus) { refocus = !!keepFocus; location.hash = boardHash(st); }
  function bindBoard(st) {
    const q = document.getElementById('q');
    let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => go(Object.assign({}, st, { q: q.value }), true), 180); });
    if (refocus) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); refocus = false; }
    for (const id of ['cat', 'chain', 'tvl']) document.getElementById(id).addEventListener('change', (e) => go(Object.assign({}, st, { [id]: e.target.value })));
    document.getElementById('grow').addEventListener('click', () => go(Object.assign({}, st, { grow: st.grow ? '' : '1' })));
    view.querySelectorAll('[data-seg]').forEach((b) => b.addEventListener('click', () => go(Object.assign({}, st, { seg: b.dataset.seg }))));
    view.querySelectorAll('th[data-sort]').forEach((th) => th.addEventListener('click', () => {
      const k = th.dataset.sort;
      go(Object.assign({}, st, { sort: k, dir: st.sort === k && st.dir === 'desc' ? 'asc' : 'desc' }));
    }));
    const reset = document.getElementById('reset');
    if (reset) reset.addEventListener('click', () => go(Object.assign({}, DEF)));
    view.querySelector('tbody').addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-slug]');
      if (tr) location.hash = '#/p/' + encodeURIComponent(tr.dataset.slug);
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { const q = document.getElementById('q'); if (q) { e.preventDefault(); q.focus(); } }
    if (e.key === 'Escape' && parse().page !== 'board') location.hash = lastBoard;
  });
  window.addEventListener('hashchange', () => { render(); if (parse().page !== 'board') window.scrollTo(0, 0); });
  chrome();
  render();
})();
