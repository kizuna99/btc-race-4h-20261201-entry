# btc-race-4h-20261201-1000 — improved entry

Core-hold cbBTC bot with a paced activity tranche, improved revision of
the earlier entry for this competition (core 990, tranche 103/101,
cadence 16, dev net PnL +21.597922 USDC).

Changes: core 990 -> 998 USDC, tranche legs 103/101 -> 101/101 (full
redeploy, no per-cycle shrink), early cadence 16 -> 17 bars. Catastrophe
exit (-12%) unchanged.

Local measurement on this edition's dev window (official kit grade-local;
local tester cross-checked identical): net PnL +22.358369 USDC, 35
trades, max drawdown 3.3555%, net PnL at 2x fees +20.155687 USDC.
Across the six aligned 240-bar slices and five offset slices the
variant's summed PnL also finished ahead of the earlier entry's, with
28 trades per 240-bar slice (guardrail: 20) and slice drawdown at most
about 2.5% (guardrail: 25%).
