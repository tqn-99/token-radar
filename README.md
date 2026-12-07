# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/tqn-99/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/tqn-99/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar — a pre-token protocol radar built from the sealed DefiLlama snapshot of 14 November 2026 (758 protocols, 40 on the watchlist). It ranks every pre-token protocol by an implied launch value from a four-factor model — TVL × sector multiple × 7-day growth × hump-shaped age × chain reach — and gives each one an eight-step farm plan with a cost and a time. The dashboard is a static page (sortable, filterable, with a detail view per protocol) and the live-token protocols are set aside and shown by market cap, never mixed into the ranking.

The program reads the snapshot, writes the ranked board to `/output/board.json`, the dashboard's data to `/output/data.js`, copies `dashboard/` and `screenshots/` to `/output`, and writes `/output/dossier.json` with the vendored make.fun library. Deterministic: two runs write byte-identical output.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
