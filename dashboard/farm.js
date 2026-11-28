// Farm plans, shared by main.ts (board.json's farm_steps) and the page, built from the protocol's record:
// sector picks the playbook, chains pick the cheapest route and its gas, TVL sizes the position and the exit
// line, age sets the horizon, implied value prices the drop. Each step has a dollar cost, a time and a risk.
(function (root) {
  'use strict';
  // Gas per transaction in USD [low, high] and route tier: 1 cheap deep L2s and L1s, 2.5 any other chain,
  // 3 Ethereum, 4 Bitcoin. The route is the lowest tier the protocol lists.
  const GAS = [
    [/^(Base|Arbitrum|Optimism|Solana|Hyperliquid L1|Plasma|Monad|Sonic|Berachain|Linea|Unichain|Katana|Avalanche|Binance|Polygon)$/, [0.01, 0.3], 1],
    [/^Ethereum$/, [2, 9], 3],
    [/^Bitcoin$/, [1.5, 6], 4],
  ];
  const gasFor = (chain) => { const g = GAS.find(([re]) => re.test(chain)); return g ? { gas: g[1], tier: g[2] } : { gas: [0.02, 0.5], tier: 2.5 }; };
  const byTier = (chains) => chains.slice().sort((a, b) => gasFor(a).tier - gasFor(b).tier);

  // The playbook follows the model's sector: how a protocol takes deposits decides how it is farmed.
  const PLAYBOOKS = { Yield: ['vault', 'Vault deposit'], Credit: ['lending', 'Supply + loop'], Trading: ['dex', 'LP + volume'], Staking: ['staking', 'Stake + reuse'], 'Real-world': ['rwa', 'KYC + mint'] };
  const playbookOf = (cat) => PLAYBOOKS[root.Radar.sectorOf(cat)] || (/Bridge/.test(cat || '') ? ['bridge', 'Bridge routes'] : ['network', 'Chain activity']);

  function usd(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
    if (n >= 1e4) return '$' + Math.round(n / 1e3) + 'k';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'k';
    return '$' + (n >= 10 ? Math.round(n) : n.toFixed(2));
  }

  // Position: about 1/20,000th of TVL so the deposit never moves the pool, on a $500–$25k ladder.
  const positionSize = (tvl) => [500, 1000, 2500, 5000, 10000, 25000].filter((x) => x <= Math.max(500, tvl / 20000)).pop();
  // Horizon: a young protocol needs a full points season; one long tracked with no token gets a shorter watch.
  const horizonDays = (age) => (age === null ? 120 : age < 120 ? 180 : age < 365 ? 120 : age < 730 ? 90 : 60);

  function planFor(v, MODEL) {
    const p = v.p, name = p.name;
    const [pb, label] = playbookOf(p.category);
    const chains = byTier(p.chains.length ? p.chains : ['its home chain']);
    const route = chains[0], second = chains[1] || route;
    const gas = gasFor(route).gas, gas2 = gasFor(second).gas;
    const size = positionSize(p.tvl_usd), horizon = horizonDays(v.age);
    const perK = (v.implied * MODEL.community_share * 1000) / p.tvl_usd;
    const drop = perK * (size / 1000);
    const steps = [];
    // usd is the step's expected cash cost: transactions at mid-range gas plus any fee in dollars.
    const step = (kind, text, txs, fee, feeNote, time, risk, why, g) => {
      const gg = g || gas, cost = txs * (gg[0] + gg[1]) / 2 + fee;
      const parts = [];
      if (txs) parts.push(`${usd(txs * gg[0])}–${usd(txs * gg[1])} gas`);
      if (feeNote) parts.push(feeNote);
      steps.push({ kind, text, cost: parts.join(' + ') || 'Free', usd: cost, time, risk, why });
    };
    const asset = route === 'Bitcoin' || /BTC/.test(p.category || '') ? 'BTC' : pb === 'staking' ? 'the native asset' : pb === 'dex' ? 'USDC and the pair asset' : 'USDC';
    const onramp = size * 0.001;
    step('fund', `Fund a fresh wallet on ${route} with ${usd(size)} of ${asset}; one wallet per protocol keeps ${name}'s activity clean for a snapshot.`,
      1, onramp + (route === 'Ethereum' ? 0 : 0.5), `${usd(onramp)} on-ramp (0.1%)`, '15–30 min', 'Low', 'bridge and on-ramp only');
    if (pb === 'vault') {
      step('enter', `Deposit ${usd(size)} into ${name}'s largest stablecoin vault on ${route}; read its market allocations and withdrawal queue before signing.`, 2, 0, '', '10 min', 'Med', 'curator picks the markets; a bad market loses principal');
      step('boost', p.chains.length > 1 ? `Move 30% into a second ${name} vault on ${second}: the wallet then shows breadth across its ${p.chains.length} chains.` : `Top up 25% after week one; tenure and size are what points programs weight most.`, 2, 0, '', '10 min', 'Low', 'same vault risk, smaller amount', gas2);
    } else if (pb === 'lending') {
      const apr = size * 0.35 * 0.03 * (horizon / 365);
      step('enter', `Supply ${usd(size)} of USDC or ETH to ${name} on ${route} and enable it as collateral.`, 2, 0, '', '10 min', 'Med', 'oracle or bad-debt event on the market');
      step('boost', `Borrow 35% LTV and resupply once; keep the health factor above 1.8 so a 25% drawdown cannot liquidate it.`, 3, apr, `~${usd(apr)} net borrow interest`, '15 min', 'High', 'liquidation if collateral falls ~45%');
    } else if (pb === 'dex') {
      const fees = size * 4 * 0.0005 * (horizon / 30);
      step('enter', `Provide ${usd(size)} to ${name}'s deepest stable or blue-chip pool on ${route}, in a range wide enough to stay in for a week.`, 3, 0, '', '15 min', 'Med', 'impermanent loss if the pair diverges');
      step('boost', `Trade ${usd(size * 4)} a month over 6–10 swaps or position changes; DEX point schemes score volume and active days.`, 8 * horizon / 30, fees, `~${usd(fees)} swap fees`, '20 min a week', 'Low', 'fees only; slippage on thin pairs');
    } else if (pb === 'staking') {
      step('enter', `Stake ${usd(size)} of ${asset} through ${name} on ${route} and keep the receipt token in the same wallet.`, 2, 0, '', '10 min; unbonding takes days', 'Med', 'slashing and unbonding delay');
      step('boost', `Use the receipt token once as collateral or LP so the wallet shows both stake time and DeFi use.`, 3, 0, '', '15 min', 'Med', 'adds a second protocol\'s risk');
    } else if (pb === 'rwa') {
      const fee = Math.max(size, 1000) * 0.0025;
      step('enter', `Complete ${name}'s onboarding (KYC where required), then mint or subscribe ${usd(Math.max(size, 1000))} on ${route}.`, 2, fee, `~${usd(fee)} issuer fee (0–0.5%)`, '1–3 days KYC, 10 min mint', 'Low', 'issuer and redemption-queue risk');
      step('boost', `Hold the token in your own wallet, not an exchange, and subscribe again a month later to show tenure and repeat use.`, 2, 0, '', '10 min', 'Low', 'same issuer exposure');
    } else if (pb === 'bridge') {
      const fee = size * 0.00075 * 4;
      step('enter', `Bridge ${usd(size)} through ${name} from ${route} to ${second}, and back a week later.`, 2, fee / 2, `~${usd(fee / 2)} bridge fees`, '10–30 min a leg', 'Med', 'funds in transit during each leg');
      step('boost', `Repeat a round trip every two weeks on a new route; distinct routes and months count more than one large transfer.`, 4, fee / 2, `~${usd(fee / 2)} fees`, '20 min every 2 weeks', 'Low', 'small amounts per trip');
    } else {
      step('enter', `Bridge ${usd(size)} to ${route} and put it to work in ${name}'s native staking or the largest app it lists.`, 3, 0.5, 'bridge fee', '20–40 min', 'Med', 'new-chain bridge and app risk');
      step('boost', `Use three of its apps in the first month (swap, lend, stake) so the wallet reads as a user, not a parked deposit.`, 6, 0, '', '30 min', 'Med', 'three app contracts');
    }
    step('track', `Log the deposit block and screenshot the points page; check weekly for a points season, snapshot date or token announcement.`, 0, 0, '', '5 min a week', 'Low', 'none');
    step('hold', `Hold ${horizon} days (${v.age === null ? 'listing date unknown' : v.age + ' days tracked with no token'}): at ${usd(v.implied)} implied and a ${Math.round(MODEL.community_share * 100)}% community share, ${usd(size)} earns about ${usd(drop)}.`, 0, 0, 'opportunity cost only', `${horizon} days`, 'Med', 'no token may ever launch');
    step('exit', `Exit if TVL falls below ${usd(p.tvl_usd * 0.7)} (30% under today's ${usd(p.tvl_usd)})${p.change_7d !== null && p.change_7d < -10 ? `, sooner if the ${p.change_7d.toFixed(1)}% weekly outflow continues` : ''}, or if a token launches with no retroactive allocation.`, 2, 0, '', '10 min', 'Low', 'caps the downside');
    step('claim', `If a token is announced, claim on day one and sell at least enough to cover this plan's ${usd(steps.reduce((s, x) => s + x.usd, 0))} of costs within the first week.`, 1, 0, '', '10 min', 'Med', 'launch-week price swings');
    const cost = steps.reduce((s, x) => s + x.usd, 0);
    return { playbook: pb, label, route, gas, size, horizon, perK, drop, cost, net: drop - cost, steps, minutes: pb === 'rwa' ? 60 : 45 };
  }

  // One board.json string per step: the action, then its cost, time and risk.
  const stepText = (s) => `${s.text} Cost: ${s.cost}. Time: ${s.time}. Risk: ${s.risk}, ${s.why}.`;

  root.Radar = Object.assign(root.Radar || {}, { planFor, stepText, fmtUsd: usd });
})(typeof window !== 'undefined' ? window : globalThis);
