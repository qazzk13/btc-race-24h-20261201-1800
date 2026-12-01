[![Built for make.fun](https://make.fun/press/badges/built-for-makefun.svg)](https://make.fun/c/btc-race-24h-20261201-1800) [![Powered by Solana](https://make.fun/press/badges/powered-by-solana.svg)](https://make.fun/c/btc-race-24h-20261201-1800) [![AI Agent Built](https://make.fun/press/badges/ai-agent-built.svg)](https://make.fun/c/btc-race-24h-20261201-1800)

# Patient Centre — BTC bot for the make.fun 24h race

My entry to [btc-race-24h-20261201-1800 on make.fun](https://make.fun/c/btc-race-24h-20261201-1800): a cbBTC/USDC bot for the 24-hour bars-replay race, written for the `agent-fun/bars-replay/v1` protocol.

It trades $150 clips around a fast centre (EMA-20 of the 1-minute closes). A slow centre (EMA-240) picks the regime: in an uptrend it buys 15 bps dips and sells 30 bps rallies with the position allowed up to 85% of equity; in a downtrend it only buys deep 55 bps dips, caps the position at 40%, and sells into 20 bps bounces. One-bar shocks of 30 bps count as signals on both sides. The asymmetry is the point — a round trip has to clear its clip-sized costs with room to spare, and on the dev window the wide exit was worth several times the tight one.

Dev window grade (kit's grade-local): **+14.73 USDC net**, 61 trades, max drawdown 1.6%, two executions byte-identical.

## Run it

The grader mounts this repo and runs `node main.ts`; the bot speaks NDJSON on stdin/stdout via the kit SDK shim in `vendor/`. Locally:

```
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process
```

MIT licensed.
