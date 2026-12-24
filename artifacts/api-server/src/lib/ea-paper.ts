type Account = {
  id: number;
  userId: number;
  exchange: string;
  mode: string;
  status: string;
  apiKey: string;
  apiSecret: string;
};
export const validSymbol = (s: unknown): s is string =>
  typeof s === "string" && /^[A-Z][A-Z0-9.]{0,9}(?:\/USD)?$/.test(s);
export function paperLab(
  a: Account,
  userId: number,
  send: typeof fetch = fetch,
) {
  if (
    a.userId !== userId ||
    a.mode !== "paper" ||
    a.exchange !== "alpaca" ||
    a.status !== "active" ||
    !a.apiKey ||
    !a.apiSecret
  )
    throw Error("Account unavailable");
  const prefix = "ea-" + a.id + "-";
  const paper = "https://paper-api.alpaca.markets/v2/";
  const data = "https://data.alpaca.markets/";
  async function call(
    path: string,
    method = "GET",
    body?: unknown,
  ): Promise<Record<string, any>> {
    const r = await send(path, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        "APCA-API-KEY-ID": a.apiKey,
        "APCA-API-SECRET-KEY": a.apiSecret,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw Error("Alpaca HTTP " + r.status);
    if (r.status === 204) return {};
    const data = await r.json();
    if (!data || typeof data !== "object") throw Error("Invalid response");
    return data as Record<string, unknown>;
  }
  async function check() {
    const acct = await call(paper + "account");
    if (
      acct.status !== "ACTIVE" ||
      acct.trading_blocked ||
      acct.account_blocked
    )
      throw Error("Account blocked");
    return { status: "ACTIVE", mode: "paper" };
  }
  function project(o: any) {
    if (!o.client_order_id?.startsWith(prefix)) throw Error("Wrong order");
    return {
      clientId: o.client_order_id,
      symbol: o.symbol,
      side: o.side,
      qty: o.qty,
      filled: o.filled_qty,
      status: o.status,
      price: o.limit_price,
      average: o.filled_avg_price,
    };
  }
  function idFor(token: string) {
    if (!/^[a-f0-9]{32}$/.test(token)) throw Error("Invalid ticket");
    return prefix + token;
  }
  async function lookup(token: string) {
    const clientId = idFor(token);
    const order = await call(
      paper + "orders:by_client_order_id?client_order_id=" + clientId,
    );
    if (
      order.client_order_id !== clientId ||
      !/^[a-f0-9-]{36}$/i.test(order.id)
    )
      throw Error("Order mismatch");
    return order;
  }
  return {
    check,
    async calendar() {
      const day = (t: number) => new Date(t).toISOString().slice(0, 10);
      const now = Date.now();
      const result = await call(
        paper +
          "calendar?start=" +
          day(now - 65 * 86400000) +
          "&end=" +
          day(now),
      );
      if (!Array.isArray(result)) throw Error("No calendar");
      return result.map(({ date, close }) => ({ date, close }));
    },
    async btcExposure() {
      const positions = await call(paper + "positions");
      const orders = await call(
        paper + "orders?status=open&symbols=BTC%2FUSD&limit=100",
      );
      if (!Array.isArray(positions) || !Array.isArray(orders))
        throw Error("Missing exposure");
      const p = positions.find((x) => x.symbol.replace("/", "") === "BTCUSD");
      return {
        qty: p ? Number(p.qty) : 0,
        available: p ? Number(p.qty_available ?? p.qty) : 0,
        price: p ? Number(p.current_price) : 0,
        open: orders.length,
      };
    },
    async autoOrder(token: string, side: "buy" | "sell", amount: string) {
      if (side !== "buy" && side !== "sell") throw Error("Invalid side");
      if (
        side === "sell" &&
        (!/^\d+(\.\d{1,9})?$/.test(amount) || !(+amount > 0))
      )
        throw Error("Invalid quantity");
      const client_order_id = idFor(token);
      const o = await call(paper + "orders", "POST", {
        symbol: "BTC/USD",
        side,
        type: "market",
        time_in_force: "ioc",
        client_order_id,
        ...(side === "buy" ? { notional: "100" } : { qty: amount }),
      });
      if (o.client_order_id !== client_order_id) throw Error("Order mismatch");
      return project(o);
    },
    async bars(symbol: string, limit = 3000) {
      if (!validSymbol(symbol)) throw Error("Invalid symbol");
      const crypto = symbol.includes("/");
      const path = crypto ? "v1beta3/crypto/us/bars" : "v2/stocks/bars";
      const now = Date.now();
      const q = new URLSearchParams({
        symbols: symbol,
        timeframe: "5Min",
        sort: "desc",
        limit: String(limit),
        start: new Date(now - 65 * 86400000).toISOString(),
      });
      if (!crypto) q.set("feed", "iex");
      const result = await call(data + path + "?" + q);
      const candles = (result.bars?.[symbol] ?? [])
        .map((b: any) => ({
          t: Date.parse(b.t),
          o: b.o,
          h: b.h,
          l: b.l,
          c: b.c,
          v: b.v,
        }))
        .filter(
          (b: any) =>
            Object.values(b).every(Number.isFinite) &&
            b.t + 300000 <= now &&
            b.l > 0 &&
            b.l <= Math.min(b.o, b.c) &&
            b.h >= Math.max(b.o, b.c) &&
            b.v >= 0,
        )
        .reverse();
      return { symbol, candles, feed: crypto ? "US crypto" : "IEX" };
    },
    async place(input: any) {
      const { symbol, side, qty, price, token, confirm } = input;
      const client_order_id = idFor(token);
      if (
        confirm !== "PAPER" ||
        !validSymbol(symbol) ||
        !["buy", "sell"].includes(side) ||
        typeof qty !== "number" ||
        !Number.isFinite(qty) ||
        qty <= 0 ||
        (!symbol.includes("/") && !Number.isSafeInteger(qty)) ||
        !/^\d+(\.\d{1,8})?$/.test(String(qty)) ||
        typeof price !== "number" ||
        !(price > 0) ||
        !/^\d+(\.\d{1,2})?$/.test(String(price)) ||
        !Number.isFinite(qty * price)
      )
        throw Error("Invalid order");
      await check();
      const o = await call(paper + "orders", "POST", {
        symbol,
        side,
        qty: String(qty),
        limit_price: String(price),
        type: "limit",
        time_in_force: symbol.includes("/") ? "gtc" : "day",
        client_order_id,
      });
      if (o.client_order_id !== client_order_id) throw Error("Order mismatch");
      return project(o);
    },
    async status(token: string) {
      return project(await lookup(token));
    },
    async cancel(token: string) {
      const o = await lookup(token);
      if (["filled", "canceled", "expired", "rejected"].includes(o.status))
        return project(o);
      await call(paper + "orders/" + o.id, "DELETE");
      return { ...project(o), status: "pending_cancel" };
    },
  };
}
