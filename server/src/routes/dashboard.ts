import { and, asc, desc, eq, gte, inArray, lt, lte, or } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { db } from "../db/client.js";
import * as s from "../db/schema.js";
import { addDays, today } from "../lib/util.js";
import { classify } from "../services/accounts.js";
import { loadFx, type Fx } from "../services/fx.js";
import { categoriesById } from "../services/categories.js";
import { loadLedger, sum, totalsByCategory } from "../services/ledger.js";

const PERIOD_DAYS: Record<string, number | null> = {
  "7d": 7, "30d": 30, "90d": 90, "365d": 365, all: null,
  // values stored in users.default_period by the original app
  last_7_days: 7, last_30_days: 30, last_365_days: 365, last_day: 1,
};

type Active = { id: string; type: string | null; balance: number | null; currency: string | null };

/**
 * Assets and liabilities per day, adding up EVERY account. Balance rows are only written up to the day an account was last
 * recalculated, so an account with no row on a day still holds its latest earlier balance (otherwise it drops out of that day's total).
 * `from` null means from the first balance on record.
 */
async function netWorthSeries(accounts: Active[], fx: Fx, from: string | null, end: string) {
  const b = s.account_balances;
  if (!accounts.length) return [];
  const ids = accounts.map((x) => x.id);
  const rows = await db
    .select({ account_id: b.account_id, date: b.date, balance: b.balance, currency: b.currency })
    .from(b)
    .where(and(inArray(b.account_id, ids), lte(b.date, end), from ? gte(b.date, from) : undefined))
    .orderBy(asc(b.date));
  // what each account held going into the period
  const opening = from
    ? await Promise.all(ids.map((id) => db.select({ account_id: b.account_id, date: b.date, balance: b.balance, currency: b.currency }).from(b).where(and(eq(b.account_id, id), lt(b.date, from))).orderBy(desc(b.date)).limit(1)))
    : [];
  const held = new Map(opening.flat().map((r) => [r.account_id, r]));
  const first = held.size ? from! : rows[0]?.date;
  if (!first) return [];

  const kind = new Map(accounts.map((x) => [x.id, classify(x.type)]));
  const out: { date: string; assets: number; liabilities: number; net_worth: number }[] = [];
  let next = 0;
  for (let day = first; day <= end; day = addDays(day, 1)) {
    while (next < rows.length && rows[next]!.date <= day) held.set(rows[next]!.account_id, rows[next++]!);
    let assets = 0, liabilities = 0;
    for (const r of held.values()) {
      const value = fx.convert(r.balance, r.currency, day);
      if (kind.get(r.account_id) === "asset") assets += value; else liabilities += value;
    }
    out.push({ date: day, assets, liabilities, net_worth: assets - liabilities });
  }
  return out;
}

export async function dashboardRoutes(app: FastifyInstance) {
  app.get("/api/dashboard", async (req) => {
    const fam = req.user.familyId;
    const cur = req.user.currency;
    const key = String((req.query as { period?: string }).period ?? "30d");
    const days = PERIOD_DAYS[key] === undefined ? 30 : PERIOD_DAYS[key];
    const end = today();
    const from = days === null ? null : addDays(end, -days);
    const fx = await loadFx(cur);

    const a = s.accounts;
    const active: Active[] = await db.select({ id: a.id, type: a.accountable_type, balance: a.balance, currency: a.currency }).from(a).where(and(eq(a.family_id, fam), eq(a.is_active, true)));
    const all = await netWorthSeries(active, fx, from, end);
    const first = all[0];
    const last = all[all.length - 1];
    // a chart can't show more than a couple of hundred points: thin long ranges (keeps the last point exact)
    const step = Math.ceil(all.length / 150);
    const points = step > 1 ? all.filter((_, i) => i % step === 0 || i === all.length - 1) : all;

    const types = new Map<string, { type: string | null; classification: string; total: number }>();
    for (const x of active) {
      const row = types.get(x.type ?? "") ?? { type: x.type, classification: classify(x.type), total: 0 };
      row.total += fx.convert(x.balance ?? 0, x.currency, end);
      types.set(x.type ?? "", row);
    }

    const totals = totalsByCategory(await loadLedger(fam, cur, { from: from ?? first?.date ?? end, to: end }));
    const c = s.categories;
    const known = await categoriesById(fam);
    const spendingByCategory = totals
      .filter((t) => t.spent > 0)
      .map((t) => {
        const cat = t.category_id ? known.get(t.category_id) : undefined;
        return { category_id: t.category_id, name: t.category_id ? (cat?.name ?? "Unknown") : "Uncategorized", color: cat?.color ?? "#9ca3af", icon: cat?.lucide_icon ?? null, amount: t.spent };
      })
      .sort((x, y) => y.amount - x.amount);

    const e = s.account_entries, t = s.account_transactions, tr = s.transfers;
    const recent = (
      await db
        .select({ id: e.id, date: e.date, name: e.name, amount: e.amount, currency: e.currency, account_name: a.name, category_name: c.name, category_color: c.color, category_icon: c.lucide_icon, transfer_id: tr.id })
        .from(e)
        .innerJoin(a, and(eq(a.id, e.account_id), eq(a.family_id, fam)))
        .innerJoin(t, and(eq(t.id, e.entryable_id), eq(e.entryable_type, "Account::Transaction")))
        .leftJoin(c, eq(c.id, t.category_id))
        .leftJoin(tr, or(eq(tr.inflow_transaction_id, t.id), eq(tr.outflow_transaction_id, t.id)))
        .orderBy(desc(e.date), desc(e.created_at))
        .limit(8)
    ).map(({ transfer_id, ...r }) => ({ ...r, is_transfer: transfer_id !== null }));

    return {
      currency: cur,
      period: key,
      net_worth: {
        current: last?.net_worth ?? 0,
        change: last && first ? last.net_worth - first.net_worth : 0,
        assets: last?.assets ?? 0,
        liabilities: last?.liabilities ?? 0,
      },
      series: points,
      by_type: [...types.values()].sort((x, y) => y.total - x.total),
      cashflow: { income: sum(totals, (t) => t.income), expenses: sum(totals, (t) => t.spent) },
      spending_by_category: spendingByCategory,
      recent,
    };
  });
}
