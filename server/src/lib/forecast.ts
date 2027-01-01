import { dueDates, normaliseName, recurringKey, type Recurring, type Txn } from "./recurring.js";
import { addDays } from "./util.js";

/** Something expected to move the money: amount is signed the way a person reads it, positive = money in. */
export interface Event {
  date: string; // the day it is counted on
  due: string; // the day it was expected; earlier than `date` when it is late
  name: string;
  amount: number;
  kind: "bill" | "income" | "transfer" | "scheduled";
  key: string | null; // the recurring item behind it
  late: boolean;
}
export interface Day { date: string; balance: number }

const WEEKS = 12;
const LATE_INCOME_DAYS = 5; // a payday that slid over a weekend is still on its way; longer than that and it isn't counted on
const CLOSE: Record<Recurring["cadence"], number> = { weekly: 3, biweekly: 5, monthly: 10, quarterly: 20, yearly: 30 };
const between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/**
 * What goes out per day besides recurring bills, from the last 12 weeks. The highest and lowest week are left out,
 * so one big purchase (or a week away) doesn't set the pace. `rows` are positive = money out.
 */
export function everydaySpending(rows: Txn[], recurring: Set<string>, today: string): number {
  const from = addDays(today, -7 * WEEKS + 1);
  const seen = rows.filter((r) => r.date <= today);
  if (!seen.length) return 0;
  const first = seen.reduce((m, r) => (r.date < m ? r.date : m), today);
  const days = Math.min(7 * WEEKS, between(first, today) + 1);
  const spent = seen.filter((r) => r.date >= from && r.amount > 0 && !recurring.has(recurringKey(r) ?? ""));
  const weeks = Math.floor(days / 7);
  if (weeks < 4) return spent.reduce((s, r) => s + r.amount, 0) / Math.max(days, 7);
  const totals = Array.from({ length: weeks }, () => 0);
  for (const r of spent) { const w = Math.floor(between(r.date, today) / 7); if (w < weeks) totals[w]! += r.amount; }
  const middle = totals.sort((a, b) => a - b).slice(1, -1);
  return middle.reduce((s, t) => s + t, 0) / middle.length / 7;
}

/** The dated bills, income and regular transfers up to `to`. `scheduled` are entries already written down for a later date: they win over a guess for the same thing. */
export function upcomingEvents(items: (Recurring & { transfer?: boolean })[], scheduled: Txn[], today: string, to: string): Event[] {
  const events: Event[] = scheduled.filter((s) => s.date > today && s.date <= to)
    .map((s) => ({ date: s.date, due: s.date, name: s.merchant?.trim() || s.name, amount: -s.amount, kind: "scheduled", key: null, late: false }));
  for (const r of items) {
    if (!r.active) continue;
    const planned = scheduled.filter((s) => (s.amount > 0) === (r.direction === "expense") && normaliseName(s.merchant?.trim() || s.name) === normaliseName(r.name)).map((s) => s.date);
    const sign = r.direction === "expense" ? -1 : 1;
    const kind = r.transfer ? "transfer" : r.direction === "expense" ? "bill" : "income";
    const add = (date: string, due: string) => {
      const i = planned.findIndex((p) => Math.abs(between(p, due)) <= CLOSE[r.cadence]);
      if (i >= 0) { planned.splice(i, 1); return; }
      if (date <= to) events.push({ date, due, name: r.name, amount: sign * r.amount, kind, key: r.key, late: due < today });
    };
    if (r.next_due < today) {
      if (r.direction === "expense") add(today, r.next_due); // still owed
      else if (between(r.next_due, today) <= LATE_INCOME_DAYS) add(addDays(today, 1), r.next_due);
    }
    for (const d of dueDates(r, today, to)) add(d, d);
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.amount - b.amount);
}

/** The regular income that pays the bills: the one worth most per month, at least monthly. */
export function payday(items: Recurring[], today: string): { date: string; name: string } | null {
  const pay = items.filter((r) => r.active && r.direction === "income" && !["quarterly", "yearly"].includes(r.cadence)).sort((a, b) => b.monthly - a.monthly)[0];
  const date = pay && dueDates(pay, addDays(today, 1), addDays(today, 62))[0];
  return date ? { date, name: pay.name } : null;
}

/** Balance at the end of each day from today to `to`. */
export function project(start: number, events: Event[], perDay: number, today: string, to: string): Day[] {
  const moves = new Map<string, number>();
  for (const e of events) moves.set(e.date, (moves.get(e.date) ?? 0) + e.amount);
  const out: Day[] = [];
  let balance = start;
  for (let d = today; d <= to; d = addDays(d, 1)) {
    balance += (moves.get(d) ?? 0) - (d > today ? perDay : 0);
    out.push({ date: d, balance: Math.round(balance * 100) / 100 });
  }
  return out;
}

/** The lowest the money gets before the next payday (30 days if there is none), with known bills paid, less the buffer. Negative = short. */
export function safeToSpend(start: number, events: Event[], today: string, pay: { date: string } | null, buffer: number) {
  const until = pay ? addDays(pay.date, -1) : addDays(today, 30);
  const low = project(start, events, 0, today, until).reduce((m, d) => (d.balance < m.balance ? d : m));
  return { amount: Math.round((low.balance - buffer) * 100) / 100, until };
}
