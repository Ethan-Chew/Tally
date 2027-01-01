import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { fillBlanks } from "../lib/rules.js";
import { parse } from "../lib/util.js";
import { loadRules } from "../services/rules.js";
import { learnCategories, suggestCategory } from "../services/suggest.js";

export async function suggestRoutes(app: FastifyInstance) {
  /** The category a rule sets, else the one past transactions with the same description or merchant were filed under, if there is a clear answer. */
  app.get("/api/suggest-category", async (req) => {
    const q = parse(z.object({ name: z.string().default(""), merchant: z.string().optional() }), req.query);
    const byRule = fillBlanks(await loadRules(req.user.familyId), q.name, { category_id: null, merchant_id: null, tag_ids: [] }).category_id;
    if (byRule) return { category_id: byRule };
    const learned = await learnCategories(req.user.familyId);
    return { category_id: suggestCategory(learned, q.merchant, q.name) };
  });
}
