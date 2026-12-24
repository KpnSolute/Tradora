# Tradora · Three-session equity study

## Outcome

The deep-dip setup made $138.04 after modeled costs in 798 trades across 917 eligible dates, with 395 holds to the next regular opening. Its same-day counterpart made $26.09. The previous Breadth + Trend Rider pairing made $24.56 on the matched sample. The overnight difference of $111.95 explains most of the gain. No strategy is proven profitable going forward.

| Five-stock portfolio | Trades | Net USD | Drawdown USD |
|---|---:|---:|---:|
| Prior pairing |328|24.56|26.03|
| Morning only |265|29.87|19.25|
| Midday rebound only |302|13.40|10.66|
| Midday deep dip only |104|15.71|5.17|
| Closing only, flat |528|−30.81|32.89|
| Closing only, overnight |528|92.94|19.43|
| Rebound combination, overnight |805|97.11|24.04|
| Deep combination, flat |798|26.09|22.58|
| Deep combination, overnight |798|138.04|25.67|

## Experiment

The five-stock universe, IEX feed, forward NVDA split scaling and signal inputs follow the previous study. Require a complete 78-bar US regular session and reference data, plus both the next session's opening and second bar for all five assets. This leaves 917 of the prior 919 dates. The second bar supports a separate delayed-exit stress test. Excluding incomplete dates retrospectively creates possible selection bias. Days run from January 2023 through December 17, 2026 with final exits through December 18.

Each stock is tested individually as the only tradable name while retaining five-stock breadth. The separate combined portfolio shares a single long slot across the five. Use $100 per position, 1% stop, 2% target and a $5 loss cutoff per entry-date cohort, with fees modeled at 3 basis points per side. Losses can exceed thresholds. Decisions use closed five-minute bars with next-bar-open entries. Gap exits use opening price. If both thresholds occur inside the same bar, stop takes precedence. Indicator exits use the next bar open. At most one entry per phase. A held position blocks other signals. Attribution is by entry date, including any overnight gain or loss. No dividends, borrow, tax, latency or independent spread model.

- Morning until 10:55 ET uses the highest raw score from Breadth Reversal and Trend Rider. Trend Rider retains its indicator exit.
- Deep dip from 13:00 to 13:55 ET requires a 3–8% fall since open, negative 30-minute return and at most two rising names in the reference basket. Select the largest decline. The alternative rebound engine from noon to 13:55 requires a 0.5–8% decline, positive 30-minute return and at least three rising stocks.
- Closing from 15:00 to 15:50 ET requires a 1–8% gain since open and negative 30-minute return. Prefer the largest gain. No breadth gate. Only this phase can carry. A surviving position exits at the next regular open, with no overnight stop protection. Same-day exits occur at 15:55. The delayed overnight run switches the assumed exit to 09:35 and ignores that first five-minute interval.
- The historical search tested 792 phase settings on entry dates with next open before 2026. Score equals total modeled net minus 25% of maximum closed drawdown plus the weakest annual result, requiring 60 trades. The top midday rule and higher-frequency runner-up were both retained, along with the top overnight rule. The flat comparison holds rules fixed. No further tuning used 2026 for this grid. Previous research had already examined these years, so 2026 is a chronological check, not a pristine holdout.
- Deep combination yearly net was $13.56, $43.47, $56.38 and $24.62. At 5 bp per side full-sample net was $106.08. Delaying entries by one bar made $106.02 overall but just $2.83 in 2026. Delaying only overnight exits made $164.21 overall. These scenarios are separate. The worst portfolio trade lost $6.97 and the worst NVDA-only trade lost $13.69. No overnight return is assured.

## Reproduction

Use chronological source files described in 03-equity-study.md. Run `node scripts/study-sessions.mjs results search earlier.json extended.json` for the grid and replace search with run for the fixed plans. Set EXIT_DELAY=1 for the delayed overnight comparison in a separate destination. Results use entry year, closed-trade drawdown, active entry dates and clock-minute offsets after midnight ET. Strategy codes are in sessions.mjs. deepMid is the three-session overnight winner, deepFlat its matched same-day control, fullOvernight the rebound alternative and prior the previous pairing. For actual paper automation see the paper-lab directory. The terminal scanner is read-only and replays the current day only.
