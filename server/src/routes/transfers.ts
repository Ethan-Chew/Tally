import { and, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, stamps } from "../db/client.js";
import { account_entries as e, account_transactions as t, accounts as a, rejected_transfers, transfers as tr } from "../db/schema.js";
import { HttpError, isoDate, parse, uuid } from "../lib/util.js";
import { ownedAccount } from "../services/accounts.js";
import { recomputeAccount } from "../services/balances.js";
import { deleteEntries } from "../services/entries.js";

/** A transfer is a pair of transactions (outflow +, inflow -) linked in `transfers`. They're excluded from budgets and income/expense totals. */
export async function transferRoutes(app: FastifyInstance) {
  app.post("/api/transfers", async (req) => {
    const b = parse(
      z.object({
        from_account_id: uuid,
        to_account_id: uuid,
        amount: z.number().positive(),
        to_amount: z.number().positive().optional(), // when currencies differ
        date: isoDate,
        notes: z.string().nullish(),
      }),
      req.body,
    );
    if (b.from_account_id === b.to_account_id) throw new HttpError(400, "Choose two different accounts");
    const from = await ownedAccount(req.user.familyId, b.from_account_id);
    const to = await ownedAccount(req.user.familyId, b.to_account_id);
    return db.transaction(async (tx) => {
      const now = stamps(); // both halves carry the same timestamps
      const side = async (acct: typeof from, amount: number, name: string) => {
        const [txn] = await tx.insert(t).values(now).returning({ id: t.id });
        await tx.insert(e).values({ account_id: acct.id, entryable_type: "Account::Transaction", entryable_id: txn!.id, amount, currency: acct.currency, date: b.date, name, notes: b.notes ?? null, excluded: false, ...now });
        return txn!.id;
      };
      const outflow = await side(from, b.amount, `Transfer to ${to.name}`);
      const inflow = await side(to, -(b.to_amount ?? b.amount), `Transfer from ${from.name}`);
      const [link] = await tx.insert(tr).values({ inflow_transaction_id: inflow, outflow_transaction_id: outflow, status: "confirmed", notes: b.notes ?? null, ...now }).returning({ id: tr.id });
      await recomputeAccount(tx, from.id);
      await recomputeAccount(tx, to.id);
      return { id: link!.id };
    });
  });

  // Auto-detected "pending" transfers can be confirmed...
  app.post("/api/transfers/:id/confirm", async (req) => {
    const link = await ownedTransfer(req.user.familyId, (req.params as { id: string }).id);
    await db.update(tr).set({ status: "confirmed", updated_at: new Date() }).where(eq(tr.id, link.id));
    return { ok: true };
  });

  // ...or rejected: the link is removed (entries stay as ordinary transactions) and remembered so it isn't re-suggested.
  app.post("/api/transfers/:id/unlink", async (req) => {
    const link = await ownedTransfer(req.user.familyId, (req.params as { id: string }).id);
    await db.transaction(async (tx) => {
      await tx.delete(tr).where(eq(tr.id, link.id));
      await tx.insert(rejected_transfers).values({ inflow_transaction_id: link.inflow_transaction_id, outflow_transaction_id: link.outflow_transaction_id, ...stamps() });
    });
    return { ok: true };
  });

  app.delete("/api/transfers/:id", async (req) => {
    const link = await ownedTransfer(req.user.familyId, (req.params as { id: string }).id);
    await db.transaction(async (tx) => {
      const halves = await tx.select({ id: e.id }).from(e).where(and(eq(e.entryable_type, "Account::Transaction"), inArray(e.entryable_id, [link.inflow_transaction_id, link.outflow_transaction_id])));
      await deleteEntries(tx, req.user.familyId, halves.map((x) => x.id));
    });
    return { ok: true };
  });
}

async function ownedTransfer(familyId: string, id: string) {
  const [link] = await db
    .select({ id: tr.id, inflow_transaction_id: tr.inflow_transaction_id, outflow_transaction_id: tr.outflow_transaction_id })
    .from(tr)
    .innerJoin(e, and(eq(e.entryable_id, tr.outflow_transaction_id), eq(e.entryable_type, "Account::Transaction")))
    .innerJoin(a, eq(a.id, e.account_id))
    .where(and(eq(tr.id, id), eq(a.family_id, familyId)));
  if (!link) throw new HttpError(404, "Transfer not found");
  return link;
}
