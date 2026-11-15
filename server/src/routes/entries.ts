import { and, asc, desc, eq, exists, gt, gte, ilike, inArray, isNotNull, isNull, lt, lte, or, type SQL } from "drizzle-orm";
import type { PgSelect } from "drizzle-orm/pg-core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, stamps, type Db } from "../db/client.js";
import * as s from "../db/schema.js";
import { HttpError, isoDate, parse, uuid } from "../lib/util.js";
import { ownedAccount } from "../services/accounts.js";
import { recomputeAccount } from "../services/balances.js";
import { deleteEntries } from "../services/entries.js";
import { loadFx } from "../services/fx.js";

/**
 * Entries are the original app's `account_entries` rows, a delegated type over
 * transactions / valuations / trades. Sign convention: amount > 0 is an outflow
 * (expense, or more debt on a liability); amount < 0 is an inflow (income).
 */
const e = s.account_entries, a = s.accounts, t = s.account_transactions, c = s.categories, m = s.merchants, tr = s.transfers, trade = s.account_trades, sec = s.securities;

const listQuery = z.object({
  account_id: uuid.optional(),
  category_id: z.union([uuid, z.literal("none")]).optional(),
  merchant_id: uuid.optional(),
  tag_id: uuid.optional(),
  q: z.string().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  type: z.enum(["income", "expense", "transfer"]).optional(),
  counted: z.literal("1").optional(), // only what budgets and reports count: the exact category (not its children), nothing excluded
  kind: z.enum(["transaction", "valuation", "trade", "all"]).default("transaction"),
  page: z.coerce.number().int().min(1).default(1),
  per_page: z.coerce.number().int().min(1).max(200).default(50),
});

const TYPE_BY_KIND = {
  transaction: "Account::Transaction",
  valuation: "Account::Valuation",
  trade: "Account::Trade",
} as const;

const txFields = {
  account_id: uuid,
  date: isoDate,
  name: z.string().trim().min(1),
  amount: z.number().positive(), // always positive; `type` decides the sign
  type: z.enum(["expense", "income"]),
  category_id: uuid.nullish(),
  merchant_id: uuid.nullish(),
  merchant_name: z.string().trim().min(1).nullish(), // creates the merchant if it doesn't exist
  tag_ids: z.array(uuid).optional(),
  notes: z.string().nullish(),
  excluded: z.boolean().optional(),
};

/** Joins an entry query to its account and, where the entry has them, its transaction, category, merchant, transfer and trade. */
const withDetails = <T extends PgSelect>(query: T) =>
  query
    .innerJoin(a, eq(a.id, e.account_id))
    .leftJoin(t, and(eq(e.entryable_type, "Account::Transaction"), eq(t.id, e.entryable_id)))
    .leftJoin(c, eq(c.id, t.category_id))
    .leftJoin(m, eq(m.id, t.merchant_id))
    .leftJoin(tr, or(eq(tr.inflow_transaction_id, t.id), eq(tr.outflow_transaction_id, t.id)))
    .leftJoin(trade, and(eq(e.entryable_type, "Account::Trade"), eq(trade.id, e.entryable_id)))
    .leftJoin(sec, eq(sec.id, trade.security_id));

function listFilter(familyId: string, f: z.infer<typeof listQuery>): SQL | undefined {
  const g = s.taggings;
  const like = `%${f.q}%`;
  return and(
    eq(a.family_id, familyId),
    f.kind !== "all" ? eq(e.entryable_type, TYPE_BY_KIND[f.kind]) : undefined,
    f.account_id ? eq(e.account_id, f.account_id) : undefined,
    f.category_id === "none" ? and(isNotNull(t.id), isNull(t.category_id))
      : f.category_id ? (f.counted ? eq(t.category_id, f.category_id) : or(eq(t.category_id, f.category_id), eq(c.parent_id, f.category_id))) // a parent category includes its children
      : undefined,
    f.counted ? eq(e.excluded, false) : undefined,
    f.merchant_id ? eq(t.merchant_id, f.merchant_id) : undefined,
    f.tag_id ? exists(db.select({ id: g.id }).from(g).where(and(eq(g.taggable_id, t.id), eq(g.taggable_type, "Account::Transaction"), eq(g.tag_id, f.tag_id)))) : undefined,
    f.q ? or(ilike(e.name, like), ilike(e.notes, like), ilike(m.name, like), ilike(c.name, like)) : undefined,
    f.from ? gte(e.date, f.from) : undefined,
    f.to ? lte(e.date, f.to) : undefined,
    f.type === "income" ? and(lt(e.amount, 0), isNull(tr.id)) : undefined,
    f.type === "expense" ? and(gt(e.amount, 0), isNull(tr.id)) : undefined,
    f.type === "transfer" ? isNotNull(tr.id) : undefined,
  );
}

