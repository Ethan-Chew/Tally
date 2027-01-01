import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { db } from "../db/client.js";
import { account_balances as b, account_entries as e, accounts as a, transfers } from "../db/schema.js";
import { everydaySpending, payday, project, safeToSpend, upcomingEvents } from "../lib/forecast.js";
import { detectRecurring, type Recurring, type Txn } from "../lib/recurring.js";
import { addDays, today } from "../lib/util.js";
import { loadFx, type Fx } from "./fx.js";
import { loadLedger, sum } from "./ledger.js";
import { hiddenKeys, LOOKBACK_DAYS } from "./recurring.js";
import { getSetting } from "./settings.js";

export const FORECAST = "tally.forecast";
export interface ForecastSettings { buffer: number; excluded_accounts: string[] }
export const forecastSettings = async (): Promise<ForecastSettings> => ({ buffer: 0, excluded_accounts: [], ...(await getSetting<Partial<ForecastSettings>>(FORECAST, {})) });

const DAYS = 90;
type Account = { id: string; name: string | null; type: string | null; currency: string | null };

/** Today's balance: the daily series rather than `accounts.balance`, which only changes when an entry does. */
async function balanceToday(acct: Account, fx: Fx, now: string) {
  const [row] = await db.select({ balance: b.balance }).from(b).where(and(eq(b.account_id, acct.id), eq(b.currency, acct.currency ?? ""), lte(b.date, now))).orderBy(desc(b.date)).limit(1);
  return fx.convert(row?.balance ?? 0, acct.currency, now);
}

/** Money moved between an account that is counted and one that isn't (a loan payment, a top-up of investments), per other account. */
async function crossingTransfers(accounts: Account[], counted: Set<string>, fx: Fx, from: string, to: string) {
  const ids = accounts.map((x) => x.id);
  const legs = ids.length ? await db.select({ id: e.entryable_id, account_id: e.account_id, amount: e.amount, currency: e.currency, date: e.date }).from(e)
    .where(and(inArray(e.account_id, ids), eq(e.entryable_type, "Account::Transaction"), gte(e.date, from), lte(e.date, to))) : [];
  const byId = new Map(legs.map((l) => [l.id, l]));
  const name = new Map(accounts.map((x) => [x.id, x.name ?? "another account"]));
  const groups = new Map<string, Txn[]>();
  for (const t of await db.select({ inflow: transfers.inflow_transaction_id, outflow: transfers.outflow_transaction_id }).from(transfers)) {
    const into = byId.get(t.inflow), out = byId.get(t.outflow);
    if (!into || !out || counted.has(into.account_id) === counted.has(out.account_id)) continue;
    const leaving = counted.has(out.account_id);
    const own = leaving ? out : into, other = leaving ? into : out;
    const key = `transfer:${leaving ? "to" : "from"}:${other.account_id}`;
    groups.set(key, [...(groups.get(key) ?? []), { date: own.date!, amount: fx.convert(own.amount ?? 0, own.currency, own.date!), name: `Transfer ${leaving ? "to" : "from"} ${name.get(other.account_id)}`, merchant: null }]);
  }
  return groups;
}

/** Where the money in the cash accounts, less what is owed on cards, is heading over the next 90 days. */
export async function loadForecast(familyId: string, currency: string) {
  const now = today();
  const to = addDays(now, DAYS);
  const from = addDays(now, -LOOKBACK_DAYS);
  const settings = await forecastSettings();
  const hidden = await hiddenKeys();
  const fx = await loadFx(currency);

  const all: Account[] = await db.select({ id: a.id, name: a.name, type: a.accountable_type, currency: a.currency }).from(a).where(eq(a.family_id, familyId));
  const active = new Set((await db.select({ id: a.id }).from(a).where(and(eq(a.family_id, familyId), eq(a.is_active, true)))).map((x) => x.id));
  const choices = all.filter((x) => active.has(x.id) && (x.type === "Depository" || x.type === "CreditCard"));
  const counted = new Set(choices.filter((x) => !settings.excluded_accounts.includes(x.id)).map((x) => x.id));
  const accounts = await Promise.all(choices.map(async (x) => ({ id: x.id, name: x.name, type: x.type, included: counted.has(x.id), balance: await balanceToday(x, fx, now) })));
  const total = (type: string) => sum(accounts.filter((x) => x.included && x.type === type), (x) => x.balance);
  const cash = total("Depository"), owed = total("CreditCard");
  const available = cash - owed;

  const rows = (await loadLedger(familyId, currency, { from, to })).filter((r) => counted.has(r.account_id));
  const past = rows.filter((r) => r.date <= now);
  const found = detectRecurring(past, now);
  const items: (Recurring & { transfer?: boolean })[] = found.filter((r) => !hidden.has(r.key));
  const recurring = new Set(items.map((r) => r.key));

  const scheduled: Txn[] = rows.filter((r) => r.date > now);
  const ignored: { key: string; name: string }[] = [];
  for (const [key, moves] of await crossingTransfers(all, counted, fx, from, to)) {
    scheduled.push(...moves.filter((m) => m.date > now));
    const [r] = detectRecurring(moves.filter((m) => m.date <= now), now);
    if (!r) continue;
    if (hidden.has(key)) ignored.push({ key, name: r.name }); else items.push({ ...r, key, transfer: true });
  }

  const events = upcomingEvents(items, scheduled, now, to);
  const everyday = everydaySpending(past, recurring, now);
  const pay = payday(items.filter((r) => !r.transfer), now);
  const safe = safeToSpend(available, events, now, pay, settings.buffer);
  return {
    currency, today: now, available, cash, owed, buffer: settings.buffer,
    safe_to_spend: safe.amount, safe_until: safe.until, payday: pay,
    everyday_per_day: Math.round(everyday * 100) / 100,
    series: project(available, events, everyday, now, to),
    events, accounts, ignored,
  };
}
