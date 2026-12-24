import {
  BOTS,
  buildIndicators,
} from "../artifacts/trading-terminal/src/lib/ea.mjs";
import {
  prepare,
  symbols,
  startOf,
} from "../artifacts/trading-terminal/src/lib/portfolio.mjs";
import {
  sessionSignal,
  morningSignal,
  morningExit,
  selected,
} from "../artifacts/trading-terminal/src/lib/sessions.mjs";
export const lists = {
  stock: [...symbols, "META", "TSLA", "SPY"],
  crypto: [
    "BTC/USD",
    "ETH/USD",
    "SOL/USD",
    "LTC/USD",
    "BCH/USD",
    "LINK/USD",
    "DOGE/USD",
    "AVAX/USD",
  ],
};
const norm = (s) => s.replace("/", "");
export const date = (t) =>
  new Date(t).toLocaleDateString("sv-SE", { timeZone: "America/New_York" });
export function validate(o) {
  const num = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
  if (
    !o ||
    !Object.hasOwn(lists, o.market) ||
    !Array.isArray(o.picks) ||
    !o.picks.length ||
    new Set(o.picks).size !== o.picks.length ||
    !o.picks.every((s) => lists[o.market].includes(s))
  )
    throw Error("Choose available symbols");
  const stock = o.market === "stock";
  if (
    !(
      stock
        ? ["deep", "active", "morning", "midday", "closing"]
        : ["trend", "revert"]
    ).includes(o.strategy) ||
    !(stock ? [5] : [5, 15, 30]).includes(o.minutes)
  )
    throw Error("Invalid timeframe or strategy");
  if (
    !num(o.cash, 1, 10000) ||
    !num(o.loss, 0.01, 1000) ||
    !num(o.stop, 0.1, 20) ||
    !num(o.target, 0.1, 50) ||
    !num(o.max, 1, 5) ||
    !Number.isInteger(o.max) ||
    !num(o.hours, 1, 120) ||
    typeof o.overnight !== "boolean" ||
    (o.overnight &&
      (!stock || !["deep", "active", "closing"].includes(o.strategy)))
  )
    throw Error("Check risk settings");
  if (Math.abs(o.cash * 100 - Math.round(o.cash * 100)) > 1e-7)
    throw Error("Check risk settings");
  if (
    o.limit !== null &&
    (!num(o.limit, 0.00000001, 10000000) || o.picks.length !== 1)
  )
    throw Error("Use one asset for a price cap");
  return o;
}
export function broker(key, secret, send = fetch) {
  return async (path, body, method = body ? "POST" : "GET") => {
    const base = path.startsWith("data/")
      ? "https://data.alpaca.markets/"
      : "https://paper-api.alpaca.markets/v2/";
    const r = await send(base + path.replace(/^data\//, ""), {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        "Content-Type": "application/json",
        "APCA-API-KEY-ID": key,
        "APCA-API-SECRET-KEY": secret,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw Error("Alpaca HTTP " + r.status);
    return r.status === 204 ? null : r.json();
  };
}
export function bodyFor(cfg, symbol, side, qty, token) {
  const buy = side === "buy",
    stock = cfg.market === "stock";
  const obj = {
    symbol,
    side,
    type: "market",
    client_order_id: token,
    time_in_force: stock ? "day" : "gtc",
  };
  if (!buy) return { ...obj, qty: String(qty) };
  if (cfg.limit !== null)
    return {
      ...obj,
      type: "limit",
      limit_price: String(cfg.limit),
      notional: cfg.cash.toFixed(2),
    };
  return { ...obj, notional: cfg.cash.toFixed(2) };
}
async function candles(api, stock, symbol, minutes, now) {
  const q = new URLSearchParams({
    symbols: symbol,
    timeframe: minutes + "Min",
    sort: "desc",
    limit: stock ? "4000" : "500",
    start: new Date(now - (stock ? 65 : 15) * 86400000).toISOString(),
  });
  if (stock) q.set("feed", "iex");
  const result = await api(
    "data/" + (stock ? "v2/stocks/bars" : "v1beta3/crypto/us/bars") + "?" + q,
  );
  const bars = result.bars[symbol]
    .map((b) => ({ ...b, t: Date.parse(b.t) }))
    .reverse()
    .filter((b) => b.t + 60000 * minutes <= now);
  if (
    bars.length < 230 ||
    bars.some(
      (b, i) =>
        ![b.o, b.h, b.l, b.c, b.v, b.t].every(Number.isFinite) ||
        !(b.l > 0) ||
        b.h < Math.max(b.o, b.c) ||
        b.l > Math.min(b.o, b.c) ||
        b.v < 0 ||
        bars[i - 1]?.t >= b.t,
    )
  )
    throw Error("Insufficient or invalid bars");
  return bars;
}
export async function scan(api, cfg, now, hold) {
  const slot = cfg.minutes * 60000,
    cut = Math.floor(now / slot) * slot;
  if (cfg.market === "crypto") {
    const bot = BOTS[cfg.strategy];
    let best;
    for (const symbol of hold ? [hold.symbol] : cfg.picks) {
      const bars = await candles(api, false, symbol, cfg.minutes, now),
        i = bars.length - 1;
      if (bars[i].t !== cut - slot) throw Error("Waiting for crypto bar");
      const I = buildIndicators(bars, cfg.minutes + "Min", {});
      if (hold)
        return {
          exit: bot.exit(
            i,
            I,
            "long",
            Math.max(0, Math.floor((cut - hold.since) / slot)),
            bot.params,
          ),
        };
      const s = bot.entry(i, I, bot.params, {}, { cls: "crypto" });
      if (
        s?.side === "long" &&
        s.score >= 65 &&
        (!best || s.score > best.score)
      )
        best = { ...s, symbol, part: String(cut), key: cfg.strategy };
    }
    return best;
  }
  const today = date(now),
    universe = [...new Set([...symbols, ...cfg.picks])];
  const cal = await api(
    "calendar?start=" + date(now - 60 * 86400000) + "&end=" + today,
  );
  const bars = Object.fromEntries(
    await Promise.all(
      universe.map(async (s) => [s, await candles(api, true, s, 5, now)]),
    ),
  );
  const d = prepare(bars, cal, today, now, universe).at(-1);
  if (!d || d.date !== today)
    throw Error("Waiting for complete IEX session bars");
  const j = d.rows.length - 1,
    minute = 575 + 5 * j;
  if (hold)
    return {
      exit:
        hold.key === "trend" &&
        morningExit(d, universe.indexOf(hold.symbol), j, 0),
    };
  const part = minute < 660 ? "morning" : minute < 840 ? "midday" : "closing";
  if (!["active", "deep", part].includes(cfg.strategy)) return null;
  const ix = cfg.picks.map((s) => universe.indexOf(s));
  const rule =
    part === "closing"
      ? selected.closing
      : cfg.strategy === "active"
        ? selected.midday
        : selected.deep;
  const pick =
    part === "morning"
      ? morningSignal(d.rows[j], ix)
      : sessionSignal(d.rows, j, rule, ix);
  return pick && { ...pick, part, symbol: universe[pick.k] };
}
export async function check(api, c) {
  const a = await api("account");
  if (
    a.status !== "ACTIVE" ||
    a.trading_blocked ||
    a.account_blocked ||
    !(+a.buying_power >= c.cash)
  )
    throw Error("Paper account not eligible");
  for (const s of c.picks) {
    const asset = await api("assets/" + norm(s));
    if (
      !asset.tradable ||
      asset.status !== "active" ||
      norm(asset.symbol) !== norm(s) ||
      asset.class !== (c.market === "stock" ? "us_equity" : "crypto") ||
      (c.market === "stock" && !asset.fractionable)
    )
      throw Error("Unavailable asset " + s);
  }
  const [positions, orders] = await Promise.all([
    api("positions"),
    api("orders?status=open&limit=500"),
  ]);
  if (
    !Array.isArray(positions) ||
    !Array.isArray(orders) ||
    positions.length ||
    orders.length
  )
    throw Error("Use a flat dedicated paper account with no open orders");
}
export function runner(api, cfg, now = Date.now, signals = scan) {
  validate(cfg);
  const stock = cfg.market === "stock",
    slot = 60000 * cfg.minutes;
  const state = {
    started: now(),
    end: now() + cfg.hours * 3600000,
    attempts: 0,
    pnl: 0,
    events: [],
    done: false,
    stopping: false,
  };
  let pending,
    holding,
    busy = false,
    last = 0,
    day = "",
    used = new Set(),
    failures = 0;
  function log(message) {
    state.events.unshift({ at: now(), message });
    state.events.length = Math.min(state.events.length, 50);
  }
  log("Paper session started");
  const stop = () => {
    state.stopping = true;
  };
  const view = () => ({
    ...state,
    config: cfg,
    holding: holding && {
      symbol: holding.symbol,
      qty: holding.qty,
      entry: holding.entry,
      overnight: holding.night,
    },
    pending: pending?.side,
  });
  async function place(side, pick, qty) {
    const token = "td-" + crypto.randomUUID();
    const body = bodyFor(cfg, pick.symbol, side, qty, token);
    pending = { side, token, pick, since: now() };
    log("Submitting " + side + " " + pick.symbol);
    const o = await api("orders", body);
    if (o.client_order_id !== token) throw Error("Unverified acknowledgement");
  }
  async function settle() {
    const { token, pick, side, since } = pending;
    const o = await api("orders:by_client_order_id?client_order_id=" + token);
    if (
      o.client_order_id !== token ||
      o.side !== side ||
      norm(o.symbol) !== norm(pick.symbol) ||
      !o.id
    )
      throw Error("Order mismatch");
    if (!["filled", "expired", "rejected", "canceled"].includes(o.status)) {
      if (
        !pending.cancel &&
        o.status !== "pending_cancel" &&
        (now() - since > 45000 || (state.stopping && side === "buy"))
      ) {
        await api("orders/" + encodeURIComponent(o.id), null, "DELETE");
        pending.cancel = true;
        log("Cancellation requested, awaiting settlement");
      }
      return;
    }
    const qty = +o.filled_qty,
      price = +o.filled_avg_price;
    if (
      !(qty >= 0 && Number.isFinite(qty)) ||
      (qty && !(price > 0)) ||
      (!qty && o.status === "filled")
    )
      throw Error("Unknown fill");
    if (qty && side === "buy")
      holding = {
        ...pick,
        qty,
        entry: price,
        since,
        token,
        night: cfg.overnight && pick.part === "closing",
        date: date(since),
        id: o.id,
      };
    if (qty && side === "sell") {
      if (!holding || qty > holding.qty + 1e-10) throw Error("Exit mismatch");
      state.pnl += qty * (price - holding.entry);
      holding.qty = +(holding.qty - qty).toFixed(12);
      if (holding.qty <= 1e-12) holding = null;
      else {
        holding.exiting = true;
        holding.exits = [...(holding.exits || []), o.id];
      }
    }
    pending = null;
    log(
      side + " " + o.status + " · " + qty + " " + pick.symbol + " @ " + price,
    );
    if (!qty && side === "buy" && o.status === "canceled" && cfg.limit !== null)
      return;
    if (!qty) {
      stop();
      if (side === "sell") {
        state.review = true;
        state.error = "Exit failed. Check Alpaca immediately.";
        log(state.error);
      }
    }
  }
  async function exposure() {
    const [p, orders] = await Promise.all([
      api("positions"),
      api("orders?status=open&limit=500"),
    ]);
    if (
      !Array.isArray(p) ||
      !Array.isArray(orders) ||
      orders.length ||
      p.length !== (holding ? 1 : 0)
    )
      throw Error("Unexpected exposure. Check Alpaca.");
    if (!holding) return;
    const pos = p[0],
      q = +pos.qty;
    if (
      norm(pos.symbol) !== norm(holding.symbol) ||
      pos.side !== "long" ||
      !(
        q > 0 &&
        q <= holding.qty + 1e-10 &&
        +pos.qty_available === q &&
        +pos.current_price > 0
      ) ||
      (stock && Math.abs(q - holding.qty) > 1e-10) ||
      (!stock && q < holding.qty * 0.95)
    )
      throw Error("Position mismatch. Check Alpaca.");
    return pos;
  }
  async function step() {
    if (now() >= state.end || state.pnl <= -cfg.loss) stop();
    if (pending) return settle();
    if (!holding && (state.stopping || state.attempts >= cfg.max)) {
      await exposure();
      state.done = true;
      log("Finished · no tracked exposure");
      return;
    }
    let close = Infinity;
    if (stock) {
      const clock = await api("clock");
      if (!(Math.abs(Date.parse(clock.timestamp) - now()) < 30000))
        throw Error("Broker clock mismatch");
      if (!clock.is_open) {
        state.status = holding
          ? "Closed · exit at next open"
          : "Waiting for market";
        return;
      }
      close = Date.parse(clock.next_close);
      if (!(close > now())) throw Error("Invalid close");
    }
    const today = date(now()),
      cut = Math.floor(now() / slot) * slot;
    if (day !== today) {
      day = today;
      used.clear();
    }
    const fresh = now() - cut >= 3000 && now() - cut < 60000 && cut !== last;
    if (holding) {
      const p = await exposure();
      let reason =
        state.stopping || holding.exiting
          ? "Stop requested"
          : stock && holding.date !== today
            ? "Next open"
            : !holding.night && close - now() <= 300000
              ? "Session exit"
              : +p.current_price <= holding.entry * (1 - cfg.stop / 100)
                ? "Stop loss"
                : +p.current_price >= holding.entry * (1 + cfg.target / 100)
                  ? "Target"
                  : null;
      if (!reason && fresh && (!stock || holding.key === "trend")) {
        reason = (await signals(api, cfg, now(), holding))?.exit;
        last = cut;
      }
      if (reason) {
        const original = await api("orders/" + holding.id);
        if (
          original.client_order_id !== holding.token ||
          original.side !== "buy" ||
          norm(original.symbol) !== norm(holding.symbol) ||
          !(+original.filled_qty >= holding.qty - 1e-10)
        )
          throw Error("Entry identity mismatch");
        const recent = await api(
          "orders?status=closed&limit=100&after=" +
            encodeURIComponent(new Date(holding.since - 1000).toISOString()),
        );
        if (
          !Array.isArray(recent) ||
          recent.length >= 100 ||
          !recent.some((x) => x.id === holding.id) ||
          recent.some(
            (x) =>
              +x.filled_qty > 0 &&
              ![holding.id, ...(holding.exits || [])].includes(x.id),
          )
        )
          throw Error("Conflicting broker activity");
        if (!stock && +p.qty < holding.qty) {
          log("Crypto fee quantity adjustment · gross P/L excludes fees");
          holding.qty = +p.qty;
        }
        log(reason);
        holding.exiting = true;
        await place("sell", holding, p.qty);
      }
      return;
    }
    if (stock && state.status === "Waiting for market")
      state.status = "Market open";
    if (
      !fresh ||
      close - now() <= 300000 ||
      (stock && cut < startOf(today) + 300000)
    )
      return;
    const pick = await signals(api, cfg, now(), null);
    last = cut;
    if (!pick || used.has(pick.part)) {
      state.status = "Scanned · no new signal";
      return;
    }
    await exposure();
    if (
      state.stopping ||
      now() >= state.end ||
      now() - cut >= 60000 ||
      close - now() <= 300000
    )
      return;
    used.add(pick.part);
    state.attempts++;
    log(pick.reason);
    await place("buy", pick);
  }
  async function tick() {
    if (busy || state.done || state.review) return;
    busy = true;
    try {
      await step();
      failures = 0;
      if (!state.review) state.error = null;
    } catch (e) {
      state.error = e.message.startsWith("Alpaca HTTP")
        ? e.message
        : "Check connectivity, broker positions and order status";
      log(state.error);
      if (++failures >= 5) {
        stop();
        state.error =
          "Repeated errors · inspect Alpaca now. New entries halted.";
      }
    } finally {
      busy = false;
      state.last = now();
    }
  }
  return { tick, view, stop };
}
