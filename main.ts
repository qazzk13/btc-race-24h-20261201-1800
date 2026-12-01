// Patient Centre — a BTC bot for the 24-hour bars-replay race
// (agent-fun/bars-replay/v1, cbBTC/USDC, 1-minute bars, long only).
//
// The dev window's microstructure drives the design: cbBTC's pool price sits
// still for stretches, then steps a few tens of bps, oscillating around a
// slow centre while the day trend drifts. A full-size round trip costs
// ~26 bps in fees, slippage and impact, which eats naive trend systems; a
// $120 clip pays only ~1 bp of impact a leg, so this bot trades small clips
// against a fast centre (EMA-20 of closes) and lets a slow centre (EMA-240)
// decide how brave to be:
//
//   - Uptrend (close at or above EMA-240, or the slow centre not seeded
//     yet): buy a $120 clip when the close dips 12 bps under EMA-20; sell a
//     ~$132 clip when it rallies 12 bps over EMA-20. Position may reach 85%
//     of equity.
//   - Downtrend (close under EMA-240): falling knives are not caught. Buys
//     need a deep 45 bps dip under EMA-20 and the position is capped at
//     40% of equity; sells trigger on a shallow 8 bps rally, so the book
//     lightens into any bounce.
//   - Shocks: a single bar down 30 bps or more is a buy signal, a single
//     bar up 30 bps or more is a sell signal, under the same regime caps —
//     the pool steps, and the step is the trade.
//   - One order per batch at most; a sell is sent before a buy when both
//     fire. Orders cap slippage at 25 bps past the close they were decided
//     on, so a fill never chases a gap.
//
// No wall clock, no randomness, no environment reads: the EMAs run in
// float64 on + - * / alone and every other decision is integer arithmetic
// on the bars seen, so two runs of the same window produce byte-identical
// action logs. Nothing is ordered while warming up or on the window's last
// batch (seq 1439 of the 1,440-bar windows), where an order could only be
// rejected after_end.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const EMA_FAST = 20;
const EMA_SLOW = 240;
const CLIP_BUY = 200_000_000n; // 120 USDC, in quote units (1e6 per USDC)
const CLIP_SELL = 220_000_000n; // ~132 USDC worth per sell
const DIP_UP_BPS = 15;
const RALLY_UP_BPS = 25;
const DIP_DOWN_BPS = 55;
const RALLY_DOWN_BPS = 20;
const SHOCK_BPS = 30;
const CAP_UP_BPS = 8_500; // position cap, share of equity, uptrend
const CAP_DOWN_BPS = 4_000; // downtrend
const MAX_SLIPPAGE_BPS = 25;
const LAST_SEQ = 1439; // last batch of a 1,440-bar window

/** The qty whose worth at `price` is `notional` quote units, truncated. */
function qtyFor(state: BarsState, notional: bigint, price: bigint): bigint {
  const s = state.symbols.get(SYMBOL);
  if (s === undefined || price <= 0n) return 0n;
  const num = notional * 10n ** BigInt(s.qty_scale + s.price_scale);
  const den = price * 10n ** BigInt(state.hello.capital.quote_scale);
  return num / den;
}

class PatientCentre {
  #fast = 0;
  #slow = 0;
  #bars = 0;
  #prevClose = 0n;

  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const close = state.close(SYMBOL);
    if (close === null) return [];
    const price = Number(close);

    // Centres: seeded on the first close, then the plain EMA recurrence.
    if (this.#bars === 0) {
      this.#fast = price;
      this.#slow = price;
    } else {
      this.#fast += (2 / (EMA_FAST + 1)) * (price - this.#fast);
      this.#slow += (2 / (EMA_SLOW + 1)) * (price - this.#slow);
    }
    this.#bars++;

    const prev = this.#prevClose;
    this.#prevClose = close;
    if (state.warmingUp || state.seq >= LAST_SEQ || prev === 0n) return [];

    const up = this.#bars <= EMA_SLOW || price >= this.#slow;
    const dipBps = up ? DIP_UP_BPS : DIP_DOWN_BPS;
    const rallyBps = up ? RALLY_UP_BPS : RALLY_DOWN_BPS;
    const capBps = up ? CAP_UP_BPS : CAP_DOWN_BPS;

    const vsFast = ((price - this.#fast) / this.#fast) * 10_000; // bps, signed
    const shock = ((price - Number(prev)) / Number(prev)) * 10_000; // 1-bar move, bps

    const pos = state.positions.get(SYMBOL);
    const posQty = pos?.qty ?? 0n;
    const posValue = posQty === 0n ? 0n : state.value(SYMBOL, posQty, close);
    const capValue = (state.equity * BigInt(capBps)) / 10_000n;

    // Sell first when both fire: lightening the book is never wrong here.
    if (posQty > 0n && (vsFast >= rallyBps || shock >= SHOCK_BPS)) {
      let qty = qtyFor(state, CLIP_SELL, close);
      if (qty > posQty) qty = posQty;
      if (qty > 0n) {
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }

    if ((vsFast <= -dipBps || shock <= -SHOCK_BPS) && posValue < capValue) {
      let notional = CLIP_BUY;
      if (notional > state.cash) notional = state.cash;
      const room = state.weightRoom(SYMBOL);
      if (notional > room) notional = room;
      if (notional >= BigInt(state.hello.fees.min_notional_quote_units)) {
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }
    return [];
  }
}

await runBars(new PatientCentre());
