import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { addDays, isoDate, parse, round2 } from "../lib/util.js";
import { categoriesById } from "../services/categories.js";
import { loadLedger, sum } from "../services/ledger.js";

type Node = { id: string; name: string; color: string; icon: string | null; amount: number };

const UNCAT = { id: "uncategorized", name: "Uncategorized", color: "#9ca3af", icon: null };

/** Net amount per category for a date range, home currency. Transfers and excluded entries are left out. Positive = money out. */
async function netByCategory(familyId: string, currency: string, from: string, to: string, group: "category" | "parent") {
  const known = await categoriesById(familyId);
  const net = new Map<string | null, number>();
  for (const r of await loadLedger(familyId, currency, { from, to })) {
    const cat = r.category_id ? known.get(r.category_id) : undefined;
    const parent = group === "parent" && cat?.parent_id ? known.get(cat.parent_id) : undefined; // "parent" rolls a sub-category up into its group
    const id = parent?.id ?? cat?.id ?? null;
    net.set(id, (net.get(id) ?? 0) + r.amount);
  }
  const income: Node[] = [];
  const expenses: Node[] = [];
  for (const [id, amount] of net) {
    const cat = id ? known.get(id) : undefined;
    const node = cat ? { id: cat.id, name: cat.name, color: cat.color, icon: cat.lucide_icon } : UNCAT;
    // a category nets out: salary is money in, groceries money out, and a refund larger than the spend flips sides
    if (amount < 0) income.push({ ...node, amount: round2(-amount) });
    else if (amount > 0) expenses.push({ ...node, amount: round2(amount) });
  }
  const byAmount = (x: Node, y: Node) => y.amount - x.amount;
  return { income: income.sort(byAmount), expenses: expenses.sort(byAmount) };
}

const totals = (income: Node[], expenses: Node[]) => {
  const i = sum(income, (x) => x.amount);
  const e = sum(expenses, (x) => x.amount);
  return { income: round2(i), expenses: round2(e), net: round2(i - e), savings_rate: i > 0 ? (i - e) / i : null };
};

/** Where money came from and where it went over a period, with the period just before it for comparison (read-only). */
export async function cashflowRoutes(app: FastifyInstance) {
  app.get("/api/cashflow", async (req) => {
    const q = parse(
      z.object({ from: isoDate, to: isoDate, group: z.enum(["category", "parent"]).default("parent") }),
      req.query,
    );
    const fam = req.user.familyId;
    const cur = req.user.currency;
    // the previous period is the same number of days straight before `from`
    const days = Math.max(1, Math.round((Date.parse(q.to) - Date.parse(q.from)) / 86400000) + 1);
    const prevTo = addDays(q.from, -1);
    const prevFrom = addDays(prevTo, -(days - 1));

    const now = await netByCategory(fam, cur, q.from, q.to, q.group);
    const before = await netByCategory(fam, cur, prevFrom, prevTo, q.group);
    return {
      currency: cur,
      from: q.from,
      to: q.to,
      group: q.group,
      ...now,
      totals: totals(now.income, now.expenses),
      previous: { from: prevFrom, to: prevTo, ...totals(before.income, before.expenses), expenses_by_category: before.expenses },
    };
  });
}
