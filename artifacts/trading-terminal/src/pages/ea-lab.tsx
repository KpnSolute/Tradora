import { useState, useEffect, useMemo } from "react";
import PortfolioLab from "./portfolio-lab";
import { Link } from "wouter";
import { useListAccounts } from "@workspace/api-client-react";
import { BOTS, backtest, barsFixture, buildIndicators } from "@/lib/ea.mjs";

type Bar = { t: number; o: number; h: number; l: number; c: number; v: number };
type Order = {
  status: string;
  filled?: string;
  average?: string;
  symbol?: string;
  qty?: string;
  side?: string;
  price?: string;
};
const dollars = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const control =
  "w-full min-w-0 border border-border bg-background px-3 py-2 text-foreground font-mono";
const button =
  "px-4 py-2 text-sm font-semibold border border-primary text-primary hover:bg-primary/10 disabled:opacity-40";
const panel = "border border-border bg-card p-4 space-y-4";
const strategies = Object.values(BOTS);
const sample = barsFixture();
async function request(id: number, action: string, body?: object) {
  const r = await fetch("/api/ea-paper/" + id + "/" + action, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-EA-Mode": "paper" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "Check the selected account.");
  return result;
}
export default function EALab() {
  const { data } = useListAccounts();
  const accounts = (data || []).filter(
    (a) =>
      a.exchange === "alpaca" && a.status === "active" && a.mode === "paper",
  );
  const [selection, select] = useState(0);
  const account = accounts.find((a) => a.id === selection) ?? accounts[0];
  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <header className="flex flex-wrap gap-4 items-end justify-between">
        <div>
          <p className="text-primary font-mono text-xs tracking-widest">
            STRATEGY RESEARCH / PAPER ONLY
          </p>
          <h1 className="text-3xl font-bold">EA Lab</h1>
        </div>
        {account ? (
          <label>
            Alpaca paper account
            <select
              className={control}
              value={account.id}
              onChange={(e) => select(+e.target.value)}
            >
              {accounts.map((a) => (
                <option value={a.id} key={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <Link href="/accounts" className={button}>
            Connect Alpaca paper
          </Link>
        )}
      </header>
      <PortfolioLab key={"portfolio"+account?.id} id={account?.id??0} request={request}/>
      <AutoSession
        key={"auto" + account?.id}
        id={account?.id ?? 0}
        label={account?.label || ""}
      />
      <Workspace
        key={account?.id ?? 0}
        id={account?.id ?? 0}
        label={account?.label || ""}
      />
    </div>
  );
}
function Workspace({ id, label }: { id: number; label: string }) {
  const [symbol, setSymbol] = useState("SPY"),
    [botId, setBot] = useState("trend");
  const [history, setHistory] = useState<{
    symbol: string;
    feed: string;
    candles: Bar[];
  }>({ symbol: "Demo", feed: "Synthetic stock", candles: sample });
  const [settings, change] = useState({
    stake: 100,
    minScore: 65,
    sl: 1,
    tp: 2,
    costBps: 3,
  });
  const [busy, lock] = useState(false),
    [error, warn] = useState("");
  const [trail, setTrail] = useState(false),
    [short, setShort] = useState(false);
  const bot = strategies.find((b) => b.id === botId)!;
  const cls = history.symbol.includes("/") ? "crypto" : "stock";
  const bars = history.candles;
  const problem = !bot.markets.includes(cls)
    ? "Opening Range Pro requires a US stock or ETF."
    : bars.length < Math.max(206, bot.minBars + 50)
      ? "Received " +
        bars.length +
        " bars. Need " +
        Math.max(206, bot.minBars + 50) +
        " completed bars."
      : settings.stake <= 0 ||
          settings.sl <= 0 ||
          settings.sl >= 100 ||
          settings.tp < 0 ||
          settings.minScore < 0 ||
          settings.minScore > 100 ||
          settings.costBps < 0
        ? "Check the risk settings."
        : "";
  const res = useMemo(
    () =>
      problem
        ? null
        : backtest(
            bars,
            "5Min",
            bot,
            {},
            { ...settings, mode: "pct", trail, trailStart: 1, trailMult: 1 },
            { ...settings, cls, allowShort: cls === "stock" && short },
          ),
    [problem, bars, bot, settings, trail, cls, short],
  );
  const stats = res?.stats;
  const curve: number[] = stats?.curve || [0];
  const min = Math.min(...curve),
    range = Math.max(...curve) - min || 1;
  const signal = useMemo(
    () =>
      res
        ? bot.entry(
            bars.length - 1,
            buildIndicators(bars, "5Min", bot.params),
            bot.params,
            {},
            { cls },
          )
        : null,
    [res, bars, bot, cls],
  );
  async function load() {
    lock(true);
    warn("");
    try {
      await request(id, "check");
      setHistory(
        await request(id, "bars?symbol=" + encodeURIComponent(symbol)),
      );
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {strategies.map((b) => (
          <button
            key={b.id}
            aria-pressed={botId === b.id}
            className={
              "text-left border p-3 " +
              (botId === b.id
                ? "border-primary bg-primary/10"
                : "border-border bg-card")
            }
            onClick={() => setBot(b.id)}
          >
            <strong className="text-sm">{b.name}</strong>
            <div className="text-xs text-muted-foreground mt-1">{b.tag}</div>
          </button>
        ))}
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_310px] gap-4">
        <section className={panel}>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex-1 min-w-24">
              Symbol
              <input
                aria-label="History symbol"
                className={control}
                value={symbol}
                disabled={busy}
                onChange={(e) => setSymbol(e.target.value.trim().toUpperCase())}
              />
            </label>
            <button
              disabled={!id || busy || !symbol}
              className={button}
              onClick={load}
            >
              {busy ? "Loading…" : "Load history"}
            </button>
            <button
              className={button}
              disabled={busy}
              onClick={() => {
                warn("");
                setHistory({
                  symbol: "Demo",
                  feed: "Synthetic stock",
                  candles: sample,
                });
              }}
            >
              Demo
            </button>
          </div>
          {error && (
            <div role="alert" className="text-down">
              {error} Previous dataset retained.
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            {history.symbol} · {history.feed} · {bars.length} × 5 min{" "}
            {bars.length > 0 &&
              " · through " +
                new Date(bars[bars.length - 1].t).toLocaleString()}
          </p>
          <div className="grid grid-cols-2 xl:grid-cols-5 gap-2">
            {Object.entries(settings).map(([key, value], i) => (
              <label className="text-xs text-muted-foreground" key={key}>
                {
                  [
                    "Stake ($)",
                    "Min score",
                    "Stop (%)",
                    "Target (%)",
                    "Cost (bps/side)",
                  ][i]
                }
                <input
                  className={control}
                  type="number"
                  step="any"
                  value={value}
                  onChange={(e) =>
                    change({ ...settings, [key]: +e.target.value })
                  }
                />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label>
              <input
                type="checkbox"
                checked={trail}
                onChange={(e) => setTrail(e.target.checked)}
              />{" "}
              Trail after 1R
            </label>
            <label>
              <input
                type="checkbox"
                checked={short && cls === "stock"}
                disabled={cls === "crypto"}
                onChange={(e) => setShort(e.target.checked)}
              />{" "}
              Simulate stock shorts
            </label>
          </div>
          {problem ? (
            <p role="alert">{problem}</p>
          ) : (
            <>
              <p className="font-mono text-sm">
                Latest bar signal ·{" "}
                {signal
                  ? signal.side.toUpperCase() +
                    " / " +
                    Math.round(signal.score) +
                    " · " +
                    signal.reason
                  : "None"}
              </p>
              {stats?.n ? (
                <>
                  <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                    {[
                      ["Trades", stats.n],
                      ["Win rate", (100 * stats.win).toFixed(1) + "%"],
                      ["Net P/L", dollars(stats.total)],
                      ["Max drawdown", dollars(stats.maxDD)],
                    ].map(([k, v]) => (
                      <div key={k}>
                        <div className="text-xs text-muted-foreground">{k}</div>
                        <strong className="font-mono text-lg">{v}</strong>
                      </div>
                    ))}
                  </div>
                  <svg
                    viewBox="0 0 600 140"
                    role="img"
                    aria-label="Cumulative simulated profit in dollars"
                    className="w-full text-primary bg-background"
                  >
                    <path
                      d={"M0 " + (130 + (120 * min) / range) + " h600"}
                      stroke="currentColor"
                      opacity=".3"
                    />
                    <polyline
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      points={curve
                        .map(
                          (v, i) =>
                            (i * 600) / (curve.length - 1) +
                            "," +
                            (130 - (120 * (v - min)) / range),
                        )
                        .join(" ")}
                    />
                  </svg>
                  <div className="text-sm">
                    Expectancy {dollars(stats.exp)} per trade · Profit factor{" "}
                    {Number.isFinite(stats.pf)
                      ? stats.pf.toFixed(2)
                      : "No losses"}
                  </div>
                  <details>
                    <summary>Simulated trades</summary>
                    <div className="overflow-auto max-h-60">
                      <table className="w-full text-sm text-left">
                        <thead>
                          <tr>
                            <th>Entry time</th>
                            <th>Side</th>
                            <th>Entry</th>
                            <th>Exit</th>
                            <th>Reason</th>
                            <th>Net</th>
                          </tr>
                        </thead>
                        <tbody>
                          {res!.trades.map((t) => (
                            <tr key={t.entryT}>
                              <td>{new Date(t.entryT).toLocaleString()}</td>
                              <td>{t.side}</td>
                              <td>{dollars(t.entry)}</td>
                              <td>{dollars(t.exit)}</td>
                              <td>{t.why}</td>
                              <td>{dollars(t.pnl)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </>
              ) : (
                <p>No qualifying entries on this history.</p>
              )}
            </>
          )}
          <p className="text-xs text-muted-foreground">
            Simulation only. Entries use the next open. Stops take priority when
            both levels are touched. Historical results do not predict returns.
            Signals never submit orders.
          </p>
        </section>
        <Ticket id={id} label={label} source={history.symbol} />
      </div>
    </>
  );
}
function Ticket({
  id,
  label,
  source,
}: {
  id: number;
  label: string;
  source: string;
}) {
  const key = "ea-ticket-" + id;
  const [token, setToken] = useState(() => localStorage.getItem(key) || "");
  const [order, update] = useState<Order | null>(null),
    [busy, lock] = useState(false),
    [error, warn] = useState("");
  const [symbol, setSymbol] = useState("SPY"),
    [side, setSide] = useState("buy"),
    [qty, setQty] = useState("1"),
    [price, setPrice] = useState("");
  const terminal =
    order &&
    ["filled", "canceled", "expired", "rejected"].includes(order.status);
  async function act(action: string) {
    if (busy || !id) return;
    if (
      action === "place" &&
      !window.confirm(
        "Submit PAPER " +
          side +
          " " +
          qty +
          " " +
          symbol +
          " at limit $" +
          price +
          " on " +
          label +
          "?",
      )
    )
      return;
    if (
      action === "cancel" &&
      !window.confirm("Request cancellation of this paper order?")
    )
      return;
    lock(true);
    warn("");
    try {
      const ticket =
        action === "place" ? crypto.randomUUID().replaceAll("-", "") : token;
      if (action === "place") {
        localStorage.setItem(key, ticket);
        setToken(ticket);
        update(null);
      }
      const result =
        action === "status"
          ? await request(id, "status?token=" + ticket)
          : await request(id, action, {
              token: ticket,
              symbol,
              qty: +qty,
              price: +price,
              side,
              confirm: "PAPER",
            });
      update(result);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    if (token && !terminal && !busy && !error) {
      const timer = setTimeout(() => act("status"), order ? 5000 : 100);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [token, terminal, busy, error, order]);
  const valid =
    /^[A-Z][A-Z0-9.]{0,9}(\/USD)?$/.test(symbol) &&
    +qty > 0 &&
    +price > 0 &&
    /^\d+(\.\d{1,2})?$/.test(price) &&
    /^\d+(\.\d{1,8})?$/.test(qty) &&
    (symbol.includes("/") || Number.isSafeInteger(+qty));
  return (
    <aside className={panel}>
      <h2 className="text-lg font-bold">Paper limit order</h2>
      <p className="text-sm text-muted-foreground">
        {id ? label : "Connect a paper account to enable placement."} · Separate
        from the simulation. No attached stop or target.
      </p>
      {(!token || terminal) && (
        <>
          <label className="block">
            Order symbol
            <input
              className={control}
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.trim().toUpperCase())}
            />
          </label>
          {source !== "Demo" && source !== symbol && (
            <button
              className={button}
              onClick={() => {
                setSymbol(source);
                setPrice("");
              }}
            >
              Use {source}
            </button>
          )}
          <label className="block">
            Side
            <select
              className={control}
              value={side}
              onChange={(e) => setSide(e.target.value)}
            >
              <option value="buy">Buy</option>
              <option value="sell">Sell</option>
            </select>
          </label>
          <label className="block">
            Quantity
            <input
              className={control}
              inputMode="decimal"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          </label>
          <label className="block">
            Limit price ($)
            <input
              className={control}
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
          <p>
            {symbol.includes("/")
              ? "Good until canceled"
              : "Day · whole shares"}{" "}
            · {valid ? dollars(+qty * +price) : "Enter quantity and price"}
          </p>
          <button
            disabled={!id || busy || !valid}
            className={button + " w-full"}
            onClick={() => act("place")}
          >
            Review paper order
          </button>
        </>
      )}
      {token && (
        <div className="space-y-3 border-t border-border pt-4" role="status">
          <strong>{order?.status || "Awaiting verification"}</strong>
          {order && (
            <p>
              {order.side} {order.symbol} @ {order.price} · Filled{" "}
              {order.filled} of {order.qty}{" "}
              {order.average && "at $" + order.average}
            </p>
          )}
          {!terminal && (
            <>
              <button
                disabled={busy}
                className={button}
                onClick={() => act("status")}
              >
                Refresh status
              </button>
              {order && order.status !== "pending_cancel" && (
                <button
                  disabled={busy}
                  className={button}
                  onClick={() => act("cancel")}
                >
                  Cancel order
                </button>
              )}
            </>
          )}
          {error && (
            <>
              <p role="alert">{error}</p>
              <p className="break-all text-xs">
                Check Alpaca for ea-{id}-{token}
              </p>
              <button
                className={button}
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      "Have you verified the order at Alpaca? This only forgets local tracking, leaving any broker order active.",
                    )
                  ) {
                    localStorage.removeItem(key);
                    setToken("");
                    update(null);
                    warn("");
                  }
                }}
              >
                Forget local tracking
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
type Session = {
  done: boolean;
  stopping: boolean;
  reason: string;
  end: number;
  bars: number;
  entries: number;
  qty: number;
  realized: number;
  errors: number;
  pending?: { side: string };
};
function AutoSession({ id, label }: { id: number; label: string }) {
  const [session, setSession] = useState<Session | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false);
  const active = session && !session.done;
  useEffect(() => {
    if (!id || busy) return;
    let ignore = false;
    async function poll() {
      try {
        const value = await request(id, "run");
        if (!ignore) {
          setSession(value);
          setReady(true);
        }
      } catch {
        if (!ignore) {
          setReady(false);
          setMessage(
            "Cannot verify session. Check the server and Alpaca before starting.",
          );
        }
      }
    }
    void poll();
    const timer = setInterval(poll, 10000);
    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [id, busy]);
  async function run() {
    const text = active
      ? "Stop entries and sell only BTC held by this session?"
      : "Start eight hours of automatic BTC/USD paper trading on " +
        label +
        "? Up to five $100 entries. Uses market orders. Exits at session end.";
    if (!confirm(text)) return;
    setBusy(true);
    setMessage("");
    try {
      setSession(
        await request(id, active ? "stop" : "start", {
          confirm: "PAPER",
          strategy: "revert",
          symbol: "BTC/USD",
        }),
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={panel}>
      <div className="flex flex-wrap justify-between gap-3 items-center">
        <div>
          <p className="text-primary text-xs tracking-widest">
            AUTOMATED PAPER SESSION
          </p>
          <h2 className="font-bold text-lg">
            BTC/USD · Reversion Engine · 8 hours
          </h2>
        </div>
        <button
          className={button}
          disabled={
            !id || !ready || busy || (session?.stopping && !session.done)
          }
          onClick={run}
        >
          {active ? "Stop and close bot position" : "Start automated paper run"}
        </button>
      </div>
      <p className="text-sm">
        Long only · $100 per entry · 5 entries maximum · 1 position · 1% stop ·
        2% target · $5 realized loss cutoff · minimum score 65
      </p>
      <p className="text-sm text-muted-foreground">
        Uses the fixed settings above, independent of the backtest below. Use
        one dedicated paper account on a single server. Stops are monitored by
        the server. A server restart interrupts monitoring and may leave
        positions open. Keep the account connected until stopped.
      </p>
      {session && (
        <div role="status" className="font-mono text-sm">
          {session.done ? "Ended" : session.stopping ? "Stopping" : "Running"} ·{" "}
          {session.reason} · {session.bars} bars · {session.entries}/5 entries ·{" "}
          {session.qty} BTC · {dollars(session.realized)} realized before fees ·{" "}
          {session.errors} errors · End {new Date(session.end).toLocaleString()}{" "}
          {session.pending && " · Pending " + session.pending.side}
        </div>
      )}
      {message && <p role="alert">{message}</p>}
    </section>
  );
}
