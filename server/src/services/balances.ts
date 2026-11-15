import { and, asc, eq, gte, lt, or } from "drizzle-orm";
import { stamps, type Db } from "../db/client.js";
import { account_balances as b, account_entries, accounts } from "../db/schema.js";
import { addDays, today } from "../lib/util.js";
import { classify } from "./accounts.js";

const CHUNK = 1000; // rows per insert statement

/**
 * Rebuilds `account_balances` for one account and refreshes `accounts.balance`.
 *
 * Rules (verified against every account in the original database, 0 mismatches):
 *  - the series starts at 0 on the day *before* the account's first entry
 *  - each day: balance -= outflows (assets) / += outflows (liabilities); amount > 0 is an outflow
 *  - a valuation entry on a day *replaces* the running balance
 *  - excluded entries still count toward the balance
 *  - trades don't change total balance (cash <-> holdings)
 */
export async function recomputeAccount(tx: Db, accountId: string): Promise<void> {
  const [acct] = await tx.select({ type: accounts.accountable_type, currency: accounts.currency }).from(accounts).where(eq(accounts.id, accountId));
  if (!acct) return;
  const investment = acct.type === "Investment";

  const entries = await tx
    .select({ date: account_entries.date, type: account_entries.entryable_type, amount: account_entries.amount })
    .from(account_entries)
    .where(eq(account_entries.account_id, accountId))
    .orderBy(asc(account_entries.date));

  if (entries.length === 0) {
    await tx.delete(b).where(eq(b.account_id, accountId));
    await tx.update(accounts).set({ balance: 0, cash_balance: 0, updated_at: new Date() }).where(eq(accounts.id, accountId));
    return;
  }

  const flow = new Map<string, number>();
  const valuation = new Map<string, number>();
  for (const e of entries) {
    if (e.type === "Account::Valuation") valuation.set(e.date!, e.amount ?? 0);
    else if (e.type === "Account::Transaction") flow.set(e.date!, (flow.get(e.date!) ?? 0) + (e.amount ?? 0));
  }

  const sign = classify(acct.type) === "liability" ? 1 : -1;
  const start = addDays(entries[0]!.date!, -1); // opening row: a 0 balance the day before the first entry
  const last = entries[entries.length - 1]!.date!;
  const end = last > today() ? last : today();

  const days: { date: string; balance: number }[] = [];
  let bal = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    bal += sign * (flow.get(d) ?? 0);
    if (valuation.has(d)) bal = valuation.get(d)!;
    days.push({ date: d, balance: Math.round(bal * 10000) / 10000 });
  }

  // Only rewrite from the first day whose stored balance is missing or different: an edit to last week's entry touches a week of rows, not the whole history.
  const stored = new Map((await tx.select({ date: b.date, balance: b.balance, cash: b.cash_balance }).from(b).where(and(eq(b.account_id, accountId), eq(b.currency, acct.currency ?? "")))).map((r) => [r.date, r]));
  const firstChanged = days.findIndex((d) => { const s = stored.get(d.date); return !s || Math.abs(s.balance - d.balance) > 0.00005; });
  const changedFrom = firstChanged < 0 ? addDays(end, 1) : days[firstChanged]!.date;
  await tx.delete(b).where(and(eq(b.account_id, accountId), or(lt(b.date, start), gte(b.date, changedFrom))));
  const fresh = firstChanged < 0 ? [] : days.slice(firstChanged);
  for (let i = 0; i < fresh.length; i += CHUNK) {
    await tx.insert(b).values(fresh.slice(i, i + CHUNK).map((d) => ({
      account_id: accountId, date: d.date, balance: d.balance, currency: acct.currency ?? "",
      cash_balance: investment ? (stored.get(d.date)?.cash ?? d.balance) : d.balance, // an investment account keeps the cash split it already had
      ...stamps(),
    })));
  }

  // The account's current balance is as of today: future-dated entries must not move it.
  const latest = days.find((d) => d.date === today())?.balance ?? 0;
  await tx.update(accounts).set({ balance: latest, ...(investment ? {} : { cash_balance: latest }), updated_at: new Date() }).where(eq(accounts.id, accountId));
}
