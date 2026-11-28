// Farm plans for board.json and the page: sector picks the playbook, chains the cheapest route, TVL the
// position, age the horizon. Each step has a cost, minutes and a risk; the plan ends in a verdict after
// gas, fees and the yield the capital gives up.
(function (root) {
  'use strict';
  const FARM = { hourly: 25, tbill: 0.04 }; // a farm must beat $25 an hour of work after every cost
  // Gas per transaction in USD [low, high] and route tier: cheap deep chains 1, any other 2.5, Ethereum 3,
  // Bitcoin 4. The route is the lowest tier the protocol lists.
  const GAS = [
    [/^(Base|Arbitrum|Optimism|Solana|Hyperliquid L1|Plasma|Monad|Sonic|Berachain|Linea|Unichain|Katana|Avalanche|Binance|Polygon)$/, [0.01, 0.3], 1],
    [/^Ethereum$/, [2, 9], 3],
    [/^Bitcoin$/, [1.5, 6], 4],
  ];
  const gasFor = (chain) => { const g = GAS.find(([re]) => re.test(chain)); return g ? { gas: g[1], tier: g[2] } : { gas: [0.02, 0.5], tier: 2.5 }; };
  // Playbook by sector, and its carry: the share of a T-bill's yield the deposit gives up while it farms.
  const PLAYBOOKS = { Yield: ['vault', 'Vault deposit', 0.2], Credit: ['lending', 'Supply + loop', 0.35], Trading: ['dex', 'LP + volume', 0.75], Staking: ['staking', 'Stake + reuse', 0.3], 'Real-world': ['rwa', 'KYC + mint', 0.15] };
  const playbookOf = (cat) => PLAYBOOKS[root.Radar.sectorOf(cat)] || (/Bridge/.test(cat || '') ? ['bridge', 'Bridge routes', 1] : ['network', 'Chain activity', 1]);

  function usd(n) {
    const a = Math.abs(n), s = n < 0 ? '−$' : '$';
    if (a >= 1e9) return s + (a / 1e9).toFixed(1) + 'B';
    if (a >= 1e6) return s + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
    if (a >= 1e4) return s + Math.round(a / 1e3) + 'k';
    if (a >= 1e3) return s + (a / 1e3).toFixed(1) + 'k';
    return s + (a >= 10 ? Math.round(a) : a.toFixed(2));
  }
  // Position: 0.05% of TVL, so it never moves the pool, on a $500–$25k ladder.
  const positionSize = (tvl) => [500, 1000, 2500, 5000, 10000, 25000].filter((x) => x <= Math.max(500, tvl * 0.0005)).pop();
  // Horizon: a young protocol needs a full points season; one long tracked with no token gets a shorter watch.
  const horizonDays = (d) => (d === null ? 120 : d < 120 ? 180 : d < 365 ? 120 : d < 730 ? 90 : 60);

  function planFor(v, share) {
    const p = v.p, name = p.name, [pb, label, carry] = playbookOf(p.category);
    const chains = (p.chains.length ? p.chains : ['its home chain']).slice().sort((a, b) => gasFor(a).tier - gasFor(b).tier);
    const route = chains[0], second = chains[1] || route, gas = gasFor(route).gas;
    const size = positionSize(p.tvl_usd), horizon = horizonDays(v.days), weeks = Math.round(horizon / 7);
    const drop = (v.implied * share * size) / p.tvl_usd;
    const steps = [];
    // A step's cash cost is its transactions at mid-range gas plus any fee in dollars.
    const step = (kind, text, txs, fee, feeNote, min, time, risk, why, g = gas) => {
      const parts = (txs ? [`${usd(txs * g[0])}–${usd(txs * g[1])} gas`] : []).concat(feeNote ? [feeNote] : []);
      steps.push({ kind, text, cost: parts.join(' + ') || 'Free', usd: (txs * (g[0] + g[1])) / 2 + fee, min, time, risk, why });
    };
    const asset = route === 'Bitcoin' || /BTC/.test(p.category || '') ? 'BTC' : pb === 'staking' ? 'the native asset' : pb === 'dex' ? 'USDC and the pair asset' : 'USDC';
    step('fund', `Fund a fresh wallet on ${route} with ${usd(size)} of ${asset}; one wallet per protocol keeps ${name}'s record clean for a snapshot.`, 1, size * 0.001, `${usd(size * 0.001)} on-ramp`, 20, '20 min', 'Low', 'on-ramp and bridge only');
    if (pb === 'vault') {
      step('enter', `Deposit ${usd(size)} into ${name}'s largest stablecoin vault on ${route}; read its market allocations and withdrawal queue first.`, 2, 0, '', 15, '15 min', 'Med', 'a bad market the curator picked loses principal');
      step('boost', p.chains.length > 1 ? `Move 30% into a ${name} vault on ${second}, so the wallet shows breadth across its ${p.chains.length} chains.` : `Top up 25% after week one: tenure and size are what point schemes weight.`, 2, 0, '', 10, '10 min', 'Low', 'same vault risk, smaller amount', gasFor(second).gas);
    } else if (pb === 'lending') {
      const apr = size * 0.35 * 0.03 * (horizon / 365);
      step('enter', `Supply ${usd(size)} of USDC or ETH to ${name} on ${route} and enable it as collateral.`, 2, 0, '', 10, '10 min', 'Med', 'oracle or bad-debt event');
      step('boost', `Borrow at 35% LTV and resupply once; keep the health factor above 1.8 so a 25% drawdown cannot liquidate it.`, 3, apr, `${usd(apr)} net borrow interest`, 15, '15 min', 'High', 'liquidation if collateral falls ~45%');
    } else if (pb === 'dex') {
      const fees = size * 4 * 0.0005 * (horizon / 30);
      step('enter', `Provide ${usd(size)} to ${name}'s deepest stable or blue-chip pool on ${route}, in a range wide enough to stay in for a week.`, 3, 0, '', 15, '15 min', 'Med', 'impermanent loss if the pair diverges');
      step('boost', `Trade ${usd(size * 4)} a month in 6–10 swaps; DEX point schemes score volume and active days.`, Math.round((8 * horizon) / 30), fees, `${usd(fees)} swap fees`, 10 * weeks, '10 min a week', 'Low', 'fees and slippage only');
    } else if (pb === 'staking') {
      step('enter', `Stake ${usd(size)} of ${asset} through ${name} on ${route} and keep the receipt token in the same wallet.`, 2, 0, '', 15, '15 min; unbonding takes days', 'Med', 'slashing and unbonding delay');
      step('boost', `Use the receipt token once as collateral or LP, so the wallet shows stake time and DeFi use.`, 3, 0, '', 15, '15 min', 'Med', "adds a second protocol's risk");
    } else if (pb === 'rwa') {
      const fee = Math.max(size, 1000) * 0.0025;
      step('enter', `Complete ${name}'s onboarding (KYC where required), then mint or subscribe ${usd(Math.max(size, 1000))} on ${route}.`, 2, fee, `${usd(fee)} issuer fee`, 60, '1–3 days KYC, 1 h of work', 'Low', 'issuer and redemption-queue risk');
      step('boost', `Hold the token in your own wallet and subscribe again a month later, to show tenure and repeat use.`, 2, 0, '', 10, '10 min', 'Low', 'same issuer exposure');
    } else {
      const fee = size * 0.0015;
      step('enter', pb === 'bridge' ? `Bridge ${usd(size)} through ${name} from ${route} to ${second}, and back a week later.` : `Bridge ${usd(size)} to ${route} and use ${name}'s native staking or the largest app it lists.`, 3, fee, `${usd(fee)} bridge fees`, 30, '30 min', 'Med', 'funds in transit; new-chain app risk');
      step('boost', pb === 'bridge' ? `Repeat a round trip every two weeks on a new route: distinct routes and months count more than size.` : `Use three of its apps in the first month (swap, lend, stake), so the wallet reads as a user.`, 6, fee, `${usd(fee)} fees`, 30, '30 min', 'Med', 'small amounts per trip');
    }
    step('track', `Log the deposit block and screenshot the points page; check weekly for a season, snapshot date or token news.`, 0, 0, '', 5 * weeks, '5 min a week', 'Low', 'none');
    step('hold', `Hold ${horizon} days (${v.days === null ? 'listing date unknown' : v.days + ' days listed with no token'}). At ${usd(v.implied)} implied and a ${share * 100}% community share, ${usd(size)} earns about ${usd(drop)}.`, 0, 0, '', 0, `${horizon} days`, 'Med', 'no token may ever launch');
    step('exit', `Exit if TVL falls below ${usd(p.tvl_usd * 0.7)} (30% under today), or if a token launches with no retroactive allocation.`, 2, 0, '', 10, '10 min', 'Low', 'caps the downside');
    step('claim', `If a token is announced, claim on day one and sell at least enough to cover the plan's costs within the week.`, 1, 0, '', 10, '10 min', 'Med', 'launch-week price swings');
    const cash = steps.reduce((s, x) => s + x.usd, 0), capital = size * FARM.tbill * carry * (horizon / 365);
    const hours = steps.reduce((s, x) => s + x.min, 0) / 60, net = drop - cash - capital;
    const verdict = net / hours >= FARM.hourly ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
    return { playbook: pb, label, route, gas, size, horizon, drop, cash, capital, carry, hours, net, perHour: net / hours, verdict, steps };
  }

  // One board.json string per step: the action, then its cost, time and risk.
  const stepText = (s) => `${s.text} Cost: ${s.cost}. Time: ${s.time}. Risk: ${s.risk}, ${s.why}.`;

  root.Radar = Object.assign(root.Radar || {}, { FARM, planFor, stepText });
})(typeof window !== 'undefined' ? window : globalThis);
