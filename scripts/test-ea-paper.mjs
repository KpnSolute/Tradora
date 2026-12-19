// Run with Node 22.18+ from the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { paperLab } from "../artifacts/api-server/src/lib/ea-paper.ts";
import {
  BOTS,
  backtest,
  barsFixture,
} from "../artifacts/trading-terminal/src/lib/ea.mjs";
const account = {
  id: 7,
  userId: 11,
  mode: "paper",
  exchange: "alpaca",
  status: "active",
  apiKey: "test",
  apiSecret: "mock",
};
const ticket = {
  token: "1".repeat(32),
  confirm: "PAPER",
  side: "buy",
  symbol: "SPY",
  qty: 1,
  price: 1,
};
const broker = {
  id: "00000000-0000-0000-0000-000000000001",
  client_order_id: "ea-7-" + ticket.token,
  status: "partially_filled",
  filled_qty: "0.25",
  qty: "1",
  symbol: "SPY",
  side: "buy",
  limit_price: "1",
};
function mock(reply) {
  const calls = [];
  const lab = paperLab(account, 11, async (url, init) => {
    const u = new URL(url);
    assert.equal(init.redirect, "error");
    assert.equal(u.protocol, "https:");
    assert.ok(
      ["paper-api.alpaca.markets", "data.alpaca.markets"].includes(u.hostname),
    );
    calls.push([
      init.method,
      u.pathname,
      init.body ? JSON.parse(init.body) : null,
    ]);
    if (reply) return reply(u, init);
    return u.pathname.endsWith("/account")
      ? Response.json({ status: "ACTIVE" })
      : init.method === "DELETE"
        ? new Response(null, { status: 204 })
        : Response.json(broker);
  });
  return { calls, lab };
}
for (const override of [
  { mode: "live" },
  { userId: 10 },
  { status: "disabled" },
  { exchange: "other" },
])
  test("reject " + JSON.stringify(override), () =>
    assert.throws(() => paperLab({ ...account, ...override }, 11)),
  );
for (const override of [
  { symbol: "../orders" },
  { qty: -1 },
  { qty: 1.1 },
  { price: 0 },
  { price: 0.001 },
  { side: "BUY" },
  { confirm: "" },
  { token: "bad" },
])
  test("invalid " + JSON.stringify(override), async () => {
    const { lab, calls } = mock();
    await assert.rejects(lab.place({ ...ticket, ...override }));
    assert.equal(calls.length, 0);
  });
test("exact order, partial fill, lookup, scoped cancellation", async () => {
  const { lab, calls } = mock();
  const o = await lab.place({ ...ticket, url: "ignored", type: "market" });
  assert.equal(o.filled, "0.25");
  assert.deepEqual(calls[1], [
    "POST",
    "/v2/orders",
    {
      symbol: "SPY",
      qty: "1",
      side: "buy",
      type: "limit",
      time_in_force: "day",
      limit_price: "1",
      client_order_id: broker.client_order_id,
    },
  ]);
  assert.equal((await lab.status(ticket.token)).status, "partially_filled");
  assert.equal((await lab.cancel(ticket.token)).status, "pending_cancel");
  assert.deepEqual(calls.at(-1), ["DELETE", "/v2/orders/" + broker.id, null]);
});
test("crypto limit uses GTC", async () => {
  const { lab, calls } = mock((u, init) =>
    Response.json(
      init.method === "POST"
        ? { ...broker, symbol: "BTC/USD", qty: "0.01" }
        : { status: "ACTIVE" },
    ),
  );
  await lab.place({ ...ticket, symbol: "BTC/USD", qty: 0.01 });
  assert.equal(calls[1][2].time_in_force, "gtc");
});
test("blocked account prevents POST", async () => {
  const { lab, calls } = mock(() =>
    Response.json({ status: "ACTIVE", trading_blocked: true }),
  );
  await assert.rejects(lab.place(ticket));
  assert.equal(calls.length, 1);
});
test("unknown outcome is not retried", async () => {
  const { lab, calls } = mock((u, init) => {
    if (init.method === "POST") throw Error("connection dropped");
    return Response.json({ status: "ACTIVE" });
  });
  await assert.rejects(lab.place(ticket));
  assert.equal(calls.length, 2);
});
test("unrelated order cannot be canceled", async () => {
  const { lab, calls } = mock(() =>
    Response.json({ ...broker, client_order_id: "other" }),
  );
  await assert.rejects(lab.cancel(ticket.token));
  assert.equal(calls.length, 1);
});
test("completed order is not canceled", async () => {
  const { lab, calls } = mock(() =>
    Response.json({ ...broker, status: "filled" }),
  );
  assert.equal((await lab.cancel(ticket.token)).status, "filled");
  assert.equal(calls.length, 1);
});
test("history omits open bars, sorts ascending and removes malformed data", async () => {
  const bar = { o: 4, h: 5, l: 1, c: 3, v: 10 };
  const { lab } = mock(() =>
    Response.json({
      bars: {
        SPY: [
          { ...bar, t: new Date().toISOString() },
          { ...bar, t: "2025-01-02" },
          { ...bar, t: "2025-01-01" },
          { ...bar, t: "2024-12-31", c: -1 },
        ],
      },
    }),
  );
  const { candles } = await lab.bars("SPY");
  assert.equal(candles.length, 2);
  assert.ok(candles[1].t > candles[0].t);
});
for (const bot of Object.values(BOTS))
  test(bot.name + " deterministic synthetic regression", () => {
    const r = backtest(
      barsFixture(),
      "5Min",
      bot,
      {},
      { mode: "pct", stake: 100, sl: 1, tp: 2 },
      { cls: "stock", costBps: 3, minScore: 65, allowShort: false },
    );
    assert.equal(
      r.stats.n,
      { trend: 2, revert: 12, breakout: 9, orb: 20, confluence: 3 }[bot.id],
    );
    assert.ok(
      r.trades.every((t) => t.entryT <= t.exitT && Number.isFinite(t.pnl)),
    );
  });
