import { Router, type IRouter } from "express";
import { and, eq } from "drizzle-orm";
import { db, tradingAccountsTable as accounts } from "@workspace/db";
import { paperLab } from "../lib/ea-paper";

import { runner } from "../lib/ea-runner.mjs";
const jobs = new Map<string, ReturnType<typeof runner>>(),
  busy = new Set<string>();
const router: IRouter = Router();
router.all("/ea-paper/:account/:action", async (req, res) => {
  const userId = req.session?.userId;
  res.set("Cache-Control", "no-store");
  if (!userId) {
    res.sendStatus(401);
    return;
  }
  const id = Number(req.params.account),
    action = String(req.params.action);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.sendStatus(400);
    return;
  }
  const write = ["place", "cancel", "start", "stop"].includes(action);
  if (req.method !== (write ? "POST" : "GET")) {
    res.sendStatus(405);
    return;
  }
  if (
    write &&
    (!req.is("application/json") ||
      req.get("X-EA-Mode") !== "paper" ||
      req.get("Sec-Fetch-Site") === "cross-site" ||
      req.body?.confirm !== "PAPER")
  ) {
    res.sendStatus(403);
    return;
  }
  try {
    const [row] = await db
      .select()
      .from(accounts)
      .where(
        and(
          eq(accounts.id, id),
          eq(accounts.userId, userId),
          eq(accounts.exchange, "alpaca"),
          eq(accounts.status, "active"),
          eq(accounts.mode, "paper"),
        ),
      )
      .limit(1);
    if (!row) {
      res.status(404).json({ error: "Select an active Alpaca paper account." });
      return;
    }
    const lab = paperLab(row, userId);
    const jobKey = userId + "-" + id;
    const job = jobs.get(jobKey);
    const active = job && !job.state.done;
    if (action === "run") {
      res.json(job?.state ?? null);
      return;
    }
    if (action === "stop") {
      if (!job) {
        res
          .status(409)
          .json({
            error: "No session in this process. Verify positions at Alpaca.",
          });
        return;
      }
      job.stop();
      res.json(job.state);
      return;
    }
    if (action === "start") {
      if (req.body?.strategy !== "revert" || req.body?.symbol !== "BTC/USD") {
        res.status(400).json({ error: "Only BTC/USD Reversion is enabled." });
        return;
      }
      if (active || job?.state.pending || job?.state.qty || busy.has(jobKey)) {
        res.status(409).json({ error: "Review the existing session first." });
        return;
      }
      busy.add(jobKey);
      try {
        await lab.check();
        const exposure = await lab.btcExposure();
        if (exposure.qty !== 0 || exposure.open) {
          res
            .status(409)
            .json({
              error: "Existing BTC/USD exposure. Use a separate paper account.",
            });
          return;
        }
        const session = runner(lab, () => {});
        jobs.set(jobKey, session);
        const timer = setInterval(async () => {
          if (session.state.done) {
            clearInterval(timer);
            return;
          }
          await session.tick();
        }, 5000);
        timer.unref();
        void session.tick();
        res.status(201).json(session.state);
        return;
      } finally {
        busy.delete(jobKey);
      }
    }
    if (action === "place" && (active || busy.has(jobKey))) {
      res
        .status(409)
        .json({ error: "A paper session is active. Manual placement paused." });
      return;
    }

    switch (action) {
      case "check":
        res.json(await lab.check());
        break;
      case "calendar":
        res.json(await lab.calendar());
        break;
      case "bars":
        res.json(await lab.bars(String(req.query.symbol)));
        break;
      case "place":
        busy.add(jobKey);
        try {
          res.status(201).json(await lab.place(req.body));
        } finally {
          busy.delete(jobKey);
        }
        break;
      case "status":
        res.json(await lab.status(String(req.query.token)));
        break;
      case "cancel":
        res.json(await lab.cancel(req.body.token));
        break;
      default:
        res.sendStatus(404);
    }
  } catch (e) {
    const invalid = e instanceof Error && e.message.startsWith("Invalid ");
    res.status(invalid ? 400 : 502).json({
      error: invalid
        ? "Check symbol, quantity and price."
        : write
          ? "Response unconfirmed. Check order status before retrying."
          : "Could not verify with Alpaca. Check the connected paper account.",
    });
  }
});
export default router;
