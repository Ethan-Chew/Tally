import { and, asc, desc, eq, inArray, lt } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, stamps } from "../db/client.js";
import { budget_categories as bc, budgets, categories as c } from "../db/schema.js";
import { isMonth, monthBounds } from "../lib/months.js";
import { HttpError, parse, today, uuid } from "../lib/util.js";
import { categoriesById, unbudgetedIds } from "../services/categories.js";
import { loadLedger, sum, totalsByCategory, type LedgerRow } from "../services/ledger.js";
import { loadRecurring } from "../services/recurring.js";

/** The month's budget row, created on first view as a copy of the most recent earlier budget, with a line for every expense category. */
async function ensureBudget(familyId: string, currency: string, start: string, end: string) {
  let [budget] = await db.select().from(budgets).where(and(eq(budgets.family_id, familyId), eq(budgets.start_date, start)));
  if (!budget) {
    const [previous] = await db.select().from(budgets).where(and(eq(budgets.family_id, familyId), lt(budgets.start_date, start))).orderBy(desc(budgets.start_date)).limit(1);
    [budget] = await db
      .insert(budgets)
      .values({ family_id: familyId, start_date: start, end_date: end, budgeted_spending: previous?.budgeted_spending ?? null, expected_income: previous?.expected_income ?? null, currency, ...stamps() })
      .returning();
    const lines = previous ? await db.select({ category_id: bc.category_id, budgeted_spending: bc.budgeted_spending, currency: bc.currency }).from(bc).where(eq(bc.budget_id, previous.id)) : [];
    if (lines.length) await db.insert(bc).values(lines.map((l) => ({ ...l, budget_id: budget!.id, ...stamps() })));
  }
  // categories may have been added since
  const expense = await db.select({ id: c.id }).from(c).where(and(eq(c.family_id, familyId), eq(c.classification, "expense")));
  const have = new Set((await db.select({ id: bc.category_id }).from(bc).where(eq(bc.budget_id, budget!.id))).map((r) => r.id));
  const missing = expense.filter((x) => !have.has(x.id));
  if (missing.length) {
    await db.insert(bc).values(missing.map((x) => ({ budget_id: budget!.id, category_id: x.id, budgeted_spending: 0, currency: budget!.currency, ...stamps() }))).onConflictDoNothing();
  }
  return budget!;
}

/** The part of the ledger that counts toward the budget: everything but the categories set to stay out of it. */
const budgeted = (ledger: LedgerRow[], unbudgeted: Set<string>) => ledger.filter((r) => !r.category_id || !unbudgeted.has(r.category_id));

async function loadBudget(familyId: string, currency: string, month: string) {
  const { start, end, prev, next } = monthBounds(month);
  const budget = await ensureBudget(familyId, currency, start, end);

  const unbudgeted = await unbudgetedIds();
  const lines = (await db
    .select({ category_id: c.id, name: c.name, color: c.color, lucide_icon: c.lucide_icon, parent_id: c.parent_id, budgeted_spending: bc.budgeted_spending })
    .from(bc).innerJoin(c, eq(c.id, bc.category_id))
    .where(and(eq(bc.budget_id, budget.id), eq(c.classification, "expense")))
    .orderBy(asc(c.name))).filter((l) => !unbudgeted.has(l.category_id));
  const ledger = budgeted(await loadLedger(familyId, budget.currency, { from: start, to: end }), unbudgeted);
  const totals = totalsByCategory(ledger);
  const spentBy = new Map(totals.map((t) => [t.category_id, t.spent]));

  // spending per day, for the pace chart
  const perDay = new Map<string, number>();
  for (const r of ledger) if (r.amount > 0) perDay.set(r.date, (perDay.get(r.date) ?? 0) + r.amount);
  const daily = [...perDay].map(([date, spent]) => ({ date, spent })).sort((x, y) => x.date.localeCompare(y.date));

  // Fixed / Flexible / Non-monthly are worked out, not stored: a category is "fixed" when recurring monthly bills make up most of
  // what it holds, "non-monthly" when that is mostly quarterly or yearly bills, and "flexible" otherwise.
  // Slow bills are compared by the size of one charge: a 210 quarterly premium is 70 a month, but in its own month it is the whole category.
  const billed = new Map<string, { fixed: number; non_monthly: number }>();
  for (const r of await loadRecurring(familyId, budget.currency)) {
    if (!r.active || r.direction !== "expense" || !r.category_id) continue;
    const b = billed.get(r.category_id) ?? { fixed: 0, non_monthly: 0 };
    if (r.cadence === "quarterly" || r.cadence === "yearly") b.non_monthly += r.amount; else b.fixed += r.monthly;
    billed.set(r.category_id, b);
  }
  const bucketOf = (id: string, budgeted: number, actual: number): "fixed" | "flexible" | "non_monthly" => {
    const b = billed.get(id);
    const size = Math.max(budgeted, actual);
    if (!b || size <= 0) return "flexible";
    if (b.fixed >= size * 0.6) return "fixed";
    if (b.non_monthly >= size * 0.6) return "non_monthly";
    return "flexible";
  };
  const categories = lines.map((l) => {
    const actual = spentBy.get(l.category_id) ?? 0;
    return { ...l, actual_spending: actual, bucket: bucketOf(l.category_id, l.budgeted_spending, actual) };
  });

  const known = await categoriesById(familyId);
  const income_categories = totals
    .filter((t) => t.income > 0.005)
    .map((t) => {
      const cat = t.category_id ? known.get(t.category_id) : undefined;
      return { category_id: t.category_id, name: t.category_id ? (cat?.name ?? "Unknown") : "Uncategorized", color: cat?.color ?? "#9ca3af", lucide_icon: cat?.lucide_icon ?? null, actual: t.income };
    })
    .sort((x, y) => y.actual - x.actual);

  const allocated = sum(categories, (x) => x.budgeted_spending);
  const actualSpending = sum(totals, (t) => t.spent);
  const total = budget.budgeted_spending ?? allocated;

  return {
    id: budget.id,
    month,
    start_date: start,
    end_date: end,
    prev_month: prev,
    next_month: next,
    currency: budget.currency,
    budgeted_spending: total,
    budgeted_spending_set: budget.budgeted_spending !== null,
    expected_income: budget.expected_income ?? 0,
    allocated_spending: allocated,
    unallocated_spending: total - allocated,
    actual_spending: actualSpending,
    uncategorized_spending: actualSpending - sum(categories, (x) => x.actual_spending),
    actual_income: sum(totals, (t) => t.income),
    daily,
    categories,
    income_categories,
  };
}

