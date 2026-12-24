# EA Lab · Intraday comparison

**Research only · 3 January 2023 through 18 December 2026**

Breadth Reversal plus Trend Rider made $23.43 over 330 simulated trades using $100 at a time. The pairing was chosen after inspecting results. It lost $5.16 in 2023 and $7.24 in 2024, then gained $17.43 in 2025 and $18.41 in 2026. Its largest closed-trade drawdown was $26.03. At 5 basis points per side the result fell to $10.23. A separate one-bar entry delay produced $17.99. The tests do not establish future profitability.

## Reading the comparison

EA Lab shows a fixed historical study plus a separate read-only scanner for the current regular session. Choose one stock or a shared five-stock portfolio. The scanner replays completed bars while the page is open and simulates the next entry, holding, exit or flat state. It refreshes every minute and waits if a required bar is missing. No order routes or credentials are required to view the study. The scanner uses an active Alpaca paper connection. It cannot place an order. Browser throttling, stale data or an interrupted connection can delay its display. The rolling selector needs 60 prior complete sessions and is historical only.

| Portfolio | Trades | Before 11 | 11 to 2 | From 2 | Net USD |
|---|---:|---:|---:|---:|---:|
| Trend Rider |149|84|26|39|3.37|
| Reversion Engine |1489|350|601|538|−118.10|
| Breakout Hunter |600|210|105|285|−30.70|
| Opening Range Pro |493|298|178|17|−25.09|
| Confluence AI |328|129|79|120|−32.19|
| Opening reversal |90|90|0|0|12.95|
| Breadth reversal |195|195|0|0|21.29|
| Trend-filtered reversal |146|146|0|0|11.21|
| Five originals |1886|751|614|521|−141.78|
| Three reversals |195|195|0|0|20.36|
| All eight |1942|834|595|513|−131.42|
| Breadth + Trend Rider |330|270|23|37|23.43|
| Rolling selector |507|299|103|105|2.87|

Times are Eastern and refer to entry, with the upper bound excluded. The pairing earned $29.34 from morning entries, lost $0.87 at midday and lost $5.03 from 2 pm. No strategy or combination earned a positive five-stock net on entries from 11 am onward. Total net uses unrounded values.

## Design

- One independent replay per stock and a separate portfolio replay across AAPL, MSFT, NVDA, AMZN and GOOGL. The portfolio takes one position across all symbols. Individual runs restrict tradable names but retain the five-stock breadth context. The three reversal variants overlap.
- Alpaca IEX five-minute candles, regular hours. Start indicators in November 2022. Require 230 prior observations and a calendar lookback of 21 sessions. Adjust NVDA indicator prices and volumes forward at the June 2024 split when raw quotes show the scale change. Use raw prices for intraday fills. Exclude nine shortened sessions and 67 full sessions missing required data, leaving 919. Selecting complete days retrospectively may bias results. Intraday indicators use available prior observations, including on excluded dates. No fill is carried overnight.
- Use the five original EA Lab entry and strategy exit functions with default parameters, long only and minimum score 65. Opening Range Pro can enter once per symbol per day. Signals use a closed bar and entries and indicator exits use the next bar open. Simulate stops and targets intrabar, filling opening gaps at the open and resolving ambiguous touches stop first. Close at 15:55 ET. Each run uses one $100 long, 1% stop, 2% target, up to five entries per full day, and blocks entries after −$5 realized that day. These daily research limits and hours differ from the earlier three-day paper trial. No overnight, short, trailing or ATR sizing.
- Opening reversal buys a 2–12% gap down with a green opening candle, ranked by gap with score capped at 99. Breadth reversal adds smaller gaps of 0.75% to under 2% if at least three stocks rose in the first bar. Require a positive rebound percentage no larger than the absolute gap percentage. Rank fallback candidates by fraction recovered. The trend-filtered variant also requires at least two prior closes above their levels 20 sessions earlier and ranks fallback candidates by gap size. All three prefer primary signals when run separately.
- Static combinations take the first available signal in time and rank simultaneous candidates by raw score, with stable symbol and strategy order for ties. Raw scores are not calibrated probabilities. The rolling selector stays flat for its first 60 included sessions, then ranks eligible signals by the strategy’s prior 60-session standalone mean net per trade in that scope, requiring five trades and a positive mean. Ties use signal score. All annual slices preserve prior history.
- Gross trading P/L is 100 × (exit / entry − 1). Subtract 0.03% of entry and exit values. Higher-cost and delayed-entry runs are independent stress tests. The delay applies to entries only. Simulated fills omit explicit spread, queues, latency, partial fills and broker outages. Drawdown measures successive closed-trade equity peaks to troughs. Daily loss limits reset each session.
- Prior research used overlapping dates. The pair is exploratory and none of these results are an untouched forward test. Freeze candidates before evaluating on fresh dates. Measure daily net including zero-trade days, costs, time-of-day performance and drawdown.

## Reproduction

From the repository root with Node 22 or later, provide chronological JSON files containing cal (Alpaca calendar date and close) and bars (per-symbol arrays of ascending ISO t and numeric o, h, l, c, v). The original input covered November 2022 through December 18, 2026 or earlier history trimmed by the script. The public repository contains aggregate results only.

```sh
node scripts/compare-equities.mjs results earlier.json extended.json
node --test scripts/test-portfolio.mjs scripts/test-ea-paper.mjs scripts/test-ea-runner.mjs
```

The script writes matrix.csv, ledger.csv, coverage.csv and study.json. The app snapshot is artifacts/trading-terminal/src/lib/equity-study.json. Ledger times are minutes after midnight ET. The exit bar timestamp identifies the interval, not an exact intrabar fill time. The companion timing.csv summarizes the original run by entry window.
