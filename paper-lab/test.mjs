import test from "node:test";
import assert from "node:assert/strict";
import { runner, broker, bodyFor, validate, check, scan } from "./engine.mjs";
import { plans, sim } from "../artifacts/trading-terminal/src/lib/sessions.mjs";
import { barsFixture } from "../artifacts/trading-terminal/src/lib/ea.mjs";
import { makeServer } from "./server.mjs";
const cfg = {
  market: "stock",
  strategy: "deep",
  minutes: 5,
  picks: ["NVDA"],
  stop: 1,
  target: 2,
  max: 3,
  hours: 48,
  loss: 5,
  overnight: true,
  limit: null,
  cash: 100,
};
function mock(options = {}) {
  let time = Date.parse("2026-12-22T20:05:05Z"),
    price = 100,
    qty = 0,
    open = true,
    fail = options.lost,
    pending = options.pending,
    seen = 0;
  const calls = [],
    orders = [];
  const config = { ...cfg, ...options.cfg };
  async function api(path, body, method) {
    calls.push([path, body, method]);
    if (path === "clock")
      return {
        timestamp: new Date(time).toISOString(),
        is_open: open,
        next_close: new Date(time).toISOString().slice(0, 10) + "T21:00:00Z",
      };
    if (path === "positions")
      return qty
        ? [
            {
              symbol: "NVDA",
              qty,
              qty_available: qty,
              side: "long",
              current_price: price,
            },
          ]
        : [];
    if (path.startsWith("orders?status=open")) return [];
    if (path.startsWith("orders?status=closed")) return orders;
    if (path === "orders") {
      const o = {
        ...body,
        id: "order" + orders.length,
        status: "filled",
        filled_qty: 1,
        filled_avg_price: price,
      };
      orders.push(o);
      if (fail) {
        fail = false;
        throw Error("lost");
      }
      return o;
    }
    if (path.startsWith("orders:")) {
      const o = orders.at(-1);
      if (pending) return { ...o, status: "partially_filled", filled_qty: 0.5 };
      qty = o.side === "buy" ? +o.filled_qty : qty - o.filled_qty;
      return o;
    }
    if (method === "DELETE") {
      pending = false;
      Object.assign(orders.at(-1), { status: "canceled", filled_qty: 0.5 });
      return;
    }
    if (path.startsWith("orders/"))
      return orders.find((o) => o.id === path.slice(7));
    throw Error("unexpected");
  }
  const run = runner(
    api,
    config,
    () => time,
    async () => {
      seen++;
      return {
        symbol: "NVDA",
        part: "closing",
        key: "closing",
        reason: "test",
      };
    },
  );
  return {
    ...run,
    orders,
    calls,
    mark(x) {
      price = x;
    },
    advance(n) {
      time += n * 1000;
    },
    market(x) {
      open = x;
    },
    qty(x) {
      qty = x;
    },
  };
}
test("only fixed paper and data hosts", async () => {
  const urls = [];
  const api = broker("test", "test", async (u, o) => {
    urls.push(new URL(u).hostname);
    assert.equal(o.redirect, "error");
    return Response.json({});
  });
  await api("orders", {});
  await api("data/v2/stocks/bars");
  assert.deepEqual(urls, ["paper-api.alpaca.markets", "data.alpaca.markets"]);
});
test("unapproved asset, timeframe or invalid risk rejected", () => {
  for (const patch of [
    { picks: ["XYZ"] },
    { minutes: 60 },
    { max: 40 },
    { cash: 0 },
    { stop: -1 },
    { limit: -1 },
    { overnight: "yes" },
  ])
    assert.throws(() => validate({ ...cfg, ...patch }));
  assert.equal(
    bodyFor({ ...cfg, limit: 95 }, "NVDA", "buy", null, "t").limit_price,
    "95",
  );
  assert.equal(
    bodyFor({ ...cfg, market: "crypto" }, "BTC/USD", "buy", null, "t")
      .time_in_force,
    "gtc",
  );
});
test("account with prior positions cannot start", async () => {
  await assert.rejects(
    check(
      async (p) =>
        p === "account"
          ? { status: "ACTIVE", buying_power: 500 }
          : p === "positions"
            ? [{}]
            : p === "assets/NVDA"
              ? {
                  status: "active",
                  class: "us_equity",
                  symbol: "NVDA",
                  tradable: true,
                  fractionable: true,
                }
              : [],
      cfg,
    ),
    /flat/,
  );
});
test("carry through closed hours, exit at next open", async () => {
  const r = mock();
  await r.tick();
  await r.tick();
  r.advance(3000);
  await r.tick();
  assert.equal(r.orders.length, 1);
  r.market(false);
  r.advance(7200);
  await r.tick();
  assert.equal(r.orders.length, 1);
  r.market(true);
  r.advance(16.5 * 3600);
  r.mark(96);
  await r.tick();
  await r.tick();
  assert.equal(r.orders[1].side, "sell");
  assert.equal(r.view().pnl, -4);
  assert(!r.view().holding);
});
for (const [label, px] of [
  ["stop", 98],
  ["target", 103],
  ["session", 100],
])
  test(label + " exit", async () => {
    const r = mock({ cfg: { overnight: false } });
    await r.tick();
    await r.tick();
    r.mark(px);
    if (px === 100) r.advance(3000);
    await r.tick();
    await r.tick();
    assert.equal(r.orders[1].side, "sell");
    assert.equal(r.view().pnl, px - 100);
  });
