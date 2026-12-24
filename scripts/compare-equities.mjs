import fs from "node:fs";
import {
  prepare,
  compare,
  stats,
  names,
  symbols,
} from "../artifacts/trading-terminal/src/lib/portfolio.mjs";
const [dest, ...files] = process.argv.slice(2);
if (!files.length)
  throw Error(
    "Provide output directory and chronological Alpaca bars/calendar JSON files",
  );
const inputs = files.map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
const calendar = inputs
  .flatMap((x) => x.cal)
  .filter((d) => d.date >= "2022-11-01");
const bars = Object.fromEntries(
  symbols.map((s) => [
    s,
    inputs.flatMap((x) => x.bars[s]).filter((b) => b.t >= "2022-11-01"),
  ]),
);
const days = prepare(bars, calendar);
console.log(days.length, days[0].date, days.at(-1).date);
const base = compare(days),
  stress = compare(days, 5),
  lag = compare(days, 3, 1);
fs.mkdirSync(dest, { recursive: true });
const rows = [],
  ledger = [],
  summary = {};
for (const year of ["All", "2023", "2024", "2025", "2026"]) {
  const match = (x) => year === "All" || x.date.startsWith(year);
  const sessions = days.filter(match).length;
  summary[year] = {
    sessions,
    rows: base.map(({ scope, mode, trades }, i) => {
      const t = trades.filter(match),
        m = stats(t),
        higherCost = stats(stress[i].trades.filter(match)).net,
        delayed = stats(lag[i].trades.filter(match)).net;
      if (year === "All")
        for (const { reason, ...trade } of t)
          ledger.push({ scope, mode, ...trade });
      const item = {
        year,
        scope,
        mode,
        strategy: names[mode],
        sessions,
        ...m,
        higherCost,
        delayed,
      };
      rows.push(item);
      return item;
    }),
  };
}
function write(name, records) {
  const keys = Object.keys(records[0]);
  fs.writeFileSync(
    dest + "/" + name + ".csv",
    [
      keys.join(","),
      ...records.map((r) => keys.map((k) => r[k]).join(",")),
    ].join("\r\n") + "\r\n",
  );
}
write("matrix", rows);
write("ledger", ledger);
write(
  "coverage",
  calendar
    .filter((d) => d.date >= "2023")
    .map((d) => ({
      date: d.date,
      included: days.some((x) => x.date === d.date),
      close: d.close,
    })),
);
fs.writeFileSync(
  dest + "/study.json",
  JSON.stringify(summary, (_, v) =>
    typeof v === "number" ? +v.toFixed(5) : v,
  ),
);
console.table(
  rows
    .filter((x) => x.scope === "Portfolio" && x.year === "All")
    .map(({ mode, n, net, dd, am, mid, pm, higherCost, delayed }) => ({
      mode,
      n,
      net,
      dd,
      am,
      mid,
      pm,
      higherCost,
      delayed,
    })),
);
