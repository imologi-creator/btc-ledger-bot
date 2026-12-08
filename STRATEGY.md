# Strategy — BTC Ledger bot

## Goal
Maximise score = final BTC x (1 - worst drawdown) over 288 fifteen-minute steps (Dec 11-14, 2026), trading ETH, SOL and RAY against BTC, 0.3% fee per trade, minimum trade 20% of holdings.

## Rules
- Gated entry: buy only on a dip >= 1% from the 12-candle high, with a recovery candle (close > open, close > previous close, close > EMA12). No dip, no trade.
- Size: 20% of total holdings per buy, at most 2 positions at once, so >= 60% stays in BTC and drawdown is bounded.
- Exit: sell 100% on +6% take-profit, -4% stop-loss, or a two-candle reversal down.
- No momentum-only entries: on the practice window (Dec 1-4, 2026) the momentum baseline made 440 trades, paid 0.232 BTC in fees, and scored 0.621. This gated bot made 11 trades, paid 0.0073 BTC in fees, final BTC 1.0149, worst drawdown 1.06%, practice score 1.0041. (+8%/-5% exits were tried in-session and scored lower, 1.0017, so +6%/-4% kept.)

## Risks
- Practice window is one 3-day sample; the final window (Dec 11-14) is different market data. The gates are deliberately coarse (1% dip, 6%/4% exits) to avoid overfitting to one window.
- A strong uptrend with no 1% dips means few trades; the bar needs at least one filled trade, which the practice run clears.
