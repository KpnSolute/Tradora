import test from "node:test";
import assert from "node:assert/strict";
import {
  prepare,
  replay,
  compare,
  startOf,
  symbols,
  names,
  stats,
} from "../artifacts/trading-terminal/src/lib/portfolio.mjs";
import { barsFixture } from "../artifacts/trading-terminal/src/lib/ea.mjs";
const bars = barsFixture(45);
const calendar = [
  ...new Set(bars.map((b) => new Date(b.t).toISOString().slice(0, 10))),
].map((date) => ({ date, close: "16:00" }));
const all = Object.fromEntries(symbols.map((s) => [s, bars]));
const days = prepare(all, calendar);
test("New York open follows DST", () => {
  assert.equal(new Date(startOf("2026-05-05")).getUTCHours(), 13);
  assert.equal(new Date(startOf("2026-11-05")).getUTCHours(), 14);
});
test("Excludes incomplete day and rejects duplicated timestamps", () => {
  assert(days.length > 1);
  assert.equal(
    prepare({ ...all, AAPL: bars.slice(0, -2) }, calendar).length,
    days.length - 1,
  );
  assert.throws(() =>
    prepare({ ...all, MSFT: [...bars, bars.at(-1)] }, calendar),
  );
});
test("Only closed data is required for the current scan", () => {
  const last = days.at(-1),
    start = startOf(last.date);
  const live = prepare(all, calendar, last.date, start + 5 * 300000)[0];
  assert.equal(live.rows.length, 5);
  assert.deepEqual(live.rows, last.rows.slice(0, 5));
});
function scenario(n = 78) {
  const rows = Array.from({ length: n }, () => ({
    quotes: symbols.map(() => ({ o: 100, h: 100, l: 100 })),
    signals: [],
  }));
  rows[0].signals = [
    { key: "gap", score: 80, k: 0 },
    { key: "gap", score: 90, k: 1 },
  ];
  return { rows, indices: [], series: [] };
}
test("Highest score wins, next bar fills, stop before target inside ambiguous bar", () => {
  const d = scenario();
  d.rows[0].quotes[1].o = 91;
  d.rows[1].quotes[1] = { o: 100, l: 98, h: 104 };
  const [t] = replay(d, "Portfolio", "all");
  assert.equal(t.symbol, "MSFT");
  assert.equal(t.entry, 100);
  assert.equal(t.why, "STOP");
  assert.equal(t.exit, 99);
  assert.equal(t.entryMinute, 575);
  assert(Math.abs(t.net + 1.0597) < 1e-8);
  assert.equal(replay(d, "AAPL", "gap")[0].why, "SESSION_END");
});
test("No simulated fill until a later bar, position and target tracking", () => {
  const state = {},
    d = scenario(1);
  assert.equal(replay(d, "Portfolio", "all", 3, null, 0, state).length, 0);
  assert.equal(state.action, "Next open");
  const two = scenario(2);
  replay(two, "Portfolio", "all", 3, null, 0, state);
  assert.equal(state.action, "Holding");
  two.rows[1].quotes[1].h = 103;
  assert.equal(replay(two, "Portfolio", "all")[0].why, "TARGET");
});
test("All strategy and stock scopes, nonoverlap, five entries and no adaptive trades before warmup", () => {
  const results = compare(days);
  assert.equal(results.length, 6 * Object.keys(names).length);
  for (const r of results) {
    assert.equal(r.am + r.mid + r.pm, r.n);
    if (r.mode === "adaptive") assert.equal(r.n, 0);
    for (const d of days) {
      const t = r.trades.filter((x) => x.date === d.date);
      assert(t.length <= 5);
      assert(
        t.every(
          (v, i) =>
            v.entryMinute < 955 &&
            v.exitBarMinute <= 955 &&
            (!i || v.entryMinute > t[i - 1].exitBarMinute),
        ),
      );
    }
  }
});
test("Day loss cutoff blocks subsequent entries", () => {
  const d = scenario();
  for (const j of [0, 2, 4]) {
    d.rows[j].signals = d.rows[0].signals;
    d.rows[j + 2].quotes[1].o = 94;
  }
  assert.equal(replay(d, "Portfolio", "gap").length, 1);
  assert(stats(replay(d, "Portfolio", "gap")).net < -5);
});
