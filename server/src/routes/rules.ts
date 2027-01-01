import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/client.js";
import type { Rule } from "../lib/rules.js";
import { HttpError, parse, uuid } from "../lib/util.js";
import { resolveMerchant } from "../services/entries.js";
import { applyRule, loadRules, rulePreview, saveRules } from "../services/rules.js";

const body = z.object({
  text: z.string().trim().min(2, "Use at least 2 characters").max(120),
  category_id: uuid.nullish(),
  merchant_name: z.string().trim().min(1).max(80).nullish(), // created if it doesn't exist
  tag_ids: z.array(uuid).max(50).default([]),
}).refine((b) => b.category_id || b.merchant_name || b.tag_ids.length, "Choose a category, merchant or tag to fill in");

export async function ruleRoutes(app: FastifyInstance) {
  const find = (rules: Rule[], id: string) => {
    const rule = rules.find((r) => r.id === id);
    if (!rule) throw new HttpError(404, "Rule not found");
    return rule;
  };
  const read = async (familyId: string, id: string, b: z.infer<typeof body>): Promise<Rule> =>
    ({ id, text: b.text, category_id: b.category_id ?? null, merchant_id: await resolveMerchant(db, familyId, null, b.merchant_name), tag_ids: b.tag_ids });

  app.get("/api/rules", async (req) => loadRules(req.user.familyId));

  app.post("/api/rules", async (req) => {
    const rule = await read(req.user.familyId, randomUUID(), parse(body, req.body));
    await saveRules(db, [...(await loadRules(req.user.familyId)), rule]);
    return { id: rule.id, matches: (await rulePreview(req.user.familyId, rule)).length };
  });

  app.put("/api/rules/:id", async (req) => {
    const { id } = req.params as { id: string };
    const rules = await loadRules(req.user.familyId);
    find(rules, id);
    const rule = await read(req.user.familyId, id, parse(body, req.body));
    await saveRules(db, rules.map((r) => (r.id === id ? rule : r)));
    return { id, matches: (await rulePreview(req.user.familyId, rule)).length };
  });

  app.delete("/api/rules/:id", async (req) => {
    const { id } = req.params as { id: string };
    const rules = await loadRules(req.user.familyId);
    find(rules, id);
    await saveRules(db, rules.filter((r) => r.id !== id));
    return { ok: true };
  });

  /** The first matching rule wins, so the order matters. */
  app.post("/api/rules/order", async (req) => {
    const b = parse(z.object({ ids: z.array(uuid) }), req.body);
    const rules = await loadRules(req.user.familyId);
    if (b.ids.length !== rules.length || new Set(b.ids).size !== rules.length) throw new HttpError(409, "The rules have changed; reload and try again");
    await saveRules(db, b.ids.map((id) => find(rules, id)));
    return { ok: true };
  });

  /** What applying the rule to past transactions would change. */
  app.get("/api/rules/:id/matches", async (req) => {
    const matches = await rulePreview(req.user.familyId, find(await loadRules(req.user.familyId), (req.params as { id: string }).id));
    return { total: matches.length, rows: matches.slice(0, 50) };
  });

  app.post("/api/rules/:id/apply", async (req) => ({ updated: await applyRule(req.user.familyId, find(await loadRules(req.user.familyId), (req.params as { id: string }).id)) }));
}
