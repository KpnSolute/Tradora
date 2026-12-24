import { BOTS, buildIndicators } from "./ea.mjs";
export const symbols = ["AAPL", "MSFT", "NVDA", "AMZN", "GOOGL"];
const original = Object.keys(BOTS);
export const names = {
  ...Object.fromEntries(original.map((k) => [k, BOTS[k].name])),
  gap: "Opening reversal",
  breadth: "Breadth reversal",
  filtered: "Trend-filtered reversal",
  dev: "Five originals",
  ours: "Three reversals",
  all: "All eight",
  pair: "Breadth + Trend Rider",
  adaptive: "Rolling selector",
};
const step = 300000;
const tz = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  hourCycle: "h23",
});
export function startOf(date) {
  const t = Date.parse(date + "T13:30Z");
  return t + (tz.format(t) === "09" ? 0 : 3600000);
}
// Each row contains signals available only at the close of that row.
export function prepare(
  bars,
  calendar,
  from = "2023-01-01",
  asOf = null,
  universe = symbols,
) {
  const days = calendar.map(({ date, close }) => ({
    date,
    t: startOf(date),
    len: close === "16:00" ? 78 : 42,
  }));
  const lookup = new Map(days.map((d) => [d.date, d]));
  const series = universe.map((symbol) => {
    const m = new Map(),
      raw = [];
    let scale = 1,
      prev;
    for (const b of bars[symbol]) {
      const t = typeof b.t === "number" ? b.t : Date.parse(b.t);
      const idx = daysByDate(t);
      if (!idx || t < idx.t || t >= idx.t + idx.len * step) continue;
      if (
        (t - idx.t) % step !== 0 ||
        ![b.o, b.h, b.l, b.c, b.v, t].every(Number.isFinite) ||
        b.l <= 0 ||
        b.h < Math.max(b.c, b.o) ||
        b.l > Math.min(b.c, b.o) ||
        b.v < 0 ||
        prev?.t >= t
      )
        throw Error("Invalid or unsorted bars: " + symbol);
      // Forward rescale NVDA after the 2024 split, only for indicator continuity.
      if (
        symbol === "NVDA" &&
        prev &&
        prev.t < Date.parse("2024-06-10") &&
        t >= Date.parse("2024-06-10") &&
        prev.c / b.o > 8
      )
        scale = 10;
      m.set(t, raw.length);
      raw.push({ ...b, t, scale });
      prev = raw.at(-1);
    }
    const I = buildIndicators(
      raw.map((b) => ({
        ...b,
        o: b.o * b.scale,
        c: b.c * b.scale,
        h: b.h * b.scale,
        l: b.l * b.scale,
        v: b.v / b.scale,
      })),
      "5Min",
      {},
    );
    return { symbol, m, raw, I };
  });
  function daysByDate(t) {
    return lookup.get(new Date(t).toISOString().slice(0, 10));
  }
  const result = [];
  for (const [di, d] of days.entries()) {
    if (d.date < from || di < 21 || d.len !== 78) continue;
    const closeAt = (k) => days[di - k].t + (days[di - k].len - 1) * step;
    const length =
      asOf === null ? 78 : Math.min(78, Math.floor((asOf - d.t) / step));
    if (length < 1) continue;
    const indices = series.map(({ m }) => m.get(d.t));
    if (
      series.some(
        ({ m }, k) =>
          !(indices[k] >= 230) ||
          m.get(d.t + (length - 1) * step) !== indices[k] + length - 1 ||
          !m.has(closeAt(1)),
      )
    )
      continue;
    const first = series.map(({ I, m }, k) => {
      const i = indices[k],
        c = I.c[m.get(closeAt(1))],
        past = I.c[m.get(closeAt(21))];
      return {
        gap: 100 * (I.o[i] / c - 1),
        r: 100 * (I.c[i] / I.o[i] - 1),
        up: c > past,
      };
    });
    const green = first.slice(0, 5).filter((x) => x.r > 0).length,
      trend = first.slice(0, 5).filter((x) => x.up).length >= 2;
    const rows = Array.from({ length }, (_, j) => {
      const signals = [],
        quotes = [];
      series.forEach(({ symbol, raw, I }, k) => {
        const i = indices[k] + j;
        quotes.push(raw[i]);
        for (const key of original) {
          const bot = BOTS[key],
            sig = bot.entry(i, I, bot.params, {}, { cls: "stock" });
          if (sig?.side === "long" && sig.score >= 65)
            signals.push({ key, k, score: sig.score, reason: sig.reason });
        }
        if (j === 0) {
          const { gap, r } = first[k],
            primary = gap <= -2 && gap >= -12 && r > 0;
          const fallback =
            green >= 3 && gap <= -0.75 && gap > -2 && r > 0 && r <= -gap;
          const add = (key, score, rank) =>
            signals.push({
              key,
              k,
              score,
              rank,
              reason:
                "Gap " + gap.toFixed(2) + "%, rebound " + r.toFixed(2) + "%",
            });
          if (primary || fallback) {
            const score = Math.min(99, 65 - gap * 5);
            if (primary) add("gap", score, score);
            add("breadth", score, primary ? score : r / -gap);
            if (trend) add("filtered", score, primary ? score : -gap);
          }
        }
      });
      return { signals, quotes };
    });
    result.push({ date: d.date, rows, series, indices });
  }
  return result;
}
export function replay(
  day,
  scope,
  mode,
  cost = 3,
  weights = null,
  delay = 0,
  snapshot = null,
) {
  const { rows, series, indices, date } = day;
  const trades = [],
    used = new Set();
  let pnl = 0,
    free = 0;
  for (
    let j = 0;
    j < Math.min(76 - delay, rows.length) && trades.length < 5 && pnl > -5;
    j++
  ) {
    if (j < free) continue;
    let pick,
      top = -Infinity;
    for (const s of rows[j].signals) {
      const { key, k } = s;
      if (
        (scope !== "Portfolio" && scope !== symbols[k]) ||
        (key === "orb" && used.has(k))
      )
        continue;
      if (!(
        mode === key ||
        (mode === "pair" && ["breadth", "trend"].includes(key)) ||
        mode === "all" ||
        mode === "adaptive" ||
        (mode === "dev" && BOTS[key]) ||
        (mode === "ours" && !BOTS[key])
      ))
        continue;
      if (mode === "adaptive" && !(weights?.[key] > 0)) continue;
      const score =
        mode === "adaptive"
          ? weights[key]
          : mode === key
            ? (s.rank ?? s.score)
            : s.score;
      if (
        score > top ||
        (mode === "adaptive" && score === top && s.score > pick.score)
      ) {
        pick = s;
        top = score;
      }
    }
    if (!pick) continue;
    const { key, k, score, reason } = pick,
      bot = BOTS[key],
      at = j + 1 + delay;
    if (key === "orb") used.add(k);
    if (at >= rows.length) {
      if (snapshot)
        Object.assign(snapshot, {
          action: "Next open",
          symbol: symbols[k],
          key,
          reason,
        });
      break;
    }
    const entry = rows[at].quotes[k].o,
      sl = entry * 0.99,
      tp = entry * 1.02;
    let exit, why, next;
    for (let z = at; z < rows.length; z++) {
      const b = rows[z].quotes[k];
      if (z === 77 || next) {
        exit = b.o;
        why = next || "SESSION_END";
      } else if (b.o <= sl || b.o >= tp) {
        exit = b.o;
        why = b.o <= sl ? "STOP" : "TARGET";
      } else if (b.l <= sl) {
        exit = sl;
        why = "STOP";
      } else if (b.h >= tp) {
        exit = tp;
        why = "TARGET";
      } else {
        next = bot?.exit(
          indices[k] + z,
          series[k].I,
          "long",
          z - at,
          bot.params,
        );
        continue;
      }
      const gross = 100 * (exit / entry - 1),
        net = gross - ((200 + gross) * cost) / 10000;
      trades.push({
        date,
        symbol: symbols[k],
        key,
        signalMinute: 570 + j * 5 + 5,
        entryMinute: 570 + at * 5,
        exitBarMinute: 570 + z * 5,
        entry,
        exit,
        why,
        score,
        gross,
        net,
        reason,
      });
      free = z;
      pnl += net;
      break;
    }
    if (exit === undefined) {
      if (snapshot)
        Object.assign(snapshot, {
          action: next ? "Exit next open" : "Holding",
          symbol: symbols[k],
          key,
          reason: next || reason,
          entry,
          sl,
          tp,
        });
      break;
    }
  }
  return trades;
}
export function stats(trades) {
  let net = 0,
    peak = 0,
    dd = 0,
    wins = 0,
    am = 0,
    mid = 0,
    pm = 0,
    gross = 0;
  for (const t of trades) {
    net += t.net;
    gross += t.gross;
    peak = Math.max(net, peak);
    dd = Math.max(dd, peak - net);
    if (t.net > 0) wins++;
    if (t.entryMinute < 660) am++;
    else if (t.entryMinute < 840) mid++;
    else pm++;
  }
  return {
    n: trades.length,
    active: new Set(trades.map((t) => t.date)).size,
    wins,
    net,
    gross,
    dd,
    am,
    mid,
    pm,
  };
}
export function compare(days, cost = 3, delay = 0) {
  const out = [];
  for (const scope of [...symbols, "Portfolio"]) {
    const history = [],
      sets = Object.fromEntries(Object.keys(names).map((k) => [k, []]));
    for (const day of days) {
      const today = {},
        weights = {};
      for (const key of Object.keys(names)) {
        if (key === "adaptive" && history.length === 60) {
          for (const id of [...original, "gap", "breadth", "filtered"]) {
            const count = history.reduce((a, x) => a + x[id].n, 0);
            if (count >= 5)
              weights[id] = history.reduce((a, x) => a + x[id].net, 0) / count;
          }
        }
        const tr = replay(day, scope, key, cost, weights, delay);
        today[key] = stats(tr);
        sets[key].push(...tr);
      }
      history.push(today);
      if (history.length > 60) history.shift();
    }
    for (const [mode, trades] of Object.entries(sets))
      out.push({ mode, scope, trades, ...stats(trades) });
  }
  return out;
}
