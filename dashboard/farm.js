// Protocol-specific, dated farm plans for board.json & the page (anchored to snapshot.as_of).
(function (root) {
  'use strict';
  const FARM = { hourly: 25, tbill: 0.04 }, MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const CHAINS = [
    [/^Solana$/, 0.01, 'SOL', 1], [/^Algorand$/, 0.01, 'ALGO', 1], [/^(Base|Arbitrum|Optimism|Linea|Unichain|Katana|Sophon|Manta)$/, 0.05, 'ETH', 1],
    [/^Polygon$/, 0.03, 'POL', 1], [/^Plasma$/, 0.05, 'XPL', 1], [/^Monad$/, 0.05, 'MON', 1], [/^CORE$/, 0.05, 'CORE', 1], [/^Sonic$/, 0.03, 'S', 1],
    [/^Berachain$/, 0.05, 'BERA', 1], [/^Hyperliquid L1$/, 0.02, 'HYPE', 1], [/^Avalanche$/, 0.08, 'AVAX', 1.2], [/^Binance$/, 0.12, 'BNB', 1.2],
    [/^Flare$/, 0.03, 'FLR', 1.3], [/^Tron$/, 0.45, 'TRX', 2], [/^Ethereum$/, 3.2, 'ETH', 3], [/^Bitcoin$/, 3.5, 'BTC', 4],
  ];
  const chainInfo = (c) => { const m = CHAINS.find(([re]) => re.test(c)); return m ? { tx: m[1], token: m[2], tier: m[3] } : { tx: 0.15, token: 'gas', tier: 2.2 }; };
  const PLAY = {
    curator: ['Curated vault', 0.2], basis: ['Synthetic dollar', 0.18], cdp: ['Collateralised CDP', 0.35],
    lending: ['Supply + loop', 0.35], perps: ['Perps + volume', 0.65], dex: ['LP + swaps', 0.7],
    staking: ['Stake + reuse', 0.28], rwa: ['KYC + mint RWA', 0.15], vault: ['Yield vault', 0.22],
    bridge: ['Cross-chain routes', 0.85], network: ['Ecosystem activity', 0.85],
  };
  const playbookOf = (cat) => {
    const c = cat || '';
    const id = /^(Risk Curators|Onchain Capital Allocator)$/.test(c) ? 'curator'
      : /^(Basis Trading|Stablecoin Wrapper|Dual-Token Stablecoin|Algo-Stables)$/.test(c) ? 'basis'
      : /^CDP/.test(c) ? 'cdp'
      : /^(Lending|Uncollateralized Lending|Collateral M)/.test(c) ? 'lending'
      : /^(Derivatives|Options|Prediction Market|Interest Rate|Synthetics)/.test(c) ? 'perps'
      : /^(Dexs|Liquidity Manager|OTC|Launchpad|NFT)/.test(c) ? 'dex'
      : /^(Restaking|Staking Pool|Liquid |Restaked|Anchor BTC|Decentralized BTC)/.test(c) ? 'staking'
      : /^(RWA|Payments|CeDeFi|Crypto Card|DOR|Insurance)/.test(c) ? 'rwa'
      : /^(Yield|Leveraged Farming|Farm|Options Vault|Indexes)/.test(c) ? 'vault'
      : /Bridge/.test(c) ? 'bridge' : 'network';
    return [id, ...PLAY[id]];
  };
  function usd(n) { const a = Math.abs(n), s = n < 0 ? '−$' : '$'; return a >= 1e9 ? s + (a / 1e9).toFixed(2) + 'B' : a >= 1e6 ? s + (a / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M' : a >= 1e3 ? s + (a / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k' : s + a.toFixed(a >= 10 ? 0 : 2); }
  const scheduleDate = (asOf, off) => { const d = new Date(Date.parse((asOf || '2026-11-14') + 'T00:00:00Z') + off * 86400000); return MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate(); };
  const positionSize = (tvl) => [1000, 2500, 5000, 10000, 15000, 25000].filter((x) => x <= Math.max(1000, tvl * 0.00025)).pop() || 1000;
  const horizonDays = (d) => (d === null ? 90 : d < 90 ? 120 : d < 240 ? 90 : d < 540 ? 75 : 56);

  function planFor(v, share, sizeOpt, horizonOpt, asOf = '2026-11-14') {
    const p = v.p, name = p.name, [pb, label, carry] = playbookOf(p.category), size = sizeOpt || positionSize(p.tvl_usd), horizon = horizonOpt || horizonDays(v.days), weeks = Math.max(2, Math.round(horizon / 7));
    const chains = (p.chains.length ? p.chains : ['home chain']).slice().sort((a, b) => chainInfo(a).tier - chainInfo(b).tier);
    const route = chains[0], second = chains[1] || route, ci = chainInfo(route), ci2 = chainInfo(second);
    const outflow = p.change_7d !== null && p.change_7d <= -15, exitPct = outflow ? 0.2 : 0.3, exitTvl = p.tvl_usd * (1 - exitPct);
    const drop = (v.implied * share * size) / (p.tvl_usd + size), tbillFull = size * FARM.tbill * (horizon / 365), capital = tbillFull * carry, steps = [];
    let cum = 0;
    const add = (day, dt, kind, text, txs, fee, note, min, time, risk, txUsd = ci.tx) => {
      const c = txs * txUsd + fee; cum += c;
      const parts = (txs ? [`${txs}tx×${usd(txUsd)} ${ci.token}`] : []).concat(note || []);
      steps.push({ day, dt, when: dt ? `${day} · ${dt}` : day, kind, text, usd: c, cumCost: cum, runNet: drop - cum, cost: c || !parts.length ? (c ? usd(c) : 'Free') + (parts.length ? ` (${parts.join('+')})` : '') : parts.join('+'), min, time, risk });
    };
    const asset = route === 'Bitcoin' || /BTC/.test(p.category || '') ? 'BTC' : pb === 'staking' ? ci.token : pb === 'dex' ? 'USDC+pair' : 'USDC';
    const ramp = Math.min(25, Math.max(1, size * 0.0005)), d0 = scheduleDate(asOf, 0), d1 = scheduleDate(asOf, 1), d7 = scheduleDate(asOf, 7), dEnd = scheduleDate(asOf, horizon);
    const test = outflow ? ` Start ${usd(Math.round(size * 0.1))} (${p.change_7d.toFixed(1)}% 7d outflow), scale to ${usd(size)} after 24h.` : ` Test $100 first, then size to ${usd(size)} (${((size / p.tvl_usd) * 100).toFixed(3)}% TVL).`;

    add('Day 0', d0, 'setup', `Verify ${name} contracts via DefiLlama; fund fresh ${route} wallet with ${usd(size)} ${asset} + ${usd(Math.max(2, ci.tx * 12))} ${ci.token} gas.`, 2, ramp, `${usd(ramp)} wd`, 15, '15m', 'Low');
    if (pb === 'curator') {
      add('Day 0', d0, 'enter', `Review ${name} curator fee & markets; deposit ${usd(size)} in deepest ${route} vault.${test}`, 2, 0, '', 15, '15m', 'Med');
      add('Day 7', d7, 'deepen', p.chains.length > 1 ? `Mirror 25% (${usd(size * 0.25)}) in ${name}'s ${second} vault (${p.chains.length} chains).` : `Top up ${usd(Math.round(size * 0.15))} on day 7 for repeat deposit cadence.`, 2, 0, '', 10, '10m', 'Low', ci2.tx);
    } else if (pb === 'basis') {
      const slip = size * 0.001;
      add('Day 0', d0, 'enter', `Mint ${usd(size)} of ${name}'s synthetic dollar at par on ${route} (or swap within 0.2% of $1).${test}`, 2, slip, `${usd(slip)} slip`, 15, '15m', 'Med');
      add('Day 1', d1, 'stake', `Stake full ${usd(size)} in ${name}'s staking contract so staked balance & cooldown history index.`, 2, 0, '', 10, '10m', 'Low');
    } else if (pb === 'cdp') {
      const apr = size * 0.35 * 0.025 * (horizon / 365);
      add('Day 0', d0, 'enter', `Deposit ${usd(size)} collateral into ${name} on ${route}; mint stablecoin at <=35% LTV (HF >=1.8).${test}`, 3, 0, '', 20, '20m', 'Med');
      add('Day 1', d1, 'deepen', `Park minted stablecoin in ${name}'s stability pool or top LP to stack borrow + pool points.`, 2, apr, `${usd(apr)} borrow`, 15, '15m', 'High');
    } else if (pb === 'lending') {
      const apr = size * 0.3 * 0.025 * (horizon / 365);
      add('Day 0', d0, 'enter', `Supply ${usd(size)} USDC/ETH to ${name}'s core ${route} market and enable collateral.${test}`, 2, 0, '', 12, '12m', 'Med');
      add('Day 1', d1, 'loop', `Borrow 30% LTV & resupply once (HF >=1.8 against a 25% drop); never loop twice.`, 3, apr, `${usd(apr)} borrow`, 15, '15m', 'High');
    } else if (pb === 'perps') {
      const vol = size * 3 * (horizon / 30), fees = vol * 0.0004;
      add('Day 0', d0, 'enter', `Deposit ${usd(size)} margin into ${name} on ${route} and check funding & maker tiers.${test}`, 2, 0, '', 15, '15m', 'Med');
      add(`Wks 1–${weeks}`, '', 'volume', `Run delta-neutral maker trades totalling ${usd(vol)} across ${weeks} active weeks.`, weeks * 2, fees, `${usd(fees)} fees`, weeks * 8, `8m/w×${weeks}`, 'Med');
    } else if (pb === 'dex') {
      const vol = size * 2.5 * (horizon / 30), fees = vol * 0.0005;
      add('Day 0', d0, 'enter', `Provide ${usd(size)} to ${name}'s deepest ${route} pool in a wide range.${test}`, 3, 0, '', 15, '15m', 'Med');
      add(`Wks 1–${weeks}`, '', 'volume', `Execute 1–2 swaps weekly (${usd(vol)} total); recenter LP only if price exits band.`, weeks * 2, fees, `${usd(fees)} fees`, weeks * 8, `8m/w×${weeks}`, 'Low');
    } else if (pb === 'staking') {
      add('Day 0', d0, 'enter', `Stake ${usd(size)} ${asset} via ${name} on ${route}; keep receipt token in same wallet.${test}`, 2, 0, '', 15, '15 min + unbond', 'Med');
      add('Day 7', d7, 'reuse', `Deploy receipt once as collateral/LP on a partner ${route} market${p.chains.length > 1 ? ` or bridge to ${second}` : ''}.`, 3, 0, '', 15, '15 min', 'Med');
    } else if (pb === 'rwa') {
      const tk = Math.max(size, 1000), fee = tk * 0.002;
      add('Day 0', d0, 'kyc', `Complete ${name} KYC onboarding (1–3d) with the exact ${route} wallet you will hold.`, 0, 0, '', 35, '35m+KYC', 'Low');
      add('Day 1', d1, 'mint', `Subscribe/mint ${usd(tk)} of ${name}'s tokenised asset on ${route}; hold in self-custody.`, 2, fee, `${usd(fee)} issuer`, 15, '15m', 'Low');
    } else if (pb === 'vault') {
      add('Day 0', d0, 'enter', `Check ${name} allocations & withdrawal queue; deposit ${usd(size)} in top ${route} vault.${test}`, 2, 0, '', 15, '15m', 'Med');
      add('Day 7', d7, 'deepen', p.chains.length > 1 ? `Mirror 25% into ${name}'s ${second} vault across ${p.chains.length} chains.` : `Add ${usd(Math.round(size * 0.1))} top-up in week 2 to prove active tenure.`, 2, 0, '', 10, '10m', 'Low', ci2.tx);
    } else {
      const fee = size * 0.0012;
      add('Day 0', d0, 'enter', pb === 'bridge' ? `Bridge ${usd(size)} via ${name} (${route}→${second}) and return after 7d.` : `Bridge ${usd(size)} to ${route}; run 3 native ${name} actions (swap, lend, stake).`, 3, fee, `${usd(fee)} fees`, 25, '25m', 'Med');
      add(`Wks 2–${weeks}`, '', 'cadence', `Repeat one distinct route or contract call every 2 weeks to build active-month history.`, Math.max(2, Math.round(weeks / 2)), fee * 0.5, `${usd(fee * 0.5)} fees`, Math.round(weeks * 4), '8m biwk', 'Med');
    }
    add(`Wks 1–${weeks}`, '', 'track', `Log deposit tx hashes & weekly points; track ${name} TVL (${usd(p.tvl_usd)} today) and TGE news.`, 0, 0, '', weeks * 4, `4m/w×${weeks}`, 'Low');
    add('Any day', '', 'exit', `Exit if TVL falls below ${usd(exitTvl)} (−${Math.round(exitPct * 100)}%${outflow ? ', tightened for outflow' : ''}), withdrawals pause, or no retro drop.`, 2, 0, '', 10, '10m', 'Low');
    add(`Day ${horizon}`, dEnd, 'claim', `Unwind ${dEnd} (${horizon}d hold; ${v.days === null ? 'listing unknown' : v.days + 'd no token'}). Claim via official link on TGE.`, 2, 0, `${usd(capital)} cap`, 15, '15m', 'Med');

    const cash = steps.reduce((s, x) => s + x.usd, 0), hours = steps.reduce((s, x) => s + x.min, 0) / 60, net = drop - cash - capital, perHour = net / hours;
    steps[steps.length - 1].runNet = net;
    return { playbook: pb, label, route, token: ci.token, txUsd: ci.tx, size, horizon, weeks, asOf, drop, cash, capital, tbillFull, carry, hours, net, perHour, even: ((cash + capital) * (p.tvl_usd + size)) / (v.implied * size), verdict: perHour >= FARM.hourly ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP', exitTvl, outflow, steps };
  }

  const stepText = (s) => `[${s.when}] ${s.text} Cost: ${s.cost}. Time: ${s.time}. Risk: ${s.risk}.`;
  root.Radar = Object.assign(root.Radar || {}, { FARM, planFor, positionSize, horizonDays, scheduleDate, stepText, usd });
})(typeof window !== 'undefined' ? window : globalThis);
