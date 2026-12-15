import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import compress from "@fastify/compress";
import fastifyStatic from "@fastify/static";
import { ZodError } from "zod";
import { registerOwner } from "./owner.js";
import { HttpError } from "./lib/util.js";
import { accountRoutes } from "./routes/accounts.js";
import { entryRoutes } from "./routes/entries.js";
import { transferRoutes } from "./routes/transfers.js";
import { taxonomyRoutes } from "./routes/taxonomy.js";
import { budgetRoutes } from "./routes/budgets.js";
import { calendarRoutes } from "./routes/calendar.js";
import { dashboardRoutes } from "./routes/dashboard.js";
import { meRoutes } from "./routes/me.js";
import { importRoutes } from "./routes/import.js";
import { systemRoutes } from "./routes/system.js";
import { recurringRoutes } from "./routes/recurring.js";
import { cashflowRoutes } from "./routes/cashflow.js";
import { suggestRoutes } from "./routes/suggest.js";
import { reportRoutes } from "./routes/reports.js";

export interface AppOptions {
  /** Where Fastify logs. The MCP server talks over stdout, so it sends logs to stderr instead. */
  logStream?: NodeJS.WritableStream;
  /** Default: LOG_LEVEL, else "info". */
  logLevel?: string;
  /** Serve the built web app when there is one (default true). */
  serveWeb?: boolean;
}

/** The whole app (API, and the built web app when there is one), ready to listen or to answer `app.inject()`. */
export async function buildApp(opts: AppOptions = {}) {
  const app = Fastify({ logger: { level: opts.logLevel ?? process.env.LOG_LEVEL ?? "info", ...(opts.logStream ? { stream: opts.logStream } : {}) } });
  await app.register(compress, { threshold: 1024 });

  // Accept an empty body with a JSON content-type (e.g. DELETE / action POSTs) instead of rejecting it.
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    if (!body) return done(null, undefined);
    try {
      done(null, JSON.parse(body as string));
    } catch {
      done(Object.assign(new Error("Invalid JSON body"), { statusCode: 400 }), undefined);
    }
  });

  app.setErrorHandler((err: any, _req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message });
    if (err instanceof ZodError) return reply.status(400).send({ error: err.issues[0]?.message ?? "Invalid request" });
    const pgCode = err?.code ?? err?.cause?.code; // the ORM wraps the database's error
    if (pgCode === "23505") return reply.status(409).send({ error: "That already exists" });
    if (pgCode === "23503") return reply.status(409).send({ error: "That record is still in use" });
    if (err?.validation || (err?.statusCode && err.statusCode < 500)) return reply.status(err.statusCode ?? 400).send({ error: err.message });
    app.log.error(err);
    return reply.status(500).send({ error: "Something went wrong" });
  });

  registerOwner(app);
  app.get("/api/health", async () => ({ ok: true }));
  for (const r of [accountRoutes, entryRoutes, transferRoutes, taxonomyRoutes, budgetRoutes, dashboardRoutes, calendarRoutes, meRoutes, importRoutes, systemRoutes, recurringRoutes, cashflowRoutes, suggestRoutes, reportRoutes]) await app.register(r);

  // In production, serve the built SPA
  const webDist = resolve(dirname(fileURLToPath(import.meta.url)), "../../web/dist");
  if (opts.serveWeb !== false && existsSync(webDist)) {
    // Vite emits content-hashed filenames under /assets, so they can be cached forever; index.html must always be revalidated.
    await app.register(fastifyStatic, {
      root: webDist,
      cacheControl: false, // we set Cache-Control ourselves below
      setHeaders: (res, path) => {
        res.setHeader("Cache-Control", path.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
      },
    });
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith("/api/") ? reply.status(404).send({ error: "Not found" }) : reply.sendFile("index.html"),
    );
  }

  return app;
}
