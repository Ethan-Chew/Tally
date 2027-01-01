import { eq } from "drizzle-orm";
import { db, stamps, type Db } from "../db/client.js";
import { settings } from "../db/schema.js";

/** A JSON value Tally keeps in Maybe's own key/value table, or the fallback when it isn't there (or can't be read). */
export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.var, key));
  if (!row?.value) return fallback;
  try { return JSON.parse(row.value) as T; } catch { return fallback; }
}

export async function setSetting(tx: Db, key: string, value: unknown) {
  const json = JSON.stringify(value);
  const { created_at, updated_at } = stamps();
  // no upsert: the table's unique index is the original app's, so this doesn't lean on how it is declared
  const found = await tx.update(settings).set({ value: json, updated_at }).where(eq(settings.var, key)).returning({ id: settings.id });
  if (!found.length) await tx.insert(settings).values({ var: key, value: json, created_at, updated_at });
}
