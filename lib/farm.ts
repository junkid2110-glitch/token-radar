// Farm plans: concrete steps with what each costs and how long it takes.
//
// A plan is assembled from the protocol's own record: its category picks the playbook, its chains pick the
// cheapest route (and the gas each transaction costs there), its TVL sizes the position and sets the exit
// trigger, its age sets the holding horizon, and the implied value prices the expected drop.

import { MODEL, type Valued } from './model.ts';

export interface Step {
  kind: 'fund' | 'enter' | 'boost' | 'track' | 'hold' | 'exit' | 'claim';
  text: string;
  cost: string;
  time: string;
}

export interface Plan {
  playbook: string;
  route: string;
  gas: [number, number];
  size: number;
  horizon: number;
  setup_usd: [number, number];
  setup_min: number;
  drop_per_1k: number;
  drop_on_size: number;
  steps: Step[];
}

/** Gas per transaction in USD on each chain family, low and high. */
/** Tier orders the route choice: 1 deep, cheap DeFi venues; 2 other low-fee chains; 3 Ethereum; 4 Bitcoin. */
const GAS: Array<[RegExp, [number, number], number]> = [
  [/^(Base|Arbitrum|Optimism|Solana|Hyperliquid L1|Plasma|Monad|Sonic|Berachain|Linea|Unichain|Katana|Avalanche|Binance|Polygon)$/, [0.01, 0.3], 1],
  [/^(Sui|Aptos|TON|Tron|Stellar|Ripple|Near|Algorand|Hedera|Scroll|zkSync Era|Blast|Mode|Ink|Soneium|Mantle|MegaETH|Robinhood Chain|Celo|Gnosis|Flare|Sei|Kava|Core|Hemi|Rootstock|Starknet|Cardano|Sui)$/, [0.01, 0.5], 2],
  [/^Ethereum$/, [2, 9], 3],
  [/^Bitcoin$/, [1.5, 6], 4],
];

function gasFor(chain: string): { gas: [number, number]; tier: number } {
  for (const [re, gas, tier] of GAS) if (re.test(chain)) return { gas, tier };
  return { gas: [0.05, 0.6], tier: 2.5 };
}

/** The route: the cheapest chain the protocol counts TVL on, Ethereum only when nothing cheaper is listed. */
function pickRoute(chains: string[]): { chain: string; gas: [number, number] } {
  if (chains.length === 0) return { chain: 'its home chain', gas: [0.05, 0.6] };
  let best = chains[0]!;
  let bestGas = gasFor(best);
  for (const c of chains.slice(1)) {
    const g = gasFor(c);
    if (g.tier < bestGas.tier) {
      best = c;
      bestGas = g;
    }
  }
  return { chain: best, gas: bestGas.gas };
}

const PLAYBOOK: Array<[string, RegExp]> = [
  ['vault', /^(Risk Curators|Onchain Capital Allocator|Yield|Yield Aggregator|Basis Trading|Stablecoin Wrapper|Liquidity Manager|Leveraged Farming|Farm|Options Vault|Indexes)$/],
  ['lending', /^(Lending|CDP|CDP Manager|Uncollateralized Lending|Collateral Markets|Collateral Management|Algo-Stables|Dual-Token Stablecoin)$/],
  ['dex', /^(Dexs|Derivatives|Options|Prediction Market|Interest Rate Derivatives|OTC Marketplace|Synthetics|Launchpad)$/],
  ['staking', /^(Liquid Staking|Staking Pool|Restaking|Liquid Restaking|Restaked BTC|Anchor BTC|Decentralized BTC)$/],
  ['rwa', /^(RWA|CeDeFi|Payments|Crypto Card Issuer|Stablecoin Issuer)$/],
  ['bridge', /^(Bridge|Canonical Bridge|Cross Chain Bridge)$/],
];

function playbookOf(category: string | null): string {
  for (const [name, re] of PLAYBOOK) if (re.test(category ?? '')) return name;
  return 'network';
}

