// Farm plans for board.json and the page: a dated schedule (day 0 = snapshot day), a deposit sized to the
// protocol, every step with its cost, time and running net.
(function (root) {
'use strict';
// A farm must clear $25/h of work after every cost; a deposit is at most 0.05% of TVL (depth).
const FARM = { hourly: 25, tbill: 0.04, depth: 0.0005, sizes: [1000, 2500, 5000, 10000, 15000, 25000], weeks: [4, 8, 13, 26] };
// Gas per tx in USD [low, high] and route tier; the route is the protocol's lowest-tier chain.
const GAS = [
  [/^(Base|Arbitrum|Optimism|Solana|Hyperliquid L1|Plasma|Monad|Sonic|Berachain|Linea|Unichain|Katana|Avalanche|Binance|Polygon)$/, [0.01, 0.3], 1],
  [/^Ethereum$/, [2, 9], 3],
  [/^Bitcoin$/, [1.5, 6], 4],
];
const gasFor = (chain) => { const g = GAS.find(([re]) => re.test(chain)); return g ? { gas: g[1], tier: g[2] } : { gas: [0.02, 0.5], tier: 2.5 }; };
// Playbook by sector; carry is the share of a T-bill's yield the deposit gives up.
const PLAYBOOKS = { Yield: ['vault', 'Vault deposit', 0.2], Credit: ['lending', 'Supply + loop', 0.35], Trading: ['dex', 'LP + volume', 0.75], Staking: ['staking', 'Stake + reuse', 0.3], 'Real-world': ['rwa', 'KYC + mint', 0.15] };
const playbookOf = (cat) => PLAYBOOKS[root.Radar.sectorOf(cat)] || (/Bridge/.test(cat || '') ? ['bridge', 'Bridge routes', 1] : ['network', 'Chain activity', 1]);
// Risk caps the deposit: under 180 days or $15M TVL is High, under a year or $50M Med; no date counts as old.
const riskOf = (v) => ((v.days ?? 999) < 180 || v.p.tvl_usd < 15e6 ? ['High', 5000] : (v.days ?? 999) < 365 || v.p.tvl_usd < 5e7 ? ['Med', 10000] : ['Low', 25000]);

function usd(n) { // shared with the page
  const a = Math.abs(n), s = n < 0 ? '−$' : '$';
  if (a >= 1e9) return s + (a / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return s + (a / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
  if (a >= 1e3) return s + (a / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k';
  return s + a.toFixed(a >= 10 ? 0 : 2);
}
const MON = 'JanFebMarAprMayJunJulAugSepOctNovDec';
const dateOf = (v, d) => { const t = new Date(Date.parse(v.asOf + 'T00:00:00Z') + d * 864e5); return t.getUTCDate() + ' ' + MON.substr(t.getUTCMonth() * 3, 3); };

// One plan at a given deposit and holding time. The drop is pro rata to dollar-days: the community share of the
// implied value, times this deposit's share of TVL, times its days over the counted days (the days tracked with
// no token, one 180-day points season at most, or the hold if longer).
function build(v, share, size, horizon) {
  const p = v.p, name = p.name, [pb, label, carry] = playbookOf(p.category);
  const chains = (p.chains.length ? p.chains : ['its home chain']).slice().sort((a, b) => gasFor(a).tier - gasFor(b).tier);
  const route = chains[0], second = chains[1] || route, gas = gasFor(route).gas, tracked = Math.min(180, v.days ?? 180);
  const weeks = Math.floor((horizon - 1) / 7), counted = Math.max(tracked, horizon);
  const drop = (v.implied * share * size * horizon) / (p.tvl_usd * counted), capital = size * FARM.tbill * carry * (horizon / 365);
  const steps = [];
  // A step: when, the action, its txs at mid-range gas plus any fee, minutes of work, risk.
  const step = (day, at, kind, text, txs, fee, feeNote, min, time, risk, g = gas) => {
    const tx = (g[0] + g[1]) / 2, c = txs * tx + fee, how = (txs ? [`${txs} tx at ${usd(tx)}`] : []).concat(feeNote || []).join(' + ');
    steps.push({ day, at, kind, text, how, usd: c, min, time, risk });
  };
  const asset = route === 'Bitcoin' || /BTC/.test(p.category || '') ? 'BTC' : pb === 'staking' ? 'the native asset' : pb === 'dex' ? 'USDC and the pair asset' : 'USDC';
  step('Day 0', 0, 'fund', `Withdraw ${usd(size)} of ${asset} from an exchange to a fresh wallet on ${route}, one wallet per protocol.`, 1, size * 0.001, `${usd(size * 0.001)} withdrawal`, 15, '15 min', 'Low');
  if (pb === 'vault') {
    step('Day 0', 0, 'enter', `Deposit ${usd(size)} into ${name}'s largest stablecoin vault on ${route}; check its withdrawal queue first.`, 2, 0, '', 15, '15 min', 'Med');
    step('Day 1', 1, 'boost', p.chains.length > 1 ? `Move 30% into a ${name} vault on ${second}, so the wallet shows use across its ${p.chains.length} chains.` : `Re-deposit the first day's yield: point schemes weight tenure.`, 2, 0, '', 10, '10 min', 'Low', gasFor(second).gas);
  } else if (pb === 'lending') {
    const apr = size * 0.35 * 0.03 * (horizon / 365);
    step('Day 0', 0, 'enter', `Supply ${usd(size)} of USDC to ${name} on ${route} and enable it as collateral.`, 2, 0, '', 10, '10 min', 'Med');
    step('Day 1', 1, 'boost', `Borrow at 35% LTV and resupply once; a health factor above 1.8 survives a 25% drawdown.`, 3, apr, `${usd(apr)} net interest`, 15, '15 min', 'High');
  } else if (pb === 'dex') {
    const fees = size * 4 * 0.0005 * (horizon / 30);
    step('Day 0', 0, 'enter', `Provide ${usd(size)} to ${name}'s deepest stable or blue-chip pool on ${route}, in a week-wide range.`, 3, 0, '', 15, '15 min', 'Med');
    step(`Days 1–${horizon}`, 1, 'boost', `Swap ${usd(size * 4)} a month through ${name} in 8 trades; DEX point schemes score volume and active days.`, Math.round((8 * horizon) / 30), fees, `${usd(fees)} swap fees`, 2 * Math.round((8 * horizon) / 30), '2 min a swap', 'Low');
  } else if (pb === 'staking') {
    step('Day 0', 0, 'enter', `Stake ${usd(size)} of ${asset} through ${name} on ${route} and keep the receipt token in the same wallet.`, 2, 0, '', 15, '15 min', 'Med');
    step('Day 1', 1, 'boost', `Use the receipt token once as collateral or LP, so the wallet shows DeFi use.`, 3, 0, '', 15, '15 min', 'Med');
  } else if (pb === 'rwa') {
    const fee = size * 0.0025;
    step('Day 0', 0, 'enter', `Start ${name}'s onboarding (KYC where required); once cleared, mint or subscribe ${usd(size)} on ${route}.`, 2, fee, `${usd(fee)} issuer fee`, 60, '1 h; KYC 1–3 days', 'Low');
    step('Day 30', 30, 'boost', `Subscribe again from the same wallet, a small top-up, to show tenure and repeat use.`, 2, 0, '', 10, '10 min', 'Low');
  } else {
    const fee = size * 0.0015;
    step('Day 0', 0, 'enter', pb === 'bridge' ? `Bridge ${usd(size)} through ${name} from ${route} to ${second}.` : `Bridge ${usd(size)} to ${route} and use ${name}'s native staking or the largest app it lists.`, 3, fee, `${usd(fee)} bridge fee`, 30, '30 min', 'Med');
    step('Day 14', 14, 'boost', pb === 'bridge' ? `Bridge back on a different route: distinct routes and months count more than size.` : `Use two more of its apps (swap, lend), so the wallet reads as a user.`, 6, fee, `${usd(fee)} fees`, 30, '30 min', 'Med');
  }
  step(`Weekly ×${weeks}`, 7, 'track', `Check the points page, token news and ${name}'s TVL against the exit line; log the balance.`, 0, 0, '', 5 * weeks, `5 min ×${weeks}`, 'Low');
  step('Any day', null, 'guard', `Exit early, as on day ${horizon}, if TVL falls below ${usd(p.tvl_usd * 0.7)} (30% under today) or a token launches with nothing for depositors.`, 0, 0, '', 0, '—', 'Low');
  step(`Day ${horizon}`, horizon, 'exit', `Withdraw and send ${usd(size)} back to the exchange. ${horizon} days is ${Math.round((100 * horizon) / counted)}% of the ${counted} counted days (${tracked} tracked, a 180-day season at most).`, 2, 0, '', 15, '15 min', 'Low');
  step('On a token', null, 'claim', `Claim on day one and sell enough to cover the plan's costs: ${share * 100}% of ${usd(v.implied)} implied × your ${(100 * size / p.tvl_usd).toFixed(4)}% of TVL × ${horizon}/${counted} days ≈ ${usd(drop)}.`, 1, 0, '', 10, '10 min', 'Med');
  // Running net: cash costs as they fall, capital time at the exit, the expected drop at the claim.
  let run = 0;
  for (const s of steps) {
    const k = s.kind === 'exit' ? capital : 0;
    if (k) s.how += ` + ${usd(k)} capital time (${carry * 100}% of a 4% T-bill)`;
    s.all = s.usd + k; s.cost = s.all ? `${usd(s.all)} (${s.how})` : 'Free';
    run += (s.kind === 'claim' ? drop : 0) - s.all; s.net = run;
  }
  const cash = steps.reduce((s, x) => s + x.usd, 0), hours = steps.reduce((s, x) => s + x.min, 0) / 60, net = drop - cash - capital;
  const verdict = net / hours >= FARM.hourly ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
  return { playbook: pb, label, route, gas, size, horizon, counted, drop, cash, capital, carry, hours, net, perHour: net / hours, verdict, steps };
}

const best = (plans) => plans.reduce((a, o) => (o.perHour > a.perHour ? o : a));
// planFor(v, share): the smallest deposit under the depth and risk caps whose best hold clears $25/h; else the
// deposit and hold with the best net. A given size or horizon is kept.
function planFor(v, share, size, horizon) {
  const [risk, rcap] = riskOf(v), cap = Math.max(1000, Math.min(rcap, v.p.tvl_usd * FARM.depth));
  const at = (z) => (horizon ? build(v, share, z, horizon) : best(FARM.weeks.map((w) => build(v, share, z, w * 7))));
  const opts = size ? [at(size)] : FARM.sizes.filter((z) => z <= cap).map(at);
  const pick = opts.find((o) => o.verdict === 'FARM') || opts.reduce((a, o) => (o.net > a.net ? o : a));
  const why = pick.verdict === 'FARM' ? `the smallest that clears $${FARM.hourly}/h` : pick.net > 0 ? `best net; none clears $${FARM.hourly}/h` : 'least loss; none pays';
  return Object.assign(pick, { risk, rcap, cap, why });
}

// One board.json string per step: when, the action, then its cost, time and the running net.
const stepText = (s) => `${s.day}: ${s.text} Cost: ${s.cost}. Time: ${s.time}. Running net: ${usd(s.net)}.`;

root.Radar = Object.assign(root.Radar || {}, { FARM, planFor, stepText, usd, dateOf });
})(typeof window !== 'undefined' ? window : globalThis);
