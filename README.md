# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/junkid2110-glitch/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/junkid2110-glitch/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Launch Radar** ranks DeFi protocols that record no token by what their token would be worth if one launched, times the odds that a protocol like it records one, and turns each into a costed farm verdict.

- **One model, two runtimes**: the model (`dashboard/model.js`) and the farm plans (`dashboard/farm.js`) are plain scripts that `main.ts` runs to write `board.json` and the page runs on the raw snapshot. The page then checks on screen that it rebuilt the same board (row count, totals and an FNV checksum `main.ts` writes into `data.js`).
- **Value if a token launches**: a ridge fit of log(mcap/TVL) on 110 traded tokens, one per token, with TVL pooled over every record that shares it (a V2 deployment alone would carry its family's whole mcap). Exchanges and canonical bridges are left out: their TVL is custody.
- **Token odds**: a logistic fit of "records a token" on the 442 protocols the watchlist rule keeps, tokened or not. A protocol with no listing date gets its own term rather than the median age (most undated records carry a token).
- **Term selection**: candidate terms (size, sector, category, 7-day growth, years listed, listing date not recorded, chain count, and a random-noise control) enter in a fixed order. A term is kept only if it lowers the held-out miss in both tests (exact ridge leave-one-out or ten-fold, and walk-forward by listing date) and, if numeric, its sign holds in 90% of 50 bootstrap refits. The value fit keeps the size curve (bigger pools price thinner); the odds fit keeps years listed, size, the category's token share, 7-day growth and the missing-date flag (walk-forward Brier 0.237 against a 0.331 base rate; ten-fold 0.183 against 0.248). The value fit's P5–P95 clip is taken from each fit's own training rows. The control fails both.
- **Ranges**: P25–P75 bands from held-out residuals (57% of later-listed caps land inside, against 50% stated), and rank ranges from 30 bootstrap refits of both models.
- **Ledger**: all 758 snapshot protocols in exactly one group: ranked (watchlist, off-list above the floor, early below it), priced as comps, pooled into a comp, custody, no market cap, or set aside by the watchlist's structural rule.
- **Farm plans**: a dated schedule per protocol with the snapshot day as day 0 (fund and enter on day 0, a boost on day 1 or later, weekly checks, an exit line that applies any day, the exit day, the claim), routed to the cheapest chain. Every step carries its cost (transactions at mid-range gas plus fees), its time and the running net. The deposit is sized to the protocol: at most 0.05% of TVL and a risk cap ($5k for a protocol under 180 days old or $15M TVL, $10k under a year or $50M, else $25k), then the smallest deposit on a $1k–$25k ladder that clears $25 an hour, held for whichever of 4, 8, 13 or 26 weeks pays best per hour. The expected drop is the community share of the implied value pro rata to dollar-days over a points season of at most 180 days. It is set against gas, fees and capital time (the share of a T-bill's yield the deposit gives up): FARM clears $25 an hour, MARGINAL is above zero, SKIP is not. Each detail page shows the net by drop share × deposit and by weeks held.
- **Dashboard** (`dashboard/`): static, no framework, no network. Board with search and verdict, tier, category, chain and TVL filters, drop-share and deposit controls (state in the URL hash), sortable columns, CSV export, plans that open in place, a tab for tokens that already trade, and a detail page per protocol that builds the implied value from TVL, time with no token and 7-day growth, shows what moves it, and lays out the dated farm schedule.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
# then open out/dashboard/index.html; screenshots: node tools/shoot.mjs out screenshots
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=dpbzw4sr&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
