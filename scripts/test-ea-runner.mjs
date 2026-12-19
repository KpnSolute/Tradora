import { runner } from "../artifacts/api-server/src/lib/ea-runner.mjs";
import {
  BOTS,
  barsFixture,
} from "../artifacts/trading-terminal/src/lib/ea.mjs";
import assert from "node:assert/strict";
import test from "node:test";
function fixture() {
  const candles = barsFixture();
  let time = candles.at(-1).t + 300000,
    exposure = 0,
    price = 100000,
    side;
  const orders = [],
    events = [];
  const lab = {
    check: async () => {},
    bars: async () => ({ candles }),
    btcExposure: async () => ({
      qty: exposure,
      available: exposure,
      open: 0,
      price,
    }),
    autoOrder: async (token, s, q) => {
      side = s;
      orders.push([s, q]);
      return { status: "accepted" };
    },
    status: async () => {
      exposure = side === "buy" ? 0.001 : 0;
      return {
        symbol: "BTCUSD",
        side,
        status: "filled",
        filled: "0.001",
        average: String(price),
      };
    },
  };
  const job = runner(
    lab,
    (e) => events.push(e),
    () => time,
  );
  return {
    job,
    orders,
    lab,
    events,
    advance: (ms) => (time += ms),
    mark: (x) => (price = x),
  };
}
const original = BOTS.revert.entry;
test.beforeEach(() => {
  BOTS.revert.entry = () => ({ side: "long", score: 80 });
});
test.afterEach(() => {
  BOTS.revert.entry = original;
});
for (const [reason, price] of [
  ["STOP", 98900],
  ["TARGET", 102100],
  ["SESSION_END", 100000],
]) {
  test(reason, async () => {
    const { job, orders, mark, advance } = fixture();
    await Promise.all([job.tick(), job.tick()]);
    await job.tick();
    assert.equal(orders.length, 1);
    mark(price);
    if (reason === "SESSION_END") advance(28800000);
    await job.tick();
    assert.equal(job.state.pending.reason, reason);
    await job.tick();
    assert.deepEqual(orders, [
      ["buy", ""],
      ["sell", "0.001000000"],
    ]);
    assert.equal(job.state.qty, 0);
  });
}
test("skip unrelated holdings", async () => {
  const { job, orders, lab } = fixture();
  lab.btcExposure = async () => ({ qty: 1, open: 0 });
  await job.tick();
  assert.equal(orders.length, 0);
});
test("no signal does not force an entry", async () => {
  BOTS.revert.entry = () => null;
  const { job, orders } = fixture();
  await job.tick();
  assert.equal(orders.length, 0);
});
test("lost response leaves one pending ticket", async () => {
  const { job, lab } = fixture();
  let n = 0;
  lab.autoOrder = async () => {
    n++;
    throw Error("lost");
  };
  lab.status = async () => {
    throw Error("unknown");
  };
  await job.tick();
  await job.tick();
  assert.equal(n, 1);
  assert.ok(job.state.pending);
});
test("loss and entry limits", async () => {
  for (const patch of [{ entries: 5 }, { realized: -5 }]) {
    const { job, orders } = fixture();
    Object.assign(job.state, patch);
    await job.tick();
    assert.equal(orders.length, 0);
  }
});
test("manual stop closes this run only", async () => {
  const { job, orders } = fixture();
  await job.tick();
  await job.tick();
  job.stop();
  await job.tick();
  await job.tick();
  await job.tick();
  assert.equal(orders.length, 2);
  assert.equal(job.state.done, true);
});
