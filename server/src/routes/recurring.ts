import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/client.js";
import type { Recurring } from "../lib/recurring.js";
import { parse } from "../lib/util.js";
import { sum } from "../services/ledger.js";
import { HIDDEN, hiddenKeys, loadAllRecurring } from "../services/recurring.js";
import { setSetting } from "../services/settings.js";

export async function recurringRoutes(app: FastifyInstance) {
  app.get("/api/recurring", async (req) => {
    const items = await loadAllRecurring(req.user.familyId, req.user.currency);
    const monthly = (direction: Recurring["direction"]) => sum(items.filter((i) => i.active && !i.hidden && i.direction === direction), (i) => i.monthly);
    return { currency: req.user.currency, monthly_expenses: monthly("expense"), monthly_income: monthly("income"), items };
  });

  /** Mark items "not recurring", or take that back. */
  app.put("/api/recurring/hidden", async (req) => {
    const b = parse(z.object({ keys: z.array(z.string().min(1).max(300)).min(1).max(500), hidden: z.boolean() }), req.body);
    const keys = await hiddenKeys();
    for (const k of b.keys) if (b.hidden) keys.add(k); else keys.delete(k);
    await setSetting(db, HIDDEN, [...keys]);
    return { ok: true };
  });
}
