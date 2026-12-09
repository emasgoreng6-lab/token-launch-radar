# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/emasgoreng6-lab/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/emasgoreng6-lab/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Launch Radar ranks all 198 pre-token protocols in the sealed DefiLlama snapshot by implied value — priced from live-token category comparables — with a farm plan for each, in a static dashboard that renders with no network.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

## How it works

`main.ts` (Node 22, standard library only) reads the sealed snapshot, scores every genuine pre-token protocol with the model in `lib/model.ts`, and writes `board.json`, `data.js`, `dashboard/` and `dossier.json` to the output directory.

The model prices a token the way the market prices its kind: each protocol takes its category's median market-cap-to-TVL ratio from the live-token protocols in the same snapshot (at least 3 of them; fewer than that, the global median), winsorised to 0.05–1.25x. Then `implied = TVL × multiple × growth × maturity × breadth`, where growth damps the 7-day TVL change, maturity rises with how long the protocol has run with no token, and breadth adds 2% per extra chain. No name is special-cased. The board covers all 40 watchlist protocols plus 138 more below the $50M floor; live-token protocols are shown apart, priced by the market, never by the model.

The dashboard (`dashboard/`) is a static page: a sortable, filterable board, a detail view for every protocol with the model's working shown and a six-step farm plan, and a live-token view. It renders with no network from `data.js`.

## Layout

- `main.ts` — the entrypoint
- `lib/model.ts` — the valuation model, the farm plans and the board
- `vendor/makefun-board.ts` — make.fun's dossier library, as shipped in the kit
- `dashboard/` — the static page (index.html, app.css, app.js)
- `screenshots/` — the board, a protocol's detail view and a filtered view

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
