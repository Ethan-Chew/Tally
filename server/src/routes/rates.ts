import type { FastifyInstance } from "fastify";
import { HttpError } from "../lib/util.js";
import { ratesEnabled, ratesStatus, syncRates } from "../services/rates.js";

export async function rateRoutes(app: FastifyInstance) {
  app.get("/api/rates", async (req) => ratesStatus(req.user.familyId, req.user.currency));

  app.post("/api/rates/sync", async (req) => {
    if (!ratesEnabled()) throw new HttpError(400, "Exchange rate updates are turned off (FX_SYNC=off)");
    const added = await syncRates(req.user.familyId, req.user.currency);
    return { added, ...(await ratesStatus(req.user.familyId, req.user.currency)) };
  });
}