async function resolveMerchant(tx: Db, familyId: string, id?: string | null, name?: string | null) {
  if (id) return id;
  if (!name) return null;
  const known = await tx.select({ id: m.id, name: m.name }).from(m).where(eq(m.family_id, familyId));
  const found = known.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (found) return found.id;
  const [created] = await tx.insert(m).values({ family_id: familyId, name, color: "#e99537", ...stamps() }).returning({ id: m.id });
  return created!.id;
}

async function setTags(tx: Db, transactionId: string, tagIds: string[]) {
  const g = s.taggings;
  await tx.delete(g).where(and(eq(g.taggable_type, "Account::Transaction"), eq(g.taggable_id, transactionId)));
  if (tagIds.length) await tx.insert(g).values(tagIds.map((tag_id) => ({ tag_id, taggable_type: "Account::Transaction", taggable_id: transactionId, ...stamps() })));
}

export async function entryRoutes(app: FastifyInstance) {
  app.get("/api/entries", async (req) => {
    const f = parse(listQuery, req.query);
    const where = listFilter(req.user.familyId, f);
    const fx = await loadFx(req.user.currency);

    // The count/sums scan every matching row, so only the first page pays for them; later pages reuse the client's copy.
    let totals: { total: number; income: number; expense: number } | null = null;
    if (f.page === 1) {
      const all = await withDetails(db.select({ amount: e.amount, currency: e.currency, date: e.date, excluded: e.excluded, transfer_id: tr.id }).from(e).$dynamic()).where(where);
      totals = { total: all.length, income: 0, expense: 0 };
      for (const r of all) {
        if (r.transfer_id || r.excluded !== false || !r.amount) continue;
        const v = fx.convert(r.amount, r.currency, r.date!);
        if (v < 0) totals.income -= v; else totals.expense += v;
      }
    }

    const page = await withDetails(db.select({
      id: e.id, entryable_type: e.entryable_type, entryable_id: e.entryable_id, account_id: e.account_id, account_name: a.name, date: e.date, name: e.name,
      amount: e.amount, currency: e.currency, notes: e.notes, excluded: e.excluded,
      category_id: t.category_id, category_name: c.name, category_color: c.color, category_icon: c.lucide_icon,
      merchant_id: t.merchant_id, merchant_name: m.name,
      transfer_id: tr.id, transfer_status: tr.status,
      qty: trade.qty, price: trade.price, ticker: sec.ticker,
    }).from(e).$dynamic())
      .where(where)
      .orderBy(desc(e.date), desc(e.created_at), asc(e.id))
      .limit(f.per_page)
      .offset((f.page - 1) * f.per_page);

    const txIds = page.filter((r) => r.entryable_type === "Account::Transaction").map((r) => r.entryable_id!);
    const tagRows = txIds.length
      ? await db.select({ transaction_id: s.taggings.taggable_id, id: s.tags.id, name: s.tags.name, color: s.tags.color }).from(s.taggings).innerJoin(s.tags, eq(s.tags.id, s.taggings.tag_id))
          .where(and(eq(s.taggings.taggable_type, "Account::Transaction"), inArray(s.taggings.taggable_id, txIds))).orderBy(asc(s.tags.name))
      : [];
    const rows = page.map((r) => ({
      ...r,
      amount_converted: r.amount === null ? null : fx.convert(r.amount, r.currency, r.date!),
      tags: tagRows.filter((g) => g.transaction_id === r.entryable_id && r.entryable_type === "Account::Transaction").map(({ transaction_id: _, ...tag }) => tag),
    }));
    return { rows, total: totals?.total ?? null, income: totals?.income ?? null, expense: totals?.expense ?? null, page: f.page, per_page: f.per_page, currency: req.user.currency };
  });

  app.post("/api/entries", async (req) => {
    const b = parse(z.object(txFields), req.body);
    const acct = await ownedAccount(req.user.familyId, b.account_id);
    return db.transaction(async (tx) => {
      const merchantId = await resolveMerchant(tx, req.user.familyId, b.merchant_id, b.merchant_name);
      const [txn] = await tx.insert(t).values({ category_id: b.category_id ?? null, merchant_id: merchantId, ...stamps() }).returning({ id: t.id });
      const [entry] = await tx
        .insert(e)
        .values({ account_id: b.account_id, entryable_type: "Account::Transaction", entryable_id: txn!.id, amount: b.type === "expense" ? b.amount : -b.amount, currency: acct.currency, date: b.date, name: b.name, notes: b.notes ?? null, excluded: b.excluded ?? false, ...stamps() })
        .returning({ id: e.id });
      if (b.tag_ids?.length) await setTags(tx, txn!.id, b.tag_ids);
      await recomputeAccount(tx, b.account_id);
      return { id: entry!.id };
    });
  });

  app.patch("/api/entries/:id", async (req) => {
    const { id } = req.params as { id: string };
    const [entry] = await db
      .select({ account_id: e.account_id, entryable_type: e.entryable_type, entryable_id: e.entryable_id, amount: e.amount, family_id: a.family_id })
      .from(e).innerJoin(a, eq(a.id, e.account_id)).where(eq(e.id, id));
    if (!entry || entry.family_id !== req.user.familyId) throw new HttpError(404, "Entry not found");

    if (entry.entryable_type === "Account::Valuation") {
      const b = parse(z.object({ date: isoDate.optional(), amount: z.number().optional(), name: z.string().trim().min(1).optional() }), req.body);
      await db.transaction(async (tx) => {
        await tx.update(e).set({ date: b.date, amount: b.amount, name: b.name, updated_at: new Date() }).where(eq(e.id, id));
        await recomputeAccount(tx, entry.account_id);
      });
      return { ok: true };
    }
    if (entry.entryable_type !== "Account::Transaction") throw new HttpError(400, "Only transactions and valuations can be edited");

    const b = parse(z.object(txFields).partial(), req.body);
    const before = entry.amount ?? 0;
    await db.transaction(async (tx) => {
      const targetAccount = b.account_id ?? entry.account_id;
      const acct = b.account_id ? await ownedAccount(req.user.familyId, b.account_id) : null;
      let amount: number | undefined;
      if (b.amount !== undefined || b.type !== undefined) {
        const type = b.type ?? (before > 0 ? "expense" : "income");
        const abs = b.amount ?? Math.abs(before);
        amount = type === "expense" ? abs : -abs;
      }
      await tx
        .update(e)
        .set({ account_id: targetAccount, currency: acct?.currency ?? undefined, date: b.date, name: b.name, amount, excluded: b.excluded, ...("notes" in b ? { notes: b.notes ?? null } : {}), updated_at: new Date() })
        .where(eq(e.id, id));
      const setsMerchant = "merchant_id" in b || "merchant_name" in b;
      if ("category_id" in b || setsMerchant) {
        await tx
          .update(t)
          .set({
            ...("category_id" in b ? { category_id: b.category_id ?? null } : {}),
            ...(setsMerchant ? { merchant_id: await resolveMerchant(tx, req.user.familyId, b.merchant_id, b.merchant_name) } : {}),
            updated_at: new Date(),
          })
          .where(eq(t.id, entry.entryable_id!));
      }
      if (b.tag_ids) await setTags(tx, entry.entryable_id!, b.tag_ids);
      await recomputeAccount(tx, entry.account_id);
      if (targetAccount !== entry.account_id) await recomputeAccount(tx, targetAccount);
    });
    return { ok: true };
  });

  app.delete("/api/entries/:id", async (req) => {
    const { id } = req.params as { id: string };
    await db.transaction((tx) => deleteEntries(tx, req.user.familyId, [id]));
    return { ok: true };
  });

  app.post("/api/entries/bulk-delete", async (req) => {
    const b = parse(z.object({ ids: z.array(uuid).min(1).max(500) }), req.body);
    await db.transaction((tx) => deleteEntries(tx, req.user.familyId, b.ids));
    return { ok: true };
  });

  app.post("/api/entries/bulk-update", async (req) => {
    const b = parse(z.object({ ids: z.array(uuid).min(1).max(500), category_id: uuid.nullish(), excluded: z.boolean().optional() }), req.body);
    await db.transaction(async (tx) => {
      const rows = await tx
        .select({ id: e.id, entryable_id: e.entryable_id, account_id: e.account_id })
        .from(e).innerJoin(a, eq(a.id, e.account_id))
        .where(and(inArray(e.id, b.ids), eq(a.family_id, req.user.familyId), eq(e.entryable_type, "Account::Transaction")));
      if (!rows.length) return;
      if ("category_id" in b) await tx.update(t).set({ category_id: b.category_id ?? null, updated_at: new Date() }).where(inArray(t.id, rows.map((r) => r.entryable_id!)));
      if (b.excluded !== undefined) await tx.update(e).set({ excluded: b.excluded, updated_at: new Date() }).where(inArray(e.id, rows.map((r) => r.id)));
      for (const accountId of new Set(rows.map((r) => r.account_id))) await recomputeAccount(tx, accountId);
    });
    return { ok: true };
  });
}
