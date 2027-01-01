// Run: npx tsx tests/forecast.test.ts
import assert from "node:assert/strict";
import { everydaySpending, payday, project, safeToSpend, upcomingEvents } from "../server/src/lib/forecast.ts";
import { detectRecurring, type Txn } from "../server/src/lib/recurring.ts";
import { addDays } from "../server/src/lib/util.ts";

const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); console.log("PASS", m); };
const tx = (date: string, amount: number, name: string): Txn => ({ date, amount, name, merchant: null });
const monthly = (day: string, amount: number, name: string, months = ["07", "08", "09", "10"]) => months.map((m) => tx(`2026-${m}-${day}`, amount, name));
const T = "2026-10-31", END = addDays(T, 60);

const rent = monthly("05", 1000, "Rent"), salary = monthly("25", -3000, "Salary");
const items = detectRecurring([...rent, ...salary], T);

// events
let ev = upcomingEvents(items, [], T, END);
eq(ev.map((e) => [e.date, e.name, e.amount]), [["2026-11-05", "Rent", -1000], ["2026-11-25", "Salary", 3000], ["2026-12-05", "Rent", -1000], ["2026-12-25", "Salary", 3000]], "bills go out and income comes in on their dates");
ev = upcomingEvents(items, [tx("2026-11-03", 1100, "Rent")], T, END);
eq(ev.filter((e) => e.name === "Rent").map((e) => [e.date, e.amount, e.kind]), [["2026-11-03", -1100, "scheduled"], ["2026-12-05", -1000, "bill"]], "a payment already entered replaces the guess for that month only");

// late
const late = detectRecurring(rent, "2026-11-08");
ev = upcomingEvents(late, [], "2026-11-08", "2026-12-31");
eq(ev.map((e) => [e.date, e.due, e.late]), [["2026-11-08", "2026-11-05", true], ["2026-12-05", "2026-12-05", false]], "an overdue bill is still owed today");
const pay = detectRecurring(salary, "2026-11-27");
eq(upcomingEvents(pay, [], "2026-11-27", "2026-12-20").map((e) => e.date), ["2026-11-28"], "pay that is two days late is still expected");
eq(upcomingEvents(pay, [], "2026-12-05", "2026-12-20"), [], "pay that is ten days late isn't counted on");

// payday
eq(payday(items, T), { date: "2026-11-25", name: "Salary" }, "payday is the next main income");
eq(payday(detectRecurring(rent, T), T), null, "no income, no payday");

// safe to spend
ev = upcomingEvents(items, [], T, END);
eq(safeToSpend(1500, ev, T, payday(items, T), 0), { amount: 500, until: "2026-11-24" }, "the bill before payday is set aside");
eq(safeToSpend(1500, ev, T, payday(items, T), 200).amount, 300, "the buffer is kept back");
eq(safeToSpend(700, ev, T, payday(items, T), 0).amount, -300, "short when the bill is more than there is");
eq(safeToSpend(1500, upcomingEvents(detectRecurring(rent, T), [], T, END), T, null, 0), { amount: 500, until: "2026-11-30" }, "without a payday it looks 30 days ahead");
eq(safeToSpend(100, upcomingEvents(pay, [], "2026-11-27", "2026-12-31"), "2026-11-27", payday(pay, "2026-11-27"), 0).amount, 100, "pay on its way can't be spent yet");

// everyday spending
const coffee = Array.from({ length: 84 }, (_, i) => tx(addDays(T, -i), 10, `Cafe ${"abcdefgh"[i % 8]}`));
eq(everydaySpending(coffee, new Set(), T), 10, "a steady 10 a day");
eq(everydaySpending([...coffee, tx(addDays(T, -20), 5000, "Laptop")], new Set(), T), 10, "one big purchase doesn't set the pace");
eq(everydaySpending([...coffee, ...rent], new Set(items.map((i) => i.key)), T), 10, "recurring bills aren't counted twice");
eq(everydaySpending([tx(addDays(T, -1), 70, "Shop")], new Set(), T), 10, "a two-day history isn't read as 35 a day");
eq(everydaySpending([], new Set(), T), 0, "nothing yet");

// projection
eq(project(100, [], 10, "2026-10-31", "2026-11-02"), [{ date: "2026-10-31", balance: 100 }, { date: "2026-11-01", balance: 90 }, { date: "2026-11-02", balance: 80 }], "everyday spending starts tomorrow");
console.log("all forecast tests passed");
