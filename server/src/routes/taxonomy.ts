import { and, asc, count, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, stamps } from "../db/client.js";
import { account_transactions as t, budget_categories, categories as c, merchants as m, taggings, tags } from "../db/schema.js";
import { HttpError, parse, uuid } from "../lib/util.js";
import { setInBudget, unbudgetedIds } from "../services/categories.js";

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const label = (fallback: string) => z.object({ name: z.string().trim().min(1), color: color.default(fallback) });
const labelPatch = z.object({ name: z.string().trim().min(1).optional(), color: color.optional() });

/** How many rows point at each id, e.g. transactions per category. */
async function usage(column: typeof t.category_id | typeof t.merchant_id | typeof taggings.tag_id, table: typeof t | typeof taggings) {
  const rows = await db.select({ id: column, n: count() }).from(table).groupBy(column);
  return new Map(rows.map((r) => [r.id, r.n]));
}

/** Categories, merchants and tags: per-family labels that transactions point at. */
export async function taxonomyRoutes(app: FastifyInstance) {
  // ---- categories
  app.get("/api/categories", async (req) => {
    const used = await usage(t.category_id, t);
    const unbudgeted = await unbudgetedIds();
    const rows = await db
      .select({ id: c.id, name: c.name, color: c.color, classification: c.classification, lucide_icon: c.lucide_icon, parent_id: c.parent_id })
      .from(c).where(eq(c.family_id, req.user.familyId)).orderBy(desc(c.classification), asc(c.name));
    return rows.map((r) => ({ ...r, usage: used.get(r.id) ?? 0, in_budget: !unbudgeted.has(r.id) }));
  });

  const categoryBody = z.object({
    name: z.string().trim().min(1),
    color,
    classification: z.enum(["expense", "income"]),
    lucide_icon: z.string().min(1).default("shapes"),
    parent_id: uuid.nullish(),
    in_budget: z.boolean().optional(), // false = left out of the budget; on create, left out of the body means true
  });

  app.post("/api/categories", async (req) => {
    const b = parse(categoryBody, req.body);
    return db.transaction(async (tx) => {
      const [r] = await tx.insert(c).values({ family_id: req.user.familyId, name: b.name, color: b.color, classification: b.classification, lucide_icon: b.lucide_icon, parent_id: b.parent_id ?? null, ...stamps() }).returning({ id: c.id });
      if (b.in_budget === false) await setInBudget(tx, r!.id, false);
      return { id: r!.id };
    });
  });

  app.patch("/api/categories/:id", async (req) => {
    const { id } = req.params as { id: string };
    const b = parse(categoryBody.extend({ lucide_icon: z.string().min(1) }).partial(), req.body); // no default here: an edit without an icon keeps the one it has
    await db.transaction(async (tx) => {
      const [owned] = await tx.update(c).set({ name: b.name, color: b.color, classification: b.classification, lucide_icon: b.lucide_icon, updated_at: new Date() }).where(and(eq(c.id, id), eq(c.family_id, req.user.familyId))).returning({ id: c.id });
      if (owned && b.in_budget !== undefined) await setInBudget(tx, id, b.in_budget);
    });
    return { ok: true };
  });

  app.delete("/api/categories/:id", async (req) => {
    const { id } = req.params as { id: string };
    await db.transaction(async (tx) => {
      const [owned] = await tx.select({ id: c.id }).from(c).where(and(eq(c.id, id), eq(c.family_id, req.user.familyId)));
      if (!owned) return;
      // its budget lines go, its sub-categories become top-level, and its transactions become uncategorized
      await tx.delete(budget_categories).where(eq(budget_categories.category_id, id));
      await tx.update(c).set({ parent_id: null }).where(eq(c.parent_id, id));
      await tx.update(t).set({ category_id: null }).where(eq(t.category_id, id));
      await setInBudget(tx, id, true); // drops its setting, if any
      await tx.delete(c).where(eq(c.id, id));
    });
    return { ok: true };
  });

  // ---- merchants
  app.get("/api/merchants", async (req) => {
    const used = await usage(t.merchant_id, t);
    const rows = await db.select({ id: m.id, name: m.name, color: m.color }).from(m).where(eq(m.family_id, req.user.familyId)).orderBy(asc(m.name));
    return rows.map((r) => ({ ...r, usage: used.get(r.id) ?? 0 }));
  });
  app.post("/api/merchants", async (req) => {
    const b = parse(label("#e99537"), req.body);
    const [r] = await db.insert(m).values({ family_id: req.user.familyId, ...b, ...stamps() }).returning({ id: m.id });
    return { id: r!.id };
  });
  app.patch("/api/merchants/:id", async (req) => {
    const b = parse(labelPatch, req.body);
    await db.update(m).set({ ...b, updated_at: new Date() }).where(and(eq(m.id, (req.params as { id: string }).id), eq(m.family_id, req.user.familyId)));
    return { ok: true };
  });
  app.delete("/api/merchants/:id", async (req) => {
    const { id } = req.params as { id: string };
    await db.transaction(async (tx) => {
      const [owned] = await tx.select({ id: m.id }).from(m).where(and(eq(m.id, id), eq(m.family_id, req.user.familyId)));
      if (!owned) return;
      await tx.update(t).set({ merchant_id: null }).where(eq(t.merchant_id, id));
      await tx.delete(m).where(eq(m.id, id));
    });
    return { ok: true };
  });

  // ---- tags
  app.get("/api/tags", async (req) => {
    const used = await usage(taggings.tag_id, taggings);
    const rows = await db.select({ id: tags.id, name: tags.name, color: tags.color }).from(tags).where(eq(tags.family_id, req.user.familyId)).orderBy(asc(tags.name));
    return rows.map((r) => ({ ...r, usage: used.get(r.id) ?? 0 }));
  });
  app.post("/api/tags", async (req) => {
    const b = parse(label("#6471eb"), req.body);
    const [r] = await db.insert(tags).values({ family_id: req.user.familyId, ...b, ...stamps() }).returning({ id: tags.id });
    return { id: r!.id };
  });
  app.patch("/api/tags/:id", async (req) => {
    const b = parse(labelPatch, req.body);
    await db.update(tags).set({ ...b, updated_at: new Date() }).where(and(eq(tags.id, (req.params as { id: string }).id), eq(tags.family_id, req.user.familyId)));
    return { ok: true };
  });
  app.delete("/api/tags/:id", async (req) => {
    const { id } = req.params as { id: string };
    const [owned] = await db.select({ id: tags.id }).from(tags).where(and(eq(tags.id, id), eq(tags.family_id, req.user.familyId)));
    if (!owned) throw new HttpError(404, "Tag not found");
    await db.transaction(async (tx) => {
      await tx.delete(taggings).where(eq(taggings.tag_id, id));
      await tx.delete(tags).where(eq(tags.id, id));
    });
    return { ok: true };
  });
}
