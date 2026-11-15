import type { FastifyInstance } from "fastify";
import { isMonth, monthBounds } from "../lib/months.js";
import { dueDates } from "../lib/recurring.js";
import { HttpError } from "../lib/util.js";
import { categoriesById } from "../services/categories.js";
import { loadLedger, sum } from "../services/ledger.js";
import { loadRecurring } from "../services/recurring.js";

type Day = { date: string; spent: number; income: number; count: number; categories: { name: string; color: string; icon: string | null; amount: number }[] };

/** Day-by-day spending for one month, in the home currency. Transfers and excluded entries are left out, as in budgets. */
export async function calendarRoutes(app: FastifyInstance) {
  app.get("/api/calendar/:month", async (req) => {
    const { month } = req.params as { month: string };
    if (!isMonth(month)) throw new HttpError(400, "Month must be YYYY-MM");
    const { start, end, prev, next } = monthBounds(month);
    const known = await categoriesById(req.user.familyId);

    const byDay = new Map<string, Day & { spentBy: Map<string | null, number> }>();
    for (const r of await loadLedger(req.user.familyId, req.user.currency, { from: start, to: end })) {
      const d = byDay.get(r.date) ?? { date: r.date, spent: 0, income: 0, count: 0, categories: [], spentBy: new Map() };
      d.count++;
      if (r.amount > 0) { d.spent += r.amount; d.spentBy.set(r.category_id, (d.spentBy.get(r.category_id) ?? 0) + r.amount); }
      else d.income -= r.amount;
      byDay.set(r.date, d);
    }
    const days: Day[] = [...byDay.values()]
      .sort((x, y) => x.date.localeCompare(y.date))
      .map(({ spentBy, ...d }) => ({
        ...d,
        categories: [...spentBy]
          .map(([id, amount]) => { const cat = id ? known.get(id) : undefined; return { name: cat?.name ?? "Uncategorized", color: cat?.color ?? "#9ca3af", icon: cat?.lucide_icon ?? null, amount }; })
          .sort((x, y) => y.amount - x.amount),
      }));

    // bills still to come: expected dates of active recurring items that fall in this month and have no entry yet
    const upcoming = (await loadRecurring(req.user.familyId, req.user.currency))
      .filter((r) => r.active)
      .flatMap((r) => dueDates(r, start, end).filter((d) => d > r.last_date).map((date) => ({ date, name: r.name, amount: r.amount, direction: r.direction })))
      .sort((x, y) => x.date.localeCompare(y.date));

    const spendDays = days.filter((d) => d.spent > 0);
    const biggest = spendDays.reduce<Day | null>((b, d) => (!b || d.spent > b.spent ? d : b), null);
    return {
      month, prev_month: prev, next_month: next, currency: req.user.currency,
      days,
      upcoming,
      total_spent: sum(days, (d) => d.spent),
      total_income: sum(days, (d) => d.income),
      spend_days: spendDays.length,
      biggest_day: biggest ? { date: biggest.date, spent: biggest.spent } : null,
    };
  });
}
