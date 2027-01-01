import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/client.js";
import { parse, uuid } from "../lib/util.js";
import { FORECAST, forecastSettings, loadForecast } from "../services/forecast.js";
import { setSetting } from "../services/settings.js";

export async function forecastRoutes(app: FastifyInstance) {
  app.get("/api/forecast", async (req) => loadForecast(req.user.familyId, req.user.currency));

  app.put("/api/forecast/settings", async (req) => {
    const b = parse(z.object({ buffer: z.number().min(0).max(1e9).optional(), excluded_accounts: z.array(uuid).max(500).optional() }), req.body);
    await setSetting(db, FORECAST, { ...(await forecastSettings()), ...b });
    return loadForecast(req.user.familyId, req.user.currency);
  });
}
