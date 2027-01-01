import { and, desc, eq, isNull, lte, or } from "drizzle-orm";
import { db } from "../db/client.js";
import { account_entries as e, account_transactions as t, accounts as a, categories as c, merchants as m, transfers as tr } from "../db/schema.js";
import { fillBlanks, possibleDuplicates, ruleText } from "../lib/rules.js";
import { addDays, today } from "../lib/util.js";
import { loadRules } from "./rules.js";
import { getSetting } from "./settings.js";
import { learnCategories, suggestCategory } from "./suggest.js";

export const SETTLED = "tally.review.settled";
const DUPLICATE_DAYS = 180; // older look-alikes have been lived with
const SHOWN = 100;

/** Keys of the items that were answered with "leave it" or "keep both". */
export const settledKeys = async () => new Set(await getSetting<string[]>(SETTLED, []));

/** What is worth a look: transactions without a category and possible duplicates. Transfers and excluded entries are left out. */
export async function loadReview(familyId: string) {
  const now = today();
  const rows = await db
    .select({ id: e.id, account_id: e.account_id, date: e.date, name: e.name, amount: e.amount, currency: e.currency, account_name: a.name, category_id: t.category_id, category_name: c.name, merchant_name: m.name, notes: e.notes })
    .from(e).innerJoin(a, eq(a.id, e.account_id)).innerJoin(t, eq(t.id, e.entryable_id))
    .leftJoin(c, eq(c.id, t.category_id)).leftJoin(m, eq(m.id, t.merchant_id))
    .leftJoin(tr, or(eq(tr.inflow_transaction_id, t.id), eq(tr.outflow_transaction_id, t.id)))
    .where(and(eq(a.family_id, familyId), eq(e.entryable_type, "Account::Transaction"), eq(e.excluded, false), isNull(tr.id), lte(e.date, now)))
    .orderBy(desc(e.date), desc(e.created_at));
  const all = rows.map((r) => ({ ...r, date: r.date!, amount: r.amount ?? 0, currency: r.currency ?? "" }));
  const settled = await settledKeys();

  const duplicates = possibleDuplicates(all.filter((r) => r.date >= addDays(now, -DUPLICATE_DAYS)))
    .map(([earlier, later]) => ({ key: `duplicate:${earlier.id}:${later.id}`, type: "duplicate" as const, entry: later, other: earlier }))
    .filter((d) => !settled.has(d.key));

  const blank = all.filter((r) => !r.category_id && !settled.has(`category:${r.id}`));
  const rules = await loadRules(familyId);
  const learned = blank.length ? await learnCategories(familyId) : new Map<string, string>();
  const kind = new Map((await db.select({ id: c.id, classification: c.classification }).from(c).where(eq(c.family_id, familyId))).map((x) => [x.id, x.classification]));
  const uncategorized = blank.slice(0, SHOWN).map((entry) => {
    const byRule = fillBlanks(rules, entry.name, { category_id: null, merchant_id: null, tag_ids: [] }).category_id;
    const id = byRule ?? suggestCategory(learned, entry.merchant_name, entry.name);
    // a guess of the wrong kind (an expense category for money in) is worse than none; a rule is what was asked for
    const fits = id && (byRule || kind.get(id) === (entry.amount > 0 ? "expense" : "income"));
    return { key: `category:${entry.id}`, type: "category" as const, entry, suggested_id: fits ? id : null, by_rule: !!byRule, rule_text: ruleText(entry.name) };
  });
  return { uncategorized: blank.length, duplicates: duplicates.length, items: [...duplicates.slice(0, SHOWN), ...uncategorized] };
}
