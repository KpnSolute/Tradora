import {
  BOTS,
  buildIndicators,
} from "../../../trading-terminal/src/lib/ea.mjs";
const period = 300000;
const terminal = new Set(["filled", "canceled", "rejected", "expired"]);
export function runner(lab, log, now = Date.now) {
  const start = now();
  const s = {
    start,
    end: start + 8 * 3600000,
    entries: 0,
    qty: 0,
    basis: 0,
    realized: 0,
    bar: 0,
    bars: 0,
    ticks: 0,
    errors: 0,
    stopping: false,
    done: false,
    pending: null,
    reason: "Starting",
  };
  let busy = false;
  const event = (name, info = {}) => {
    s.reason = name;
    log({ time: now(), name, ...info, state: { ...s } });
  };
  const stop = () => {
    s.stopping = true;
  };
  const finish = () => {
    s.done = true;
    event("Stopped");
  };
  async function submit(side, reason, qty = "") {
    if (
      side === "buy" &&
      (s.stopping ||
        now() >= s.end - 60000 ||
        s.qty ||
        s.entries >= 5 ||
        s.realized <= -5)
    )
      return;
    const token = crypto.randomUUID().replaceAll("-", "");
    s.pending = { side, token, at: now(), reason };
    if (side === "buy") s.entries++;
    event("Submitting " + side, { reason, qty });
    const o = await lab.autoOrder(token, side, qty);
    event("Acknowledged", { status: o.status });
  }
  async function settle() {
    const { side, token, at } = s.pending;
    const o = await lab.status(token);
    if (o.side !== side || o.symbol.replace("/", "") !== "BTCUSD")
      throw Error("Unexpected order identity");
    const q = Number(o.filled),
      price = Number(o.average);
    if (!terminal.has(o.status)) {
      if (now() - at > 60000 && o.status !== "pending_cancel")
        await lab.cancel(token);
      event("Pending", { status: o.status, filled: q });
      return;
    }
    if (
      !Number.isFinite(q) ||
      q < 0 ||
      (q > 0 && (!Number.isFinite(price) || price <= 0)) ||
      (o.status === "filled" && !q)
    )
      throw Error("Invalid fill");
    if (q && side === "buy") {
      s.qty = q;
      s.basis = price;
      s.opened = now();
    }
    if (q && side === "sell") {
      if (q > s.qty + 1e-10) throw Error("Unexpected sale quantity");
      s.realized += q * (price - s.basis);
      s.qty = Math.max(0, Number((s.qty - q).toFixed(9)));
    }
    s.pending = null;
    if (!q) s.stopping = true;
    if (side === "sell" && s.qty) s.stopping = true;
    event("Settled " + side, { status: o.status, filled: q, price });
    if (!q && side === "sell") {
      s.done = true;
      event("Review residual at broker");
    }
  }
  async function step() {
    if (now() >= s.end) s.stopping = true;
    if (s.pending) {
      await settle();
      return;
    }
    if (s.stopping && !s.qty) {
      finish();
      return;
    }
    let p;
    if (s.qty) {
      p = await lab.btcExposure();
      if (
        p.open ||
        !Number.isFinite(p.qty) ||
        p.qty <= 0 ||
        p.qty > s.qty + 1e-10 ||
        p.available !== p.qty ||
        !(p.price > 0)
      )
        throw Error("Exposure mismatch");
      if (p.qty < s.qty) {
        if (p.qty < s.qty * 0.99) throw Error("Unexpected balance change");
        s.basis *= s.qty / p.qty;
        s.qty = p.qty;
        event("Adjusted for reduced available quantity");
      }
    }
    async function sell(reason) {
      const amount = (Math.floor((s.qty + 1e-13) * 1e9) / 1e9).toFixed(9);
      if (+amount <= 0) throw Error("Residual below precision");
      await submit("sell", reason, amount);
    }
    if (s.qty) {
      if (s.stopping) return sell("SESSION_END");
      if (p.price <= s.basis * 0.99) return sell("STOP");
      if (p.price >= s.basis * 1.02) return sell("TARGET");
    }
    if (s.bar && now() < s.bar + 2 * period + 5000) return;
    const { candles } = await lab.bars("BTC/USD", 400);
    const b = candles.at(-1);
    if (
      candles.length < 230 ||
      !b ||
      now() - b.t > period * 2 ||
      b.t + period > now()
    )
      throw Error("Stale or insufficient bars");
    if (b.t <= s.bar) return;
    const bot = BOTS.revert,
      I = buildIndicators(candles, "5Min", bot.params),
      i = candles.length - 1;
    const sig = bot.entry(i, I, bot.params);
    const missed = s.bar
      ? Math.max(0, Math.round((b.t - s.bar) / period) - 1)
      : 0;
    s.bar = b.t;
    s.bars++;
    event("Evaluated", {
      close: b.c,
      signal: sig?.side || "none",
      score: sig?.score,
      missed,
    });
    if (s.qty) {
      const reason = bot.exit(
        i,
        I,
        "long",
        Math.floor((now() - s.opened) / period),
        bot.params,
      );
      if (reason) return sell(reason);
      return;
    }
    if (
      s.stopping ||
      s.entries >= 5 ||
      s.realized <= -5 ||
      sig?.side !== "long" ||
      sig.score < 65 ||
      b.t + period < start
    )
      return;
    await lab.check();
    const before = await lab.btcExposure();
    if (before.open || before.qty !== 0) {
      s.stopping = true;
      event("Other exposure detected");
      return;
    }
    await submit("buy", sig.reason);
  }
  async function tick() {
    if (busy || s.done) return;
    busy = true;
    s.ticks++;
    try {
      await step();
    } catch (e) {
      s.errors++;
      event("Check failed", { detail: e.message });
    } finally {
      busy = false;
    }
    if (!s.done && now() > s.end + 180000) {
      s.done = true;
      event("Review outstanding state at broker");
    }
  }
  return { state: s, tick, stop };
}
