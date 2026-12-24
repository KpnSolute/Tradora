import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { runner, broker, validate, check } from "./engine.mjs";
import { pathToFileURL } from "node:url";
export function makeServer(factory = broker) {
  const token = randomUUID();
  let job,
    busy = false,
    timer;
  const server = createServer(async (req, res) => {
    const origin = "http://127.0.0.1:" + server.address().port;
    const headers = {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy":
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    };
    function json(code, o) {
      res.writeHead(code, { ...headers, "Content-Type": "application/json" });
      res.end(JSON.stringify(o));
    }
    if ("http://" + req.headers.host !== origin) return json(403, {});
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, {
        ...headers,
        "Content-Type": "text/html; charset=utf-8",
      });
      return res.end(
        readFileSync(
          new URL("./Tradora.html", import.meta.url),
          "utf8",
        ).replace("LOCAL_TOKEN", token),
      );
    }
    if (
      req.method !== "POST" ||
      req.headers.origin !== origin ||
      req.headers["x-lab"] !== token ||
      req.headers["content-type"] !== "application/json"
    )
      return json(403, {});
    if (req.url === "/status") return json(200, job?.view() ?? {});
    if (req.url === "/stop") {
      if (busy) return json(409, { error: "Startup underway. Retry stop." });
      job?.stop();
      await job?.tick();
      return json(200, job?.view() ?? {});
    }
    if (!["/start", "/check"].includes(req.url)) return json(404, {});
    if (busy || (job && !job.view().done))
      return json(409, {
        error: "A session is already running or needs review.",
      });
    busy = true;
    try {
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 8192) throw Error();
      }
      const { key, secret, settings, confirm } = JSON.parse(raw);
      if (
        ![key, secret].every(
          (v) => typeof v === "string" && /^[a-zA-Z0-9_-]{8,160}$/.test(v),
        )
      )
        return json(400, { error: "Enter both Alpaca paper credentials." });
      const cfg = validate(settings),
        api = factory(key, secret);
      await check(api, cfg);
      if (req.url === "/check") return json(200, { verified: true });
      if (confirm !== "PAPER") return json(403, {});
      clearInterval(timer);
      job = runner(api, cfg);
      timer = setInterval(async () => {
        await job.tick();
        if (job.view().done) clearInterval(timer);
      }, 5000);
      json(200, job.view());
    } catch (e) {
      json(400, {
        error:
          /^(Alpaca HTTP|Unavailable asset |Use a flat|Paper account|Choose available|Invalid timeframe|Check risk|Use one asset)/.test(
            e.message,
          )
            ? e.message
            : "Check paper credentials, settings and network.",
      });
    } finally {
      busy = false;
    }
  });
  server.on("close", () => clearInterval(timer));
  return server;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const app = makeServer();
  app.on("error", () => {
    console.error(
      "Port 8787 unavailable. Check for an existing Tradora process.",
    );
    process.exitCode = 1;
  });
  app.listen(8787, "127.0.0.1", () =>
    console.log(
      "Tradora Paper Lab   http://127.0.0.1:8787   Keep this process running until flat.",
    ),
  );
}