export async function budgetRoutes(app: FastifyInstance) {
  app.get("/api/budgets/:month", async (req) => {
    const { month } = req.params as { month: string };
    if (!isMonth(month)) throw new HttpError(400, "Month must be YYYY-MM");
    return loadBudget(req.user.familyId, req.user.currency, month);
  });

  app.put("/api/budgets/:month", async (req) => {
    const { month } = req.params as { month: string };
    if (!isMonth(month)) throw new HttpError(400, "Month must be YYYY-MM");
    const b = parse(
      z.object({
        budgeted_spending: z.number().min(0).nullish(),
        expected_income: z.number().min(0).nullish(),
        categories: z.array(z.object({ category_id: uuid, budgeted_spending: z.number().min(0) })).optional(),
      }),
      req.body,
    );
    const { start, end } = monthBounds(month);
    const budget = await ensureBudget(req.user.familyId, req.user.currency, start, end);
    await db.transaction(async (tx) => {
      await tx
        .update(budgets)
        .set({ ...("budgeted_spending" in b ? { budgeted_spending: b.budgeted_spending ?? null } : {}), ...("expected_income" in b ? { expected_income: b.expected_income ?? null } : {}), updated_at: new Date() })
        .where(eq(budgets.id, budget.id));
      for (const line of b.categories ?? []) {
        await tx.update(bc).set({ budgeted_spending: line.budgeted_spending, updated_at: new Date() }).where(and(eq(bc.budget_id, budget.id), eq(bc.category_id, line.category_id)));
      }
    });
    return loadBudget(req.user.familyId, req.user.currency, month);
  });

  /** Last N months: budgeted vs. actual, for the history chart. Does not create budget rows. */
  app.get("/api/budgets", async (req) => {
    const n = Math.min(Number((req.query as { months?: string }).months ?? 12) || 12, 36);
    const now = today();
    const months = Array.from({ length: n }, (_, i) => new Date(Date.UTC(+now.slice(0, 4), +now.slice(5, 7) - n + i, 1)).toISOString().slice(0, 7));
    const from = monthBounds(months[0]!).start;
    const to = monthBounds(months[n - 1]!).end;

    // one pass over the whole span instead of a query per month
    const unbudgeted = await unbudgetedIds();
    const ledger = budgeted(await loadLedger(req.user.familyId, req.user.currency, { from, to }), unbudgeted);
    const set = await db.select().from(budgets).where(and(eq(budgets.family_id, req.user.familyId), inArray(budgets.start_date, months.map((m) => `${m}-01`))));
    const lines = (set.length ? await db.select({ budget_id: bc.budget_id, category_id: bc.category_id, budgeted_spending: bc.budgeted_spending }).from(bc).where(inArray(bc.budget_id, set.map((x) => x.id))) : []).filter((l) => !unbudgeted.has(l.category_id));
    return months.map((month) => {
      const rows = ledger.filter((r) => r.date.startsWith(month));
      const budget = set.find((x) => x.start_date === `${month}-01`);
      return {
        month,
        budgeted: budget ? (budget.budgeted_spending ?? sum(lines.filter((l) => l.budget_id === budget.id), (l) => l.budgeted_spending)) : null,
        expected_income: budget?.expected_income ?? null,
        spent: sum(rows.filter((r) => r.amount > 0), (r) => r.amount),
        income: sum(rows.filter((r) => r.amount < 0), (r) => -r.amount),
      };
    });
  });
}
