import { and, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { db, type Db } from "../db/client.js";
import * as s from "../db/schema.js";
import { fillBlanks, type Fields, type Rule } from "../lib/rules.js";
import { setTags } from "./entries.js";
import { getSetting, setSetting } from "./settings.js";

const RULES = "tally.rules";
const { account_entries: e, account_transactions: t, accounts: a, categories: c, merchants: m, tags: g, taggings, transfers: tr } = s;

/** The rules in order, without anything that has been deleted since (a category, a merchant, a tag). */
export async function loadRules(familyId: string): Promise<Rule[]> {
  const rules = await getSetting<Rule[]>(RULES, []);
  if (!rules.length) return [];
  const ids = async (table: typeof c | typeof m | typeof g) => new Set((await db.select({ id: table.id }).from(table).where(eq(table.family_id, familyId))).map((r) => r.id));
  const [cats, merchants, tags] = [await ids(c), await ids(m), await ids(g)];
  const keep = (known: Set<string>, id: string | null) => (id && known.has(id) ? id : null);
  return rules.map((r) => ({ ...r, category_id: keep(cats, r.category_id), merchant_id: keep(merchants, r.merchant_id), tag_ids: r.tag_ids.filter((x) => tags.has(x)) }));
}

export const saveRules = (tx: Db, rules: Rule[]) => setSetting(tx, RULES, rules);

export interface Match { id: string; transaction_id: string; date: string; name: string; amount: number; currency: string; account_name: string | null; fill: Partial<Fields> }

/** Past transactions a rule would add something to, newest first. Transfers are left alone. */
export async function rulePreview(familyId: string, rule: Rule): Promise<Match[]> {
  const rows = await db
    .select({ id: e.id, transaction_id: t.id, date: e.date, name: e.name, amount: e.amount, currency: e.currency, account_name: a.name, category_id: t.category_id, merchant_id: t.merchant_id })
    .from(e).innerJoin(a, eq(a.id, e.account_id)).innerJoin(t, eq(t.id, e.entryable_id))
    .leftJoin(tr, or(eq(tr.inflow_transaction_id, t.id), eq(tr.outflow_transaction_id, t.id)))
    .where(and(eq(a.family_id, familyId), eq(e.entryable_type, "Account::Transaction"), isNull(tr.id)));
  const tagged = new Set((await db.selectDistinct({ id: taggings.taggable_id }).from(taggings).where(and(eq(taggings.taggable_type, "Account::Transaction"), isNotNull(taggings.taggable_id)))).map((r) => r.id));
  return rows.flatMap(({ category_id, merchant_id, ...r }) => {
    const fill = fillBlanks([rule], r.name, { category_id, merchant_id, tag_ids: tagged.has(r.transaction_id) ? ["some"] : [] });
    return Object.keys(fill).length ? [{ ...r, date: r.date!, amount: r.amount ?? 0, currency: r.currency ?? "", fill }] : [];
  }).sort((x, y) => y.date.localeCompare(x.date));
}

/** Fills those blanks in. Amounts and dates don't change, so balances don't either. */
export async function applyRule(familyId: string, rule: Rule): Promise<number> {
  const matches = await rulePreview(familyId, rule);
  const having = (k: keyof Fields) => matches.filter((x) => x.fill[k]).map((x) => x.transaction_id);
  await db.transaction(async (tx) => {
    for (let i = 0; i < matches.length; i += 500) {
      const category = having("category_id").slice(i, i + 500), merchant = having("merchant_id").slice(i, i + 500);
      if (category.length) await tx.update(t).set({ category_id: rule.category_id, updated_at: new Date() }).where(and(inArray(t.id, category), isNull(t.category_id)));
      if (merchant.length) await tx.update(t).set({ merchant_id: rule.merchant_id, updated_at: new Date() }).where(and(inArray(t.id, merchant), isNull(t.merchant_id)));
    }
    for (const id of having("tag_ids")) await setTags(tx, id, rule.tag_ids);
  });
  return matches.length;
}
