import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "../db/client.js";
import { account_entries as e, account_transactions as t, accounts as a, merchants as m } from "../db/schema.js";
import { normaliseName } from "../lib/recurring.js";

/** What past transactions say a description should be filed under: normalised name -> category id. Nothing is stored. */
export type Learned = Map<string, string>;

const MIN_USES = 2; // seen at least this often...
const MIN_SHARE = 0.6; // ...and at least this share of those were put in the same category

export async function learnCategories(familyId: string): Promise<Learned> {
  const rows = await db
    .select({ name: e.name, merchant: m.name, category_id: t.category_id })
    .from(e)
    .innerJoin(a, eq(a.id, e.account_id))
    .innerJoin(t, eq(t.id, e.entryable_id))
    .leftJoin(m, eq(m.id, t.merchant_id))
    .where(and(eq(a.family_id, familyId), eq(e.entryable_type, "Account::Transaction"), isNotNull(t.category_id)));
  // a transaction teaches both its own description and its merchant's name
  const votes = new Map<string, Map<string, number>>();
  for (const r of rows) {
    for (const label of new Set([r.name, r.merchant ?? ""])) {
      const k = normaliseName(label);
      if (!k) continue;
      const v = votes.get(k) ?? new Map<string, number>();
      v.set(r.category_id!, (v.get(r.category_id!) ?? 0) + 1);
      votes.set(k, v);
    }
  }
  const learned: Learned = new Map();
  for (const [k, v] of votes) {
    const total = [...v.values()].reduce((s, n) => s + n, 0);
    const [cat, n] = [...v].sort((x, y) => y[1] - x[1])[0]!;
    if (total >= MIN_USES && n / total >= MIN_SHARE) learned.set(k, cat);
  }
  return learned;
}

export const suggestCategory = (learned: Learned, ...labels: (string | null | undefined)[]): string | null => {
  for (const l of labels) {
    const id = l ? learned.get(normaliseName(l)) : undefined;
    if (id) return id;
  }
  return null;
};
