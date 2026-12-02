# pretoken-alpha-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/duyntps38622/pretoken-alpha-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/duyntps38622/pretoken-alpha-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Empirical DefiLlama tokenless launch radar and actionable farming terminal for [make.fun](https://make.fun)'s `token-radar-01` competition.

## Valuation & Architecture

```mermaid
flowchart LR
    A["/input/snapshot.json"] --> B["computeSectorBenchmarks (Live Peers)"]
    A --> C["filterTokenlessProtocols (40 Watchlist + 138 Early)"]
    B --> D["computeImpliedValuation"]
    C --> D
    D --> E["buildConcreteFarmPlan (Chain-Gas & Tier Calibrated)"]
    E --> F["/output/board.json + /output/data.js"]
    F --> G["/output/dashboard/ (Zero-Network Terminal)"]
    G --> H["/output/dossier.json (via vendor/makefun-board.ts)"]
```

- **Empirical Sector Multiples:** Computes Winsorized median `mcap_usd / tvl_usd` per sector directly from live-token comparables in `snapshot.json`, smoothed with Bayesian shrinkage toward the global live median.
- **Multi-Factor Scoring:** Combines TVL, empirical sector multiple, 7-day TVL momentum, protocol maturity (`listed_at`), and multi-chain breadth.
- **Actionable Farming Playbooks:** Derives 6 concrete steps per protocol calibrated by primary chain gas regime (L1 vs L2/alt-L1), TVL capital tier (`$50` / `$100` / `$200`), and holding horizon.
- **Zero-Network Dashboard:** Self-contained dark terminal (`dashboard/`) with instant search, sector benchmark chips, Watchlist/Early Alpha/Live Comparables tabs, sortable columns, and persistent protocol detail drawer.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>

