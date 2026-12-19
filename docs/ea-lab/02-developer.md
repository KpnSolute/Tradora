# EA Lab developer feedback

The two supplied HTML builds had the same trading engine. The title and paper credential initialization were the only differences after comparison. The five strategies can share one indicator library. Keep their decision logic separate from broker state and account identity.

## Findings and acceptance checks

1. **Credentials and startup.** One build bundled paper keys. The browser could remember keys and resume after reload. Rotate any keys distributed in files. Keep credentials server-side and require an explicit start. Reload a connected session and confirm no new order is submitted.
2. **Signal-only mode.** The supplied engine could load managed positions from a previous session even with entries disabled. Run research without access to broker mutations. Test with a saved open position and assert zero order, replacement and cancellation requests.
3. **Order identity.** A matching symbol and opposite side cannot prove a closing fill belongs to the strategy. Persist the client ID before submission and reconcile it to the broker order. Reject different IDs, never cancel all orders for a symbol, and leave unresolved records visible. Try an unrelated fill in the same symbol.
4. **Timeouts and partial fills.** The newer build already kept a failed cancellation pending. Retain that behavior. Track cumulative fills, the remaining quantity, and terminal broker status separately. Test a lost acknowledgement, a partial fill during cancellation, and a rejected exit. A cancellation request alone cannot establish a flat position.
5. **Risk and shutdown.** Keep the entry halt separate from a deliberate exit. State the scope of Stop before confirmation. Recheck available quantity and conflicting orders before selling. Test an unrelated holding, stale data, duplicate callbacks and a process restart. Do not fabricate an exit price when a position disappears.
6. **Backtest interpretation.** Show data source, timeframe, costs and trade count. Distinguish missing history, unsupported market and a valid no-signal result. Validate entry timing against the next bar and account for ambiguous stop/target ordering.

## Integration boundary

Tradora now has isolated research, a confirmed paper ticket and a bounded automated BTC/USD preset. The five strategies are available for research. Only Reversion Engine has been enabled for automated orders in this implementation. Long-running deployment still needs durable order records, per-account locking across processes, restart reconciliation, secure credential storage and monitoring independent of the app process. The current preset is for supervised paper testing.

See [Alpaca order lifecycle](https://docs.alpaca.markets/us/docs/orders-at-alpaca) and [crypto order constraints](https://docs.alpaca.markets/us/docs/crypto-orders). Reproduce the regression tests with `node --test scripts/test-ea-paper.mjs scripts/test-ea-runner.mjs`.
