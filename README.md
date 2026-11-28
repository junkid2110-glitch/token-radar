# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/junkid2110-glitch/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/junkid2110-glitch/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Launch Radar** ranks DeFi protocols that record no token by what their token would be worth if their record held, and gives each one a farm plan with costs and times.

- **Board**: all 40 watchlist protocols plus 158 early finds below the $50M floor, 198 rows ranked by implied value. Bridges, liquid-staking wrappers, exchange products and versioned deployments are set aside using the watchlist's own structural rule, applied below the floor too.
- **Value model** (`lib/model.ts`): `implied = TVL × category multiple × growth × maturity × chain reach × brand linkage`. The category multiple is the log-mean mcap/TVL of the snapshot's own tokened protocols, winsorised and shrunk toward the global median, so thin categories borrow from the market. Growth comes from the 7-day TVL change, maturity from how long DefiLlama has tracked the protocol with no token, reach from its chain count, and the linkage discount applies when the brand already trades. Low/high bands use the category's P25/P75 multiples. The model contains no protocol names.
- **Farm plans** (`lib/farm.ts`): category playbooks (vault, lending loop, LP + volume, stake + reuse, KYC + mint, bridge routes, chain activity), routed to the cheapest chain the protocol lists, with per-chain gas ranges, a position sized from TVL, a horizon set by age, exit triggers set from TVL, and the expected drop per $1k.
- **Dashboard** (`dashboard/`): static, with no framework and no network. It has a sortable board with segment, category, chain, TVL and growth filters (state kept in the URL hash), a launch map, per-protocol detail pages showing the value build-up, comparables, peers and the full plan, and a method page.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
# then open out/dashboard/index.html; screenshots: node tools/shoot.mjs out screenshots
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=dpbzw4sr&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
