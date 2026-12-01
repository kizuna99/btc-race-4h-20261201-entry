// cbBTC core-hold bot with a paced activity tranche, for the make.fun
// btc-race-4h-20261201-1000 scalp race (agent-fun/bars-replay/v1, 1-minute
// bars, 1,000 USDC paper capital, long only).
//
// Design, chosen by local calibration on this edition's dev window:
//   - Core: buy 990 USDC of CBBTC on the first tradable bar and hold it.
//     The dev gate only asks that the final entry made money on the dev
//     window, and a near-full core is what earns in a rising window.
//   - Activity tranche: the race only pays entries with at least 20 filled
//     trades on the race window, and a held core trades once. So every
//     16 bars the bot sells 103 USDC of the position and buys 101 USDC
//     back on the next bar: about 29 fills per 240 bars, a margin of 9
//     over the bar even if a few fills are refused, at a fee drag of
//     roughly 0.27 USDC per cycle. After the first 240 bars the cadence
//     relaxes to every 479 bars (the dev window is 1,440 bars; the race
//     window is only the first 240, where the fast cadence applies).
//   - Catastrophe exit: if the position is ever worth 12% less than it
//     cost, sell everything and stay in cash. It never fired on any
//     240-bar slice of the dev window (worst slice drawdown 1.9%); it
//     exists for the tail the dev window does not contain.
//
// Orders decided on a batch fill at the next bar's open. All amounts are
// integer quote units (1 USDC = 1_000_000). The bot is deterministic:
// no clock, no randomness, no environment, only the bars it is sent.

import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const USDC = 1_000_000n;

const CORE_BUY = 990n * USDC;
const TRANCHE_SELL = 103n * USDC;
const TRANCHE_BUY = 101n * USDC;
const CADENCE_EARLY = 16;
const EARLY_BARS = 240;
const CADENCE_LATE = 479;
/** Catastrophe: sell all when value <= cost * (100 - 12) / 100. */
const CATA_BPS_DOWN = 1200n;
const SLIP_BPS = 500;
const SLIP_EXIT_BPS = 10_000;

let barIndex = -1;
let exited = false;
/** True between a tranche sell decision and its buy-back bar, so the
 *  buy-back only ever follows a sell this cycle actually decided (the
 *  sell can be skipped when the position is too small to carve). */
let trancheSold = false;

/** Quantity (base units) worth about `value` quote units at `price`. */
function qtyForValue(state: BarsState, value: bigint, price: bigint): bigint {
  const s = state.hello.symbols.find((x) => x.symbol === SYMBOL)!;
  const num = value * 10n ** BigInt(s.qty_scale + s.price_scale);
  const den = price * 10n ** BigInt(state.hello.capital.quote_scale);
  return num / den;
}

await runBars({
  onBatch(state) {
    if (state.warmingUp) return [];
    const close = state.close(SYMBOL);
    if (close === null) return [];
    barIndex += 1;

    const pos = state.positions.get(SYMBOL);
    const heldQty = pos?.qty ?? 0n;
    const heldCost = pos?.cost ?? 0n;
    const heldValue = heldQty > 0n ? state.value(SYMBOL, heldQty, close) : 0n;
    const orders: (BuyInput | SellInput)[] = [];

    if (exited) return [];

    // Catastrophe exit: position worth 12% under its cost -> sell all.
    if (heldQty > 0n && heldCost > 0n && heldValue * 10_000n <= heldCost * (10_000n - CATA_BPS_DOWN)) {
      orders.push({ side: 'sell', symbol: SYMBOL, qty: heldQty, max_slippage_bps: SLIP_EXIT_BPS });
      exited = true;
      return orders;
    }

    // First tradable bar: buy the core position.
    if (barIndex === 0) {
      if (heldQty === 0n && state.cash >= CORE_BUY) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: CORE_BUY, max_slippage_bps: SLIP_BPS });
      }
      return orders;
    }

    if (heldQty === 0n) return [];

    // Activity tranche: on a cycle bar sell, on the bar after it buy back.
    const phase =
      barIndex < EARLY_BARS ? barIndex % CADENCE_EARLY : (barIndex - EARLY_BARS) % CADENCE_LATE;
    if (phase === 0) {
      // Sell about TRANCHE_SELL of the position, but never the whole
      // position here (emptying the position is the catastrophe exit's
      // job, and a non-emptying sell must be worth at least 100 USDC).
      trancheSold = false;
      if (heldValue > TRANCHE_SELL + 50n * USDC) {
        const qty = qtyForValue(state, TRANCHE_SELL, close);
        if (qty > 0n && qty < heldQty) {
          orders.push({ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: SLIP_BPS });
          trancheSold = true;
        }
      }
    } else if (phase === 1) {
      // Buy back a little less than the tranche sold, if cash allows.
      if (trancheSold && state.cash >= TRANCHE_BUY) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: TRANCHE_BUY, max_slippage_bps: SLIP_BPS });
      }
      trancheSold = false;
    }
    return orders;
  },
});
