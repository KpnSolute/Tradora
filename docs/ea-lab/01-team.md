# Tradora team review · EA Lab

## What works on this branch

Sign in to the trading terminal and open **EA Lab** at `/ea-lab`. All five strategies run on demo data without credentials. Select an active Alpaca paper account in Connected Accounts for market history or orders. Broker credentials stay on the server in this flow. No credentials belong in an HTML file, repository or report.

- **Research** compares Trend Rider, Reversion Engine, Breakout Hunter, Opening Range Pro and Confluence AI on completed five-minute candles. Opening Range Pro is stock-only. Demo data is synthetic. Historical trades enter at the next bar open. The simulation uses a fixed stake and a configurable cost estimate per side.
- **Paper limit orders** require separate confirmation. US stock orders use whole shares and day duration. Crypto pairs use USD and good-until-canceled duration. The ticket tracks one order locally by client ID through a reload. A cancel request can race a fill. Wait for a terminal status.
- **Automation** uses one fixed preset, BTC/USD Reversion Engine, with long signals scoring at least 65. It can submit up to five $100 market entries in eight hours, one position at a time. A 1% stop, 2% target, mean reversion, time exit or end of session can trigger a sale. A realized result of −$5 or lower blocks new entries. Fees, gaps and delays can increase losses. Stop and close requests an exit for the tracked quantity. A partial fill stays pending until its order settles.
- **Live trading** remains disabled. Existing multi-broker order restrictions still apply. The new paper client uses the [Alpaca paper environment](https://docs.alpaca.markets/us/docs/paper-trading) and reads [market data](https://docs.alpaca.markets/us/reference/stockbars).

## Verification on December 18, 2026

The server client authenticated with Alpaca Paper. It submitted one SPY buy limit for a single share at $1 and immediately requested cancellation. Alpaca returned accepted, pending cancellation, then canceled with zero shares filled. This verifies submission and cancellation. It does not establish execution quality.

The table counts historical simulated trades using $100 stake, 1% stop, 2% target, 3 basis points per side, minimum score 65 and long-only entries. This cost assumption is a test input.

| Strategy | SPY · 2,115 IEX bars | BTC/USD · 2,001 bars |
| --- | ---: | ---: |
| Trend Rider | 1 | 0 |
| Reversion Engine | 6 | 12 |
| Breakout Hunter | 4 | 2 |
| Opening Range Pro | 7 | Ineligible |
| Confluence AI | 4 | 0 |

The API and terminal passed TypeScript checks and production builds. Browser tests exercised the built terminal and Express router with simulated authentication, database and broker responses. They covered all five tabs, history loading, ticket confirmation, cancellation, reload recovery and automated session controls. The deployed application and production database were outside this test.

From the repository root, run `node --test scripts/test-ea-paper.mjs scripts/test-ea-runner.mjs` with Node 22.18+ and `node scripts/verify-trading-quarantine.mjs`. All 32 tests and the existing five-path safety check passed.

## Operational limits

Use one dedicated paper account and one server process. Do not start concurrent sessions on the same credentials, manually trade BTC/USD during a run, disconnect the account or restart the host. The in-memory session cannot coordinate multiple replicas or recover after a crash. There is no automatic restart. The server monitors exits, so interruptions can leave an open position. If status is uncertain, verify orders and holdings at Alpaca before any retry. The account storage inherited from Tradora needs a separate secrets-management review before a broader rollout.

## Eight-hour forward test · December 18–19, 2026

**Completed with one automatic round trip and a small loss.** A local process ran the Tradora server client and Reversion Engine against Alpaca Paper from 10:52:09 p.m. to 6:52:09 a.m. Eastern. This exercised the order logic independently of the hosted UI. The UI and API route were tested separately with fixtures.

| Check | Outcome |
| --- | --- |
| Monitoring | 1,918 ticks, 480 heartbeat records, zero logged errors |
| Five-minute data | One startup bar plus 96 new bars, no gaps |
| Entry | At 3:55 a.m. the long signal scored 70.41 against a threshold of 65. The market buy filled. |
| Exit | At 4:30 a.m. the mean-reversion exit triggered. The runner sold the available quantity after reconciling it with the entry fill. |
| Second signal | At 5:30 a.m. a score of 61.90 fell below the threshold. No order was placed. |
| Reconciliation | A separate broker check confirmed both fills, zero BTC/USD holdings and zero open BTC/USD orders. |
| Result | Approximately −$0.27 on the run’s fill values, including the reduced available BTC quantity. Additional charges were not independently reconciled. |

This verifies one automated buy and exit under paper conditions. It does not demonstrate profitability or validate every failure path with the broker. The stop, target, exposure checks and loss limits were exercised separately in simulation.
