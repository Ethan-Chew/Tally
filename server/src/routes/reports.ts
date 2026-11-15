import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db } from "../db/client.js";
import { taggings, tags } from "../db/schema.js";
import { isoDate, parse, round2 } from "../lib/util.js";
import { categoriesById } from "../services/categories.js";
import { loadLedger, sum, type LedgerRow } from "../services/ledger.js";

const MAX_SERIES = 11; // plus one "Other" slice: twelve legend entries fit the donut's grid
const GREY = "#9ca3af";

type Label = { id: string | null; name: string | null; color: string | null };
const NONE: Label = { id: null, name: null, color: null };

/** For one grouping, a function giving the label(s) a transaction falls under; a transaction with several tags counts once under each. */
async function labeller(group: "category" | "merchant" | "tag", familyId: string): Promise<(r: LedgerRow) => Label[]> {
  if (group === "category") {
    const known = await categoriesById(familyId);
    return (r) => { const c = r.category_id ? known.get(r.category_id) : undefined; return [c ? { id: c.id, name: c.name, color: c.color } : NONE]; };
  }
  if (group === "merchant") return (r) => [r.merchant_id ? { id: r.merchant_id, name: r.merchant, color: null } : NONE];
  const rows = await db
    .select({ transaction_id: taggings.taggable_id, id: tags.id, name: tags.name, color: tags.color })
    .from(taggings).innerJoin(tags, eq(tags.id, taggings.tag_id))
    .where(and(eq(tags.family_id, familyId), eq(taggings.taggable_type, "Account::Transaction")));
  const byTransaction = new Map<string, Label[]>();
  for (const { transaction_id, ...tag } of rows) byTransaction.set(transaction_id!, [...(byTransaction.get(transaction_id!) ?? []), tag]);
  return (r) => byTransaction.get(r.transaction_id) ?? [NONE];
}

/** Spending or income by category, merchant or tag, month by month (read-only). Transfers and excluded entries are left out. */
export async function reportRoutes(app: FastifyInstance) {
  app.get("/api/reports", async (req) => {
    const q = parse(
      z.object({ from: isoDate, to: isoDate, group: z.enum(["category", "merchant", "tag"]).default("category"), kind: z.enum(["expense", "income"]).default("expense") }),
      req.query,
    );
    const rows = (await loadLedger(req.user.familyId, req.user.currency, { from: q.from, to: q.to })).filter((r) => (q.kind === "expense" ? r.amount > 0 : r.amount < 0));
    const labelsOf = await labeller(q.group, req.user.familyId);

    // every month in the range, so empty months still show as gaps in the chart
    const months: string[] = [];
    for (let d = new Date(q.from.slice(0, 7) + "-01T00:00:00Z"); d.toISOString().slice(0, 10) <= q.to; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 7));
    const at = new Map(months.map((m, i) => [m, i]));

    const unlabelled = q.group === "tag" ? "Untagged" : q.group === "merchant" ? "No merchant" : "Uncategorized";
    const byKey = new Map<string, { id: string | null; name: string; color: string | null; total: number; values: number[] }>();
    for (const r of rows) {
      const amount = Math.abs(r.amount);
      for (const label of labelsOf(r)) {
        const k = label.id ?? "none";
        const s = byKey.get(k) ?? { id: label.id, name: label.name ?? unlabelled, color: label.color, total: 0, values: months.map(() => 0) };
        const i = at.get(r.date.slice(0, 7));
        if (i !== undefined) s.values[i]! += amount;
        s.total += amount;
        byKey.set(k, s);
      }
    }
    const all = [...byKey.values()].sort((x, y) => y.total - x.total);
    const head = all.slice(0, MAX_SERIES);
    const rest = all.slice(MAX_SERIES);
    const series = head.map((s) => ({ ...s, total: round2(s.total), values: s.values.map(round2) }));
    if (rest.length) {
      series.push({ id: null, name: `Other (${rest.length})`, color: GREY, total: round2(sum(rest, (r) => r.total)), values: months.map((_, i) => round2(sum(rest, (r) => round2(r.values[i]!)))) });
    }
    // headline numbers for the summary card, counted once per transaction (a tag grouping can list one under several tags)
    const total = sum(rows, (r) => Math.abs(r.amount));
    return {
      currency: req.user.currency, from: q.from, to: q.to, group: q.group, kind: q.kind, months, series, total: round2(sum(all, (r) => r.total)),
      summary: { count: rows.length, largest: round2(Math.max(0, ...rows.map((r) => Math.abs(r.amount)))), average: rows.length ? round2(total / rows.length) : 0, total: round2(total) },
    };
  });
}