const usd = (n: number): string => {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e4) return `$${Math.round(n / 1e3)}k`;
  if (n >= 1000) return `$${(n / 1e3).toFixed(1)}k`;
  if (n >= 10) return `$${Math.round(n)}`;
  return `$${n.toFixed(2)}`;
};
const gasText = (g: [number, number], txs: number): string => `${usd(g[0] * txs)}–${usd(g[1] * txs)} gas`;

/** A round position size: about 1/20,000th of TVL, between $500 and $25,000, on a 1-2.5-5 ladder. */
function positionSize(tvl: number): number {
  const raw = Math.min(25_000, Math.max(500, tvl / 20_000));
  const ladder = [500, 1000, 2500, 5000, 10_000, 25_000];
  let pick = ladder[0]!;
  for (const x of ladder) if (x <= raw) pick = x;
  return pick;
}

/** Days to hold: young protocols need a full points season, long-tokenless ones a shorter watch. */
function horizonDays(age: number | null): number {
  if (age === null) return 120;
  if (age < 120) return 180;
  if (age < 365) return 120;
  if (age < 730) return 90;
  return 60;
}

export function buildPlan(v: Valued): Plan {
  const p = v.p;
  const pb = playbookOf(p.category);
  const { chain, gas } = pickRoute(p.chains);
  const size = positionSize(p.tvl_usd);
  const horizon = horizonDays(v.age);
  const perK = (v.implied * MODEL.community_share * 1000) / p.tvl_usd;
  const dropOnSize = perK * (size / 1000);
  const exitTvl = p.tvl_usd * 0.7;
  const name = p.name;
  const multi = p.chains.length > 1;
  const second = multi ? [...p.chains].filter((c) => c !== chain).sort((x, y) => gasFor(x).tier - gasFor(y).tier)[0]! : chain;
  const gas2 = gasFor(second).gas;
  const steps: Step[] = [];
  const step = (kind: Step['kind'], text: string, cost: string, time: string, _tx = 0) => {
    steps.push({ kind, text, cost, time });
  };

  const asset = chain === 'Bitcoin' ? 'BTC' : pb === 'staking' ? (/BTC/i.test(`${p.category} ${p.name}`) || p.chains.includes('Bitcoin') ? 'BTC' : 'the native asset') : pb === 'dex' ? 'USDC plus the pair asset' : 'USDC';
  step('fund', `Fund a fresh wallet on ${chain} with ${usd(size)} in ${asset}; a dedicated wallet keeps ${name}'s activity readable for any later snapshot.`, chain === 'Ethereum' ? '0.1% on-ramp + $3–$9 gas' : '0.1% on-ramp + bridge fee under $1', '15–30 min', 1);

  switch (pb) {
    case 'vault':
      step('enter', `Deposit ${usd(size)} into ${name}'s largest stablecoin vault on ${chain}; check the curator's market allocations and withdrawal queue before signing.`, gasText(gas, 2), '10 min', 2);
      step('boost', multi ? `Split 30% of the position into a second ${name} vault on ${second} so the wallet shows breadth across the ${p.chains.length} chains it runs on.` : `Add 25% more once the first week's share price rises; vault tenure and size are the two levers points programs weight most.`, gasText(multi ? gas2 : gas, 2), '10 min', 2);
      break;
    case 'lending':
      step('enter', `Supply ${usd(size)} of USDC or ETH to ${name} on ${chain} and enable it as collateral.`, gasText(gas, 2), '10 min', 2);
      step('boost', `Borrow up to 35% LTV against it and resupply once; keep the health factor above 1.8 so a 25% drawdown cannot liquidate you.`, `${gasText(gas, 3)} + borrow APR`, '15 min', 3);
      break;
    case 'dex':
      step('enter', `Provide ${usd(size)} of liquidity to ${name}'s deepest stable or blue-chip pool on ${chain}, in a range wide enough to stay in for a week.`, gasText(gas, 3), '15 min', 3);
      step('boost', `Trade ${usd(size * 4)} of volume a month across 6–10 swaps or position changes; most DEX point schemes score volume and active days, not size alone.`, `${gasText(gas, 8)} + ~0.05% fees`, '20 min a week', 8);
      break;
    case 'staking':
      step('enter', `Stake ${usd(size)} of ${asset} through ${name} on ${chain} and keep the receipt token in the same wallet.`, gasText(gas, 2), '10 min (unbonding can take days)', 2);
      step('boost', `Use the receipt token as collateral or LP once (a lending market or a DEX pool) so the wallet carries both stake time and DeFi usage.`, gasText(gas, 3), '15 min', 3);
      break;
    case 'rwa':
      step('enter', `Complete ${name}'s onboarding (KYC where required), then mint or subscribe ${usd(Math.max(size, 1000))} of its product on ${chain}.`, `${gasText(gas, 2)}; issuer fee often 0–0.5%`, '1–3 days for KYC, 10 min to mint', 2);
      step('boost', `Hold the token in the wallet rather than an exchange, and re-subscribe on a second date so the holding shows tenure and repeat use.`, gasText(gas, 2), '10 min', 2);
      break;
    case 'bridge':
      step('enter', `Bridge ${usd(size)} through ${name} from ${chain} to ${second}, then back a week later.`, `${gasText(gas, 2)} + 0.05–0.1% bridge fee`, '10–30 min per leg', 2);
      step('boost', `Repeat a round trip every two weeks on a different route; distinct months and routes count for more than one large transfer.`, `${gasText(gas, 4)} + fees, monthly`, '20 min every 2 weeks', 4);
      break;
    default:
      step('enter', `Bridge ${usd(size)} to ${name} (${chain}) and put it to work in its native staking or the largest app it lists.`, `${gasText(gas, 3)} + bridge fee`, '20–40 min', 3);
      step('boost', `Use three or more of its apps over the first month (swap, lend, stake) so the wallet reads as an active user, not a parked deposit.`, gasText(gas, 6), '30 min', 6);
  }

  step('track', `Record the deposit block and screenshot the points or position page; check weekly for a points program, a season announcement or a snapshot date.`, 'Free', '5 min a week');
  step('hold', `Hold for ${horizon} days (${v.age === null ? 'listing age unknown' : `${v.age} days tracked with no token`}); at ${usd(v.implied)} implied value and a ${Math.round(MODEL.community_share * 100)}% community allocation, ${usd(size)} pencils to about ${usd(dropOnSize)}.`, 'Opportunity cost only', `${horizon} days`);
  step('exit', `Exit if TVL falls below ${usd(exitTvl)} (30% under today's ${usd(p.tvl_usd)})${p.change_7d !== null && p.change_7d < -10 ? `, sooner if the ${p.change_7d.toFixed(1)}% weekly outflow continues` : ''}, or if a token launches with no retroactive allocation.`, gasText(gas, 2), '10 min', 2);
  step('claim', `If a token is announced, claim on day one and decide within the first week whether to hold; sell enough to cover the plan's gas and fees at minimum.`, gasText(gas, 1), '10 min', 1);

  const setupTx = 6;
  return {
    playbook: pb,
    route: chain,
    gas,
    size,
    horizon,
    setup_usd: [Math.round(gas[0] * setupTx * 100) / 100, Math.round(gas[1] * setupTx * 100) / 100],
    setup_min: pb === 'rwa' ? 60 : 45,
    drop_per_1k: Math.round(perK * 100) / 100,
    drop_on_size: Math.round(dropOnSize),
    steps,
  };
}

/** One board string per step: the action, then what it costs and how long it takes. */
export function stepText(s: Step): string {
  return `${s.text} Cost: ${s.cost}. Time: ${s.time}.`;
}
