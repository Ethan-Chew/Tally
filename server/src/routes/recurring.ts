import type { FastifyInstance } from "fastify";
import type { Recurring } from "../lib/recurring.js";
import { sum } from "../services/ledger.js";
import { loadRecurring } from "../services/recurring.js";

export async function recurringRoutes(app: FastifyInstance) {
  app.get("/api/recurring", async (req) => {
    const items = await loadRecurring(req.user.familyId, req.user.currency);
    const monthly = (direction: Recurring["direction"]) => sum(items.filter((i) => i.active && i.direction === direction), (i) => i.monthly);
    return { currency: req.user.currency, monthly_expenses: monthly("expense"), monthly_income: monthly("income"), items };
  });
}
