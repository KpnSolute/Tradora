# Tradora Paper Lab

A local, paper-only automated trading app for the original developer. Requires Node.js 22.18+ or 24+, no npm install. Keep the extracted folder structure intact.

## Run

1. Extract the whole ZIP. On Windows double-click Start-Tradora.cmd. Alternatively open a terminal at the package root and run `node paper-lab/server.mjs`. Open http://127.0.0.1:8787 in a browser on the same computer. In the repository use the same Node command from the repository root.
2. Run `node --test paper-lab/test.mjs` for offline checks. They use mock data and never connect to Alpaca.
3. Use a dedicated, empty Alpaca **paper** account. Enter the paper API key ID and secret. Choose stocks or crypto, symbols, strategy, order size in USD and session limits. Verify setup checks eligibility and flat exposure. Only an explicit **Start paper bot** confirmation enables autonomous orders.
4. For the five-stock research candidate use AAPL, MSFT, NVDA, AMZN, GOOGL, Three sessions · deep dip, five-minute bars, $100, 1% stop, 2% target, $5 cutoff, three attempts and a blank entry ceiling. Enable overnight explicitly. Allow enough elapsed hours for the next opening and keep the host awake. For crypto use Trend Rider or Reversion Engine with 5, 15 or 30 minute candles. The app checks actual tradability at setup. Unsupported assets or permissions can prevent startup.
5. Watch Activity and the Alpaca paper console. Stop & exit blocks entries, requests pending buy cancellation, then tries to close verified exposure. Confirm zero positions and zero pending orders in Alpaca before quitting. The browser can be closed while the backend runs. Closing the backend or sleeping the host interrupts protection.

## Constraints

- Automated orders go only to paper-api.alpaca.markets. Historical signals use data.alpaca.markets. The service binds to loopback, blocks other origins and has no live switch. Use a trusted personal machine. Credentials are held in memory and cleared by ending the Node process. No shared hosting or real account credentials.
- One account and process at a time. Do not run another bot, transfer assets or place manual orders in that account during the session. If a conflict, restart, pending error or failed exit occurs, halt automation and reconcile directly at the broker. State is in memory and there is no crash recovery. A lost acknowledgement is polled by client order ID without resubmitting. A persistent unknown order requires manual review.
- The app checks approximately every five seconds and evaluates fresh signals in the first minute after a candle. Entry ceilings apply to one selected symbol only. A ceiling creates a limit buy, not a guaranteed execution price. Limit and market buys use USD notional. Exits sell verified quantity at market. Software stops are vulnerable to gaps, outages and slippage. Unfilled orders are targeted for cancellation after 45 seconds, subject to connectivity and reconciliation.
- Session limits apply across the whole run. Closing stock entries can optionally carry to the next regular opening, including weekends. Other stock positions exit five minutes before close. No extended-hours trades. If the session expires while the market is closed the engine waits for an open market to sell. Crypto operates around the clock. P/L is gross fill arithmetic and excludes fees. Crypto fees can reduce sellable quantity.
- The research engine simulates idealized fills and resets daily. The forward app uses the actual paper broker, starts from the moment of confirmation and has a wall-clock time limit. The two systems can differ. The additional tickers and crypto options are outside the five-stock results. No user credentials are included.