test("uncertain submission is reconciled once", async () => {
  const r = mock({ lost: true });
  await Promise.all([r.tick(), r.tick()]);
  await r.tick();
  assert.equal(r.orders.length, 1);
  assert(r.view().holding);
});
test("partial fill after cancellation exits only its quantity", async () => {
  const r = mock({ pending: true });
  await r.tick();
  r.stop();
  await r.tick();
  await r.tick();
  await r.tick();
  assert.equal(r.orders[1].qty, "0.5");
});
test("conflicting position blocks sale", async () => {
  const r = mock();
  await r.tick();
  await r.tick();
  r.qty(2);
  r.stop();
  await r.tick();
  assert.equal(r.orders.length, 1);
  assert(r.view().error);
});
test("midday and overnight exits with real signal functions", () => {
  const rows = Array.from({ length: 78 }, () => ({
    signals: [],
    quotes: [{ o: 100, h: 100, l: 100, c: 100 }],
  }));
  rows[41].quotes[0] = { o: 96, c: 96, h: 96, l: 96 };
  rows[42].quotes[0] = { o: 96, c: 99, h: 99, l: 96 };
  rows[59].quotes[0] = { o: 103, c: 103, h: 103, l: 103 };
  rows[65].quotes[0] = { o: 102, c: 102, h: 102, l: 102 };
  const tr = sim(
    { date: "2026-12-22", rows, next: "2026-12-23", opens: [98] },
    [0],
    plans.deepMid,
  );
  assert.deepEqual(
    tr.map((x) => x.why),
    ["target", "overnight"],
  );
});
test("stock scan processes real synchronized fixture arrays", async () => {
  const bars = barsFixture(43),
    calendar = [
      ...new Set(bars.map((b) => new Date(b.t).toISOString().slice(0, 10))),
    ].map((date) => ({ date, close: "16:00" }));
  const now = Date.parse(calendar.at(-1).date + "T20:00:05Z");
  const mapped = bars
    .map((b) => ({ ...b, t: new Date(b.t).toISOString() }))
    .reverse();
  const api = async (p) =>
    p.startsWith("calendar")
      ? calendar
      : {
          bars: Object.fromEntries(
            ["NVDA", "MSFT", "AAPL", "AMZN", "GOOGL"].map((s) => [s, mapped]),
          ),
        };
  await scan(api, cfg, now, null);
});
test("localhost rejects foreign origin and unconfirmed order sessions", async () => {
  const app = makeServer(
    () => async (p) =>
      p === "account"
        ? { status: "ACTIVE", buying_power: 500 }
        : p === "assets/NVDA"
          ? {
              status: "active",
              class: "us_equity",
              symbol: "NVDA",
              tradable: true,
              fractionable: true,
            }
          : [],
  );
  await new Promise((ok) => app.listen(0, "127.0.0.1", ok));
  try {
    const origin = "http://127.0.0.1:" + app.address().port;
    const html = await (await fetch(origin)).text();
    const token = html.match(/const token\s*=\s*['"]([^'"]+)['"]/)[1];
    async function send(path, src = origin, confirm = "") {
      return fetch(origin + "/" + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: src,
          "X-Lab": token,
        },
        body: JSON.stringify({
          key: "testtest",
          secret: "testtest",
          settings: cfg,
          confirm,
        }),
      });
    }
    assert.equal((await send("check", "https://invalid.example")).status, 403);
    assert.equal((await send("check")).status, 200);
    assert.equal((await send("start")).status, 403);
    assert.equal((await send("start", origin, "PAPER")).status, 200);
    assert.equal((await send("start", origin, "PAPER")).status, 409);
    assert((await (await send("stop")).json()).done);
  } finally {
    app.closeAllConnections();
    app.close();
  }
});
test("crypto feed, shape and timing for all supported candle lengths", async () => {
  for (const minutes of [5, 15, 30]) {
    const now = Date.parse("2026-12-17T15:00:05Z"),
      slot = minutes * 60000;
    const bars = barsFixture(12)
      .slice(-300)
      .reverse()
      .map((b, i) => ({
        ...b,
        t: new Date(now - 5000 - (i + 1) * slot).toISOString(),
      }));
    for (const strategy of ["revert", "trend"]) {
      const c = validate({
        ...cfg,
        market: "crypto",
        strategy,
        picks: ["BTC/USD"],
        minutes,
        overnight: false,
      });
      await scan(
        async (path) => {
          assert(path.startsWith("data/v1beta3/crypto/us/bars"));
          return { bars: { "BTC/USD": bars } };
        },
        c,
        now,
        null,
      );
    }
  }
});
test("stale and incomplete stock data do not submit orders", async () => {
  await assert.rejects(
    scan(
      async (p) =>
        p.startsWith("calendar")
          ? []
          : {
              bars: Object.fromEntries(
                ["AAPL", "MSFT", "AMZN", "NVDA", "GOOGL"].map((s) => [s, []]),
              ),
            },
      cfg,
      Date.now(),
      null,
    ),
    /Insufficient/,
  );
});
