import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { categories as c } from "../db/schema.js";

/** Every category of the family, by id. */
export async function categoriesById(familyId: string) {
  const rows = await db.select({ id: c.id, name: c.name, color: c.color, lucide_icon: c.lucide_icon, parent_id: c.parent_id }).from(c).where(eq(c.family_id, familyId));
  return new Map(rows.map((x) => [x.id, x]));
}
