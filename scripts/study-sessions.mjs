import fs from "node:fs";
import {
  symbols,
  prepare,
  replay,
  stats,
  startOf,
} from "../artifacts/trading-terminal/src/lib/portfolio.mjs";
import { plans, sim } from "../artifacts/trading-terminal/src/lib/sessions.mjs";
const [dest, mode, ...paths] = process.argv.slice(2);
const inputs = paths.map((p) => JSON.parse(fs.readFileSync(p)));
const cal = inputs.flatMap((x) => x.cal).filter((x) => x.date >= "2022-11-01");
const data = Object.fromEntries(
  symbols.map((s) => [
    s,
    inputs.flatMap((x) => x.bars[s]).filter((b) => b.t >= "2022-11-01"),
  ]),
);
let days = prepare(data, cal);
for (const day of days) {
  const next = cal[cal.findIndex((x) => x.date === day.date) + 1];
  day.next = next?.date;
  day.delayedOpen = process.env.EXIT_DELAY === "1";
  day.opens = day.series.map(({ m, raw }, k) => {
    const b =
      next &&
      raw[
        m.get(
          startOf(next.date) + (process.env.EXIT_DELAY === "1" ? 300000 : 0),
        )
      ];
    return (
      next &&
      m.has(startOf(next.date)) &&
      m.has(startOf(next.date) + 300000) &&
      b &&
      (b.o * b.scale) / raw[day.indices[k]].scale
    );
  });
}
days = days.filter((d) => d.next && d.opens.every(Number.isFinite));
console.log(days.length);
const all = [0, 1, 2, 3, 4];
fs.mkdirSync(dest, { recursive: true });
if (mode === "search") {
  const grid = [];
  for (const part of ["midday", "closing"])
    for (const start of part === "midday"
      ? [660, 720, 780]
      : [840, 870, 900, 930])
      for (const min of [0.5, 1, 1.5, 2, 2.5, 3])
        for (const side of [-1, 1])
          for (const bounce of [false, true])
            for (const market of [0, 1, -1])
              for (const night of part === "midday" ? [false] : [false, true]) {
                const rule = {
                    start,
                    end: part === "midday" ? 840 : 955,
                    min,
                    side,
                    bounce,
                    market,
                  },
                  plan = { [part]: rule, night };
                const tr = days
                  .filter((d) => d.next < "2026")
                  .flatMap((d) => sim(d, all, plan));
                const annual = ["2023", "2024", "2025"].map(
                  (y) => stats(tr.filter((t) => t.date.startsWith(y))).net,
                );
                const { n, net, dd } = stats(tr);
                grid.push({
                  part,
                  plan,
                  n,
                  net,
                  dd,
                  annual,
                  score: net - dd * 0.25 + Math.min(...annual),
                });
              }
  fs.writeFileSync(dest + "/grid.json", JSON.stringify(grid));
  for (const part of ["midday", "closing"])
    for (const night of part === "midday" ? [false] : [true, false]) {
      const a = grid
        .filter((g) => g.part === part && g.plan.night === night && g.n >= 60)
        .sort((a, b) => b.score - a.score);
      console.log(JSON.stringify(a.slice(0, 2)));
    }
} else {
  const ledger = [],
    report = [];
  for (const [idx, scope] of [...symbols, "Portfolio"].entries())
    for (const [strategy, plan] of Object.entries(plans)) {
      const run = (cost, delay) =>
        days.flatMap((d) =>
          plan
            ? sim(d, idx === 5 ? all : [idx], plan, cost, delay)
            : replay(d, scope, "pair", cost, null, delay).map((t) => ({
                ...t,
                part:
                  t.entryMinute < 660
                    ? "morning"
                    : t.entryMinute < 840
                      ? "midday"
                      : "closing",
                exitDate: t.date,
              })),
        );
      const trades = run(3, 0),
        stress = run(5, 0),
        late = run(3, 1);
      for (const t of trades) ledger.push({ scope, strategy, ...t });
      for (const year of ["All", "2023", "2024", "2025", "2026"]) {
        const match = (t) => year === "All" || t.date.startsWith(year);
        const a = trades.filter(match),
          m = stats(a);
        report.push({
          year,
          scope,
          strategy,
          sessions: days.filter(match).length,
          ...m,
          overnight: a.filter((x) => x.why === "overnight").length,
          worst: Math.min(0, ...a.map((t) => t.net)),
          stress: stats(stress.filter(match)).net,
          late: stats(late.filter(match)).net,
        });
      }
    }
  function csv(file, a, keys = Object.keys(a[0])) {
    fs.writeFileSync(
      dest + "/" + file + ".csv",
      [keys, ...a.map((t) => keys.map((k) => t[k]))]
        .map((row) => row.join(","))
        .join("\r\n") + "\r\n",
    );
  }
  csv("results", report);
  csv(
    "trades",
    ledger,
    "scope strategy date symbol part key entryMinute exitDate exitBarMinute entry exit why gross net".split(
      " ",
    ),
  );
  fs.writeFileSync(
    dest + "/results.json",
    JSON.stringify(report, (_, v) =>
      typeof v === "number" ? +v.toFixed(6) : v,
    ),
  );
  for (const x of report.filter(
    (x) =>
      (x.scope === "Portfolio" && ["2026", "All"].includes(x.year)) ||
      (x.strategy === "fullOvernight" && x.year === "All"),
  ))
    console.log(
      x.year,
      x.scope,
      x.strategy,
      x.n,
      x.net.toFixed(2),
      x.dd.toFixed(2),
      x.am,
      x.mid,
      x.pm,
      x.overnight,
      x.stress.toFixed(2),
      x.late.toFixed(2),
    );
}
