import { eq, like } from "drizzle-orm";
import { db, stamps, type Db } from "../db/client.js";
import { categories as c, settings } from "../db/schema.js";

/** Every category of the family, by id. */
export async function categoriesById(familyId: string) {
  const rows = await db.select({ id: c.id, name: c.name, color: c.color, lucide_icon: c.lucide_icon, parent_id: c.parent_id }).from(c).where(eq(c.family_id, familyId));
  return new Map(rows.map((x) => [x.id, x]));
}

/** Categories left out of the budget have one row each in `settings`; the original schema has no column for it. */
const UNBUDGETED = "tally.unbudgeted.";

/** Ids of the categories that don't count toward the budget. They count everywhere else. */
export async function unbudgetedIds(): Promise<Set<string>> {
  const rows = await db.select({ var: settings.var }).from(settings).where(like(settings.var, `${UNBUDGETED}%`));
  return new Set(rows.map((r) => r.var.slice(UNBUDGETED.length)));
}

export async function setInBudget(tx: Db, categoryId: string, inBudget: boolean) {
  const key = UNBUDGETED + categoryId;
  if (inBudget) await tx.delete(settings).where(eq(settings.var, key));
  else await tx.insert(settings).values({ var: key, value: "true", ...stamps() }).onConflictDoNothing();
}
