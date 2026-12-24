import { symbols } from "./portfolio.mjs";
import { BOTS } from "./ea.mjs";
// Evaluate only completed bars. Minute is the first eligible fill, Eastern.
export function sessionSignal(rows, j, rule, eligible) {
  const minute = 575 + 5 * j;
  if (minute < rule.start || minute >= rule.end) return null;
  const now = rows[j].quotes,
    open = rows[0].quotes;
  const moves = now.map((b, k) => 100 * (b.c / open[k].o - 1));
  const breadth = moves.slice(0, 5).filter((x) => x > 0).length;
  if ((rule.market === 1 && breadth < 3) || (rule.market === -1 && breadth > 2))
    return null;
  let pick;
  for (let k = 0; k < now.length; k++) {
    if (!eligible.includes(k)) continue;
    const b = now[k],
      move = moves[k],
      recent = 100 * (b.c / rows[j - 6].quotes[k].c - 1);
    const strength = rule.side * move;
    if (
      strength < rule.min ||
      strength > 8 ||
      (rule.bounce && recent <= 0) ||
      (!rule.bounce && recent >= 0)
    )
      continue;
    if (!pick || strength > pick.score)
      pick = {
        k,
        score: strength,
        key: minute < 840 ? "midday" : "closing",
        reason:
          "Since open " +
          move.toFixed(2) +
          "%, last 30m " +
          recent.toFixed(2) +
          "%",
      };
  }
  return pick;
}
export function morningSignal(row, eligible) {
  let best;
  for (const s of row.signals)
    if (
      eligible.includes(s.k) &&
      ["trend", "breadth"].includes(s.key) &&
      (!best || s.score > best.score)
    )
      best = s;
  return best;
}
export function morningExit(day, k, z, at) {
  const bot = BOTS.trend;
  return bot.exit(
    day.indices[k] + z,
    day.series[k].I,
    "long",
    z - at,
    bot.params,
  );
}
export const selected = {
  deep: { start: 780, end: 840, min: 3, side: -1, bounce: false, market: -1 },
  midday: { start: 720, end: 840, min: 0.5, side: -1, bounce: true, market: 1 },
  closing: { start: 900, end: 955, min: 1, side: 1, bounce: false, market: 0 },
};

const { midday, closing } = selected;
export const plans = {
  prior: null,
  morning: { morning: true },
  midday: { midday },
  closeFlat: { closing },
  closeOvernight: { closing, night: true },
  morningMid: { morning: true, midday },
  morningClose: { morning: true, closing, night: true },
  fullFlat: { morning: true, midday, closing },
  fullOvernight: { morning: true, midday, closing, night: true },
  deepOnly: { midday: selected.deep },
  deepFlat: { morning: true, midday: selected.deep, closing },
  deepMid: { morning: true, midday: selected.deep, closing, night: true },
};
export function sim(d, eligible, plan, cost = 3, delay = 0, snapshot = null) {
  const { rows, date } = d,
    tr = [],
    used = new Set();
  let pnl = 0;
  for (
    let j = 0;
    j < rows.length && j < 76 - delay && tr.length < 5 && pnl > -5;
    j++
  ) {
    const part = j < 17 ? "morning" : j < 53 ? "midday" : "closing";
    if (!plan[part] || used.has(part)) continue;
    const pick =
      part === "morning"
        ? morningSignal(rows[j], eligible)
        : sessionSignal(rows, j, plan[part], eligible);
    if (!pick) continue;
    const { k, key } = pick;
    used.add(part);
    const overnight = part === "closing" && plan.night && (d.next || snapshot);
    const at = j + 1 + delay;
    if (at >= rows.length) {
      if (snapshot)
        Object.assign(snapshot, {
          action: "Next open",
          symbol: symbols[k],
          key,
          reason: pick.reason,
        });
      break;
    }
    const entry = rows[at].quotes[k].o,
      sl = entry * 0.99,
      tp = entry * 1.02;
    let exit, why, next;
    for (let z = at; z <= 78; z++) {
      if (snapshot && z >= rows.length) {
        Object.assign(snapshot, {
          action: next
            ? "Exit next open"
            : overnight
              ? "Holding to next open"
              : "Holding",
          symbol: symbols[k],
          key,
          entry,
          sl,
          tp,
          reason: pick.reason,
        });
        return tr;
      }
      const b = rows[z]?.quotes[k];
      if (z === 78) {
        if (!d.opens[k]) throw Error("Missing next open " + date + symbols[k]);
        exit = d.opens[k];
        why = "overnight";
      } else if (next || (z === 77 && !overnight)) {
        exit = b.o;
        why = next || "session";
      } else if (b.o <= sl || b.o >= tp) {
        exit = b.o;
        why = b.o <= sl ? "stop" : "target";
      } else if (b.l <= sl) {
        exit = sl;
        why = "stop";
      } else if (b.h >= tp) {
        exit = tp;
        why = "target";
      } else {
        if (key === "trend") next = morningExit(d, k, z, at);
        continue;
      }
      const gross = 100 * (exit / entry - 1),
        net = gross - ((200 + gross) * cost) / 1e4;
      tr.push({
        date,
        symbol: symbols[k],
        part,
        key,
        entryMinute: 570 + at * 5,
        exitDate: z === 78 ? d.next : date,
        exitBarMinute: z === 78 ? (d.delayedOpen ? 575 : 570) : 570 + z * 5,
        entry,
        exit,
        why,
        gross,
        net,
      });
      pnl += net;
      j = z - 1;
      break;
    }
  }
  return tr;
}
