import sessionsData from "@/lib/session-study.json";
import { plans, sim } from "@/lib/sessions.mjs";
const sessionNames: Record<string, string> = {
  prior: "Previous pair",
  morning: "Morning only",
  deepOnly: "Midday · deep dip",
  midday: "Midday · rebound",
  closeFlat: "Closing · flat",
  closeOvernight: "Closing · overnight",
  morningMid: "Morning + rebound",
  morningClose: "Morning + overnight",
  fullFlat: "Rebound · flat",
  fullOvernight: "Rebound · overnight",
  deepFlat: "Deep dip · flat",
  deepMid: "Deep dip · overnight",
};
import { useState, useEffect } from "react";
import study from "@/lib/equity-study.json";
import {
  names,
  symbols,
  prepare,
  replay,
  type Snapshot,
} from "@/lib/portfolio.mjs";

const usd = (v: number) =>
  v.toLocaleString("en-US", { style: "currency", currency: "USD" });
const control =
  "bg-background border border-border px-3 py-2 text-sm max-w-full";
const et = (t: number) =>
  new Date(t).toLocaleString("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  });
type Props = {
  id: number;
  request: (id: number, action: string) => Promise<any>;
};
export default function PortfolioLab({ id, request }: Props) {
  const [scope, setScope] = useState("Portfolio"),
    [year, setYear] = useState<keyof typeof study>("All");
  const [sort, setSort] = useState<
    "net" | "n" | "pm" | "higherCost" | "delayed"
  >("net");
  const [mode, setMode] = useState("all"),
    [active, setActive] = useState(false);
  const [message, setMessage] = useState("");
  const { sessions, rows } = study[year];
  const ranked = rows
    .filter((r) => r.scope === scope)
    .sort((a, b) => b[sort] - a[sort]);
  useEffect(() => {
    if (!active || !id) return;
    let done = false,
      timer: ReturnType<typeof setTimeout>;
    async function scan() {
      try {
        const now = Date.now();
        const [calendar, ...history] = await Promise.all(
          ["calendar", ...symbols.map((s) => "bars?symbol=" + s)].map((path) =>
            request(id, path),
          ),
        );
        const date = new Date(now).toLocaleDateString("sv-SE", {
          timeZone: "America/New_York",
        });
        const days = prepare(
          Object.fromEntries(history.map((h) => [h.symbol, h.candles])),
          calendar,
          date,
          now,
        );
        const day = days.at(-1);
        if (!day)
          throw Error(
            "Waiting for synchronized five-minute IEX bars on a full trading day.",
          );
        const last = day.rows.at(-1)!.quotes[0].t + 300000;
        if (now - last > 330000 && day.rows.length < 78)
          throw Error("Data is stale. Simulation paused.");
        const state: Snapshot = {
          action: day.rows.length === 78 ? "Session complete" : "Flat",
        };
        const trades = plans[mode]
          ? sim(
              day,
              scope === "Portfolio"
                ? [0, 1, 2, 3, 4]
                : [symbols.indexOf(scope)],
              plans[mode],
              3,
              0,
              state,
            )
          : replay(day, scope, mode, 3, null, 0, state);
        if (!done)
          setMessage(
            [
              day.date + " through " + et(last) + " ET",
              state.action,
              state.symbol,
              state.key && (names[state.key] ?? state.key),
              state.reason,
              state.entry &&
                "Entry " +
                  usd(state.entry) +
                  " / stop " +
                  usd(state.sl!) +
                  " / target " +
                  usd(state.tp!),
              trades.length + " closed",
              usd(trades.reduce((n, t) => n + t.net, 0)) +
                " simulated realized",
            ]
              .filter(Boolean)
              .join(" · "),
          );
      } catch (e) {
        if (!done) setMessage((e as Error).message);
      } finally {
        if (!done) timer = setTimeout(scan, 60000);
      }
    }
    setMessage("Synchronizing five stocks…");
    scan();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [active, id, mode, scope, request]);
  return (
    <section className="border border-border bg-card p-4 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">
            Intraday strategy comparison
          </h2>
          <p className="text-sm text-muted-foreground">
            IEX · Jan 2023 – Dec 18, 2026 · {sessions} complete sessions ·
            simulated USD
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Stock universe"
            className={control}
            value={scope}
            onChange={(e) => setScope(e.target.value)}
          >
            {["Portfolio", ...symbols].map((s) => (
              <option key={s} value={s}>
                {s === "Portfolio" ? "Five stocks" : s}
              </option>
            ))}
          </select>
          <select
            aria-label="Study year"
            className={control}
            value={year}
            onChange={(e) => setYear(e.target.value as keyof typeof study)}
          >
            {["All", "2023", "2024", "2025", "2026"].map((y) => (
              <option key={y} value={y}>
                {y === "All" ? "All years" : y}
              </option>
            ))}
          </select>
          <select
            aria-label="Rank by"
            className={control}
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
          >
            {Object.entries({
              net: "Net profit",
              n: "Trade count",
              pm: "Afternoon trades",
              higherCost: "Higher cost",
              delayed: "Late entry",
            }).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="text-sm w-full whitespace-nowrap text-right tabular-nums">
          <thead className="text-muted-foreground">
            <tr>
              {[
                "Strategy",
                "Net",
                "Trades",
                "Active days",
                "Win %",
                "Drawdown",
                "AM",
                "Midday",
                "PM",
                "5 bp net",
                "Late net",
              ].map((x) => (
                <th className="px-2 pb-2 first:text-left" key={x}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ranked.map((r) => (
              <tr
                key={r.mode}
                className="border-t border-border hover:bg-muted/40"
              >
                <td className="text-left p-2 font-medium">{r.strategy}</td>
                <td className={r.net < 0 ? "text-red-500" : "text-emerald-500"}>
                  {usd(r.net)}
                </td>
                {[
                  r.n,
                  r.active,
                  r.n ? ((100 * r.wins) / r.n).toFixed(1) : "—",
                  usd(r.dd),
                  r.am,
                  r.mid,
                  r.pm,
                  usd(r.higherCost),
                  usd(r.delayed),
                ].map((v, i) => (
                  <td className="px-2" key={i}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">
        ET entries before 11 am, 11 am to 2 pm, and from 2 pm. One $100 long at
        a time, up to five daily. Net includes 3 bp per side. Stress columns use
        5 bp or a five-minute entry delay. Drawdown uses closed trades. Breadth
        + Trend Rider was selected after review. Historical results are
        exploratory.
      </p>
      <div className="border-t border-border pt-4 space-y-2">
        <h3 className="font-semibold">
          Session engines · {scope} · {year}
        </h3>
        <p className="text-sm text-muted-foreground">
          Matched study with 917 sessions across all years. Two dates excluded
          for missing next-open data. Only closing entries can carry. Software
          stops cannot protect overnight gaps.
        </p>
        <div className="overflow-x-auto">
          <table className="text-sm w-full whitespace-nowrap text-right tabular-nums">
            <thead>
              <tr>
                {[
                  "Engine",
                  "Net USD",
                  "Trades",
                  "AM",
                  "Midday",
                  "PM",
                  "Overnight",
                  "Worst trade",
                  "Drawdown",
                ].map((x) => (
                  <th className="px-2 pb-2 first:text-left" key={x}>
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sessionsData
                .filter((r) => r.year === year && r.scope === scope)
                .sort((a, b) => b.net - a.net)
                .map((r) => (
                  <tr key={r.strategy} className="border-t border-border">
                    <td className="text-left p-2">
                      {sessionNames[r.strategy]}
                    </td>
                    {[
                      usd(r.net),
                      r.n,
                      r.am,
                      r.mid,
                      r.pm,
                      r.overnight,
                      usd(r.worst),
                      usd(r.dd),
                    ].map((x, i) => (
                      <td key={i} className="px-2">
                        {x}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <h3 className="font-semibold">Today’s simulated scanner · {scope}</h3>
        <p className="text-sm text-muted-foreground">
          Replays completed bars from the open and refreshes every minute while
          this page stays open. No orders. Rolling selector requires longer
          history and is study-only.
        </p>
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Scanner strategy"
            className={control}
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            {Object.entries({ ...names, ...sessionNames })
              .filter(([k]) => k !== "adaptive" && k !== "prior")
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </select>
          <button
            disabled={!id}
            onClick={() => setActive(!active)}
            className="border border-primary text-primary px-4 py-2 disabled:opacity-50"
          >
            {active ? "Stop scanner" : "Start scanner"}
          </button>
        </div>
        <p role="status" className="text-sm">
          {!id
            ? "Connect Alpaca paper to scan."
            : active
              ? message
              : "Scanner off"}
        </p>
      </div>
    </section>
  );
}
