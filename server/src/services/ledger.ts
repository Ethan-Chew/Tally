import { and, eq, gte, lte } from "drizzle-orm";
import { db } from "../db/client.js";
import { account_entries as e, account_transactions as t, accounts as a, merchants as m, transfers } from "../db/schema.js";
import { loadFx } from "./fx.js";

/** One transaction as budgets and reports see it: amount in the home currency, positive = money out. */
export interface LedgerRow {
  transaction_id: string;
  account_id: string;
  date: string;
  name: string;
  amount: number;
  category_id: string | null;
  merchant_id: string | null;
  merchant: string | null;
}

/**
 * The transactions that count as spending or income: no transfers, no excluded entries.
 * Everything that reports on money (budgets, calendar, cash flow, reports, recurring) starts from this list.
 */
export async function loadLedger(familyId: string, currency: string, range: { from?: string; to?: string; activeAccountsOnly?: boolean }): Promise<LedgerRow[]> {
  const rows = await db
    .select({ transaction_id: t.id, account_id: e.account_id, date: e.date, name: e.name, amount: e.amount, currency: e.currency, category_id: t.category_id, merchant_id: t.merchant_id, merchant: m.name })
    .from(e)
    .innerJoin(a, eq(a.id, e.account_id))
    .innerJoin(t, eq(t.id, e.entryable_id))
    .leftJoin(m, eq(m.id, t.merchant_id))
    .where(and(
      eq(a.family_id, familyId),
      eq(e.entryable_type, "Account::Transaction"),
      eq(e.excluded, false),
      range.activeAccountsOnly ? eq(a.is_active, true) : undefined,
      range.from ? gte(e.date, range.from) : undefined,
      range.to ? lte(e.date, range.to) : undefined,
    ));
  if (!rows.length) return [];
  const moved = await transferTransactionIds();
  const fx = await loadFx(currency);
  return rows
    .filter((r) => !moved.has(r.transaction_id))
    .map(({ currency: cur, ...r }) => ({ ...r, date: r.date!, amount: fx.convert(r.amount ?? 0, cur, r.date!) }));
}

/** Ids of every transaction that is one half of a transfer. */
async function transferTransactionIds(): Promise<Set<string>> {
  const rows = await db.select({ inflow: transfers.inflow_transaction_id, outflow: transfers.outflow_transaction_id }).from(transfers);
  return new Set(rows.flatMap((r) => [r.inflow, r.outflow]));
}

/** Spending and income per category. */
export function totalsByCategory(rows: LedgerRow[]) {
  const by = new Map<string | null, { category_id: string | null; spent: number; income: number }>();
  for (const r of rows) {
    const x = by.get(r.category_id) ?? { category_id: r.category_id, spent: 0, income: 0 };
    if (r.amount > 0) x.spent += r.amount; else x.income -= r.amount;
    by.set(r.category_id, x);
  }
  return [...by.values()];
}

export const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
