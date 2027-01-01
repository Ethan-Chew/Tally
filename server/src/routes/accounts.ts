import { and, asc, desc, eq, gt, inArray, lte } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, stamps } from "../db/client.js";
import * as s from "../db/schema.js";
import { addDays, isoDate, parse, today } from "../lib/util.js";
import { ACCOUNT_TABLES, classify, insertValuation, ownedAccount, type AccountType } from "../services/accounts.js";
import { recomputeAccount } from "../services/balances.js";
import { detachTransactions, ENTRY_TABLES } from "../services/entries.js";
import { loadFx } from "../services/fx.js";
import { syncRatesSoon } from "../services/rates.js";

const typeEnum = z.enum(Object.keys(ACCOUNT_TABLES) as [AccountType, ...AccountType[]]);
const a = s.accounts;
const b = s.account_balances;

export async function accountRoutes(app: FastifyInstance) {
  app.get("/api/accounts", async (req) => {
    const cur = req.user.currency;
    const now = today();
    const monthAgo = addDays(now, -30);
    const fx = await loadFx(cur);
    const list = await db
      .select({ id: a.id, name: a.name, accountable_type: a.accountable_type, subtype: a.subtype, balance: a.balance, currency: a.currency, is_active: a.is_active })
      .from(a)
      .where(eq(a.family_id, req.user.familyId));
    const ids = list.map((x) => x.id);
    // the last 30 days of balances, for the sparkline
    const recent = ids.length ? await db.select({ account_id: b.account_id, balance: b.balance }).from(b).where(and(inArray(b.account_id, ids), gt(b.date, monthAgo))).orderBy(asc(b.date)) : [];
    const spark = new Map<string, number[]>();
    for (const r of recent) spark.set(r.account_id, [...(spark.get(r.account_id) ?? []), r.balance]);
    const before = await Promise.all(ids.map((id) => db.select({ balance: b.balance }).from(b).where(and(eq(b.account_id, id), lte(b.date, monthAgo))).orderBy(desc(b.date)).limit(1)));

    const rows = list
      .map((x, i) => {
        const rate = fx.rate(x.currency, now);
        return { ...x, classification: classify(x.accountable_type), balance_converted: (x.balance ?? 0) * rate, rate, balance_30d_ago: before[i]![0]?.balance ?? null, spark: spark.get(x.id) ?? null };
      })
      .sort((x, y) => Number(y.is_active) - Number(x.is_active) || x.classification.localeCompare(y.classification) || y.balance_converted - x.balance_converted);
    let assets = 0;
    let liabilities = 0;
    for (const r of rows) {
      if (!r.is_active) continue;
      if (r.classification === "asset") assets += r.balance_converted;
      else liabilities += r.balance_converted;
    }
    return { currency: cur, assets, liabilities, net_worth: assets - liabilities, accounts: rows };
  });

  app.get("/api/accounts/:id", async (req) => {
    const { id } = req.params as { id: string };
    const acct = await ownedAccount(req.user.familyId, id);
    const series = await db.select({ date: b.date, balance: b.balance }).from(b).where(eq(b.account_id, id)).orderBy(asc(b.date));
    // holdings as of the latest day there are any
    const h = s.account_holdings;
    const [latest] = await db.select({ date: h.date }).from(h).where(eq(h.account_id, id)).orderBy(desc(h.date)).limit(1);
    const holdings = latest?.date
      ? await db
          .select({ id: h.id, ticker: s.securities.ticker, name: s.securities.name, logo_url: s.securities.logo_url, qty: h.qty, price: h.price, amount: h.amount, currency: h.currency, date: h.date })
          .from(h)
          .innerJoin(s.securities, eq(s.securities.id, h.security_id))
          .where(and(eq(h.account_id, id), eq(h.date, latest.date), gt(h.qty, 0)))
          .orderBy(desc(h.amount))
      : [];
    return {
      account: {
        id: acct.id, name: acct.name, accountable_type: acct.accountable_type, subtype: acct.subtype,
        classification: classify(acct.accountable_type), balance: acct.balance, currency: acct.currency, is_active: acct.is_active,
      },
      series,
      holdings,
    };
  });

  app.post("/api/accounts", async (req) => {
    const body = parse(
      z.object({
        name: z.string().trim().min(1),
        type: typeEnum,
        subtype: z.string().trim().min(1).nullish(),
        balance: z.number().default(0),
        currency: z.string().length(3).optional(),
        date: isoDate.optional(),
      }),
      req.body,
    );
    const currency = (body.currency ?? req.user.currency).toUpperCase();
    const created = await db.transaction(async (tx) => {
      const table = ACCOUNT_TABLES[body.type];
      const [detail] = await tx.insert(table).values(stamps()).returning({ id: table.id });
      const [acct] = await tx
        .insert(a)
        .values({ family_id: req.user.familyId, name: body.name, accountable_type: body.type, accountable_id: detail!.id, subtype: body.subtype ?? null, balance: 0, cash_balance: 0, currency, is_active: true, ...stamps() })
        .returning({ id: a.id });
      // Dated the day before by default: a valuation overrides that day's flows, so same-day transactions still count.
      await insertValuation(tx, acct!.id, currency, body.date ?? addDays(today(), -1), body.balance, "Opening balance");
      await recomputeAccount(tx, acct!.id);
      return { id: acct!.id };
    });
    if (currency !== req.user.currency) syncRatesSoon(req.user.familyId, req.user.currency);
    return created;
  });

  app.patch("/api/accounts/:id", async (req) => {
    const { id } = req.params as { id: string };
    await ownedAccount(req.user.familyId, id);
    const body = parse(
      z.object({ name: z.string().trim().min(1).optional(), subtype: z.string().nullish(), is_active: z.boolean().optional() }),
      req.body,
    );
    await db
      .update(a)
      .set({ name: body.name, is_active: body.is_active, ...("subtype" in body ? { subtype: body.subtype ?? null } : {}), updated_at: new Date() })
      .where(eq(a.id, id));
    return { ok: true };
  });

  app.delete("/api/accounts/:id", async (req) => {
    const { id } = req.params as { id: string };
    const acct = await ownedAccount(req.user.familyId, id);
    const e = s.account_entries;
    await db.transaction(async (tx) => {
      const entries = await tx.select({ type: e.entryable_type, entryable_id: e.entryable_id }).from(e).where(eq(e.account_id, id));
      const rowIds = (type: string) => entries.filter((x) => x.type === type).map((x) => x.entryable_id!);
      await detachTransactions(tx, rowIds("Account::Transaction"));
      await tx.delete(e).where(eq(e.account_id, id));
      for (const [type, table] of Object.entries(ENTRY_TABLES)) {
        if (rowIds(type).length) await tx.delete(table).where(inArray(table.id, rowIds(type)));
      }
      await tx.delete(s.account_holdings).where(eq(s.account_holdings.account_id, id));
      await tx.delete(b).where(eq(b.account_id, id));
      await tx.delete(a).where(eq(a.id, id));
      const table = ACCOUNT_TABLES[acct.accountable_type as AccountType];
      if (table && acct.accountable_id) await tx.delete(table).where(eq(table.id, acct.accountable_id));
    });
    return { ok: true };
  });

  /** Set the balance of an account on a date (one valuation per date, upserted). */
  app.post("/api/accounts/:id/valuations", async (req) => {
    const { id } = req.params as { id: string };
    const acct = await ownedAccount(req.user.familyId, id);
    const body = parse(z.object({ date: isoDate, amount: z.number() }), req.body);
    const e = s.account_entries;
    await db.transaction(async (tx) => {
      const [existing] = await tx.select({ id: e.id }).from(e).where(and(eq(e.account_id, id), eq(e.entryable_type, "Account::Valuation"), eq(e.date, body.date)));
      if (existing) await tx.update(e).set({ amount: body.amount, updated_at: new Date() }).where(eq(e.id, existing.id));
      else await insertValuation(tx, id, acct.currency, body.date, body.amount, "Rebalance");
      await recomputeAccount(tx, id);
    });
    return { ok: true };
  });
}
