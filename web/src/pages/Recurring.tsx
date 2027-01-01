import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Icon } from "../components/Icon";
import { PageHero, PlanTabs } from "../components/PageHero";
import { BigMoney, Empty, ErrorNote, PageSkeleton } from "../components/ui";
import { useAction } from "../hooks";
import { cx, fmtDate, money, todayStr } from "../lib";

interface Item {
  key: string; name: string; direction: "expense" | "income"; cadence: string; amount: number; monthly: number; count: number;
  first_date: string; last_date: string; next_due: string; active: boolean; hidden: boolean; history: { date: string; amount: number }[];
}
interface Resp { currency: string; monthly_expenses: number; monthly_income: number; items: Item[] }

const CADENCE: Record<string, string> = { weekly: "Weekly", biweekly: "Every 2 weeks", monthly: "Monthly", quarterly: "Quarterly", yearly: "Yearly" };

const daysUntil = (date: string) => Math.round((Date.parse(date + "T00:00:00Z") - Date.parse(todayStr() + "T00:00:00Z")) / 86400000);
const when = (date: string) => {
  const n = daysUntil(date);
  return n === 0 ? "Today" : n === 1 ? "Tomorrow" : n === -1 ? "Yesterday" : n > 1 && n < 7 ? `In ${n} days` : n < 0 ? `${-n} days overdue` : fmtDate(date, { day: "numeric", month: "short" });
};

export default function RecurringPage() {
  const q = useQuery({ queryKey: ["recurring"], queryFn: () => api<Resp>("/api/recurring"), staleTime: 60_000 });
  const setHidden = useAction((v: { key: string; hidden: boolean }) => api("/api/recurring/hidden", { method: "PUT", body: { keys: [v.key], hidden: v.hidden } }));
  const [open, setOpen] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [showEnded, setShowEnded] = useState(false);
  if (!q.data) return <PageSkeleton />;
  const cur = q.data.currency;

  const hide = (key: string, hidden: boolean) => setHidden.mutate({ key, hidden });
  const visible = q.data.items.filter((i) => !i.hidden);
  const active = visible.filter((i) => i.active);
  const ended = visible.filter((i) => !i.active);
  const expenses = active.filter((i) => i.direction === "expense");
  const income = active.filter((i) => i.direction === "income");
  const monthlyOut = expenses.reduce((s, i) => s + i.monthly, 0);
  const monthlyIn = income.reduce((s, i) => s + i.monthly, 0);
  // everything due in the next 30 days, weekly bills as often as they come round; anything overdue counts as today
  let due = 0;
  for (const i of expenses) for (let n = Math.max(0, daysUntil(i.next_due)); n <= 30; n += { weekly: 7, biweekly: 14 }[i.cadence] ?? 31) due += i.amount;
  const next = [...expenses].sort((a, b) => a.next_due.localeCompare(b.next_due))[0];
  const hiddenItems = q.data.items.filter((i) => i.hidden);

  const row = (i: Item) => (
    <li key={i.key}>
      <button onClick={() => setOpen(open === i.key ? "" : i.key)} aria-expanded={open === i.key} className="flex w-full items-center gap-3.5 py-3 text-left hover:opacity-75">
        <span className="icon-circle"><Icon name={i.direction === "income" ? "arrowDown" : "repeat"} /></span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-medium">{i.name}</div>
          <div className="muted mt-0.5 text-xs">{CADENCE[i.cadence]} · {i.active ? `next ${when(i.next_due).replace(/^[TYI](?=oday|omorrow|esterday|n )/, (c) => c.toLowerCase())}` : `last ${fmtDate(i.last_date)}`}</div>
        </div>
        <div className="text-right">
          <div className={cx("text-[14px] font-semibold tabular-nums", i.direction === "income" && "text-emerald-700")}>{i.direction === "income" ? "+" : ""}{money(i.amount, cur)}</div>
          {i.cadence !== "monthly" && <div className="muted text-xs tabular-nums">≈ {money(i.monthly, cur)} /mo</div>}
        </div>
      </button>
      {open === i.key && (
        <div className="reveal mb-3 rounded-xl bg-page p-4 text-[13px]">
          <div className="eyebrow mb-2">Recent</div>
          <ul className="space-y-1.5">
            {i.history.slice(0, 6).map((h) => <li key={h.date} className="flex justify-between"><span className="muted">{fmtDate(h.date)}</span><span className="tabular-nums">{money(h.amount, cur)}</span></li>)}
          </ul>
          <div className="mt-3 flex items-center justify-between">
            <span className="muted text-xs">{i.count} charges since {fmtDate(i.first_date, { month: "short", year: "numeric" })}</span>
            <button className="btn" onClick={() => hide(i.key, true)}>Not recurring</button>
          </div>
        </div>
      )}
    </li>
  );

  const section = (title: string, list: Item[]) => list.length > 0 && (
    <section className="card overflow-hidden">
      <div className="card-head"><h2 className="section-title">{title}</h2></div>
      <ul className="rows">{list.map(row)}</ul>
    </section>
  );

  return (
    <div className="page">
      <PageHero label="Bills and subscriptions each month" value={<BigMoney value={monthlyOut} currency={cur} centsClass="hero-muted" />}
        chips={[monthlyIn > 0 && `${Math.round((monthlyOut / monthlyIn) * 100)}% of regular income`]}
        facts={[
          { label: "Regular income", value: money(monthlyIn, cur, { maximumFractionDigits: 0 }) },
          { label: "Due in 30 days", value: money(due, cur, { maximumFractionDigits: 0 }) },
          ...(next ? [{ label: "Next bill", value: next.name, note: when(next.next_due) }] : []),
        ]}
        controls={<PlanTabs />} />
      <ErrorNote error={setHidden.error} />

      {!visible.length ? <Empty>No repeating charges found yet. They show up after three matching payments.</Empty> : (
        <>
          {section("Bills and subscriptions", expenses.sort((a, b) => a.next_due.localeCompare(b.next_due)))}
          {section("Recurring income", income)}
          {ended.length > 0 && (
            <div className="text-center">
              <button className="text-[13px] font-medium text-accent hover:underline" onClick={() => setShowEnded(!showEnded)}>{showEnded ? "Hide" : "Show"} {ended.length} that look stopped</button>
            </div>
          )}
          {showEnded && section("Looks like these stopped", ended)}
        </>
      )}

      {hiddenItems.length > 0 && (
        <div className="text-center">
          <button className="text-[13px] font-medium text-accent hover:underline" onClick={() => setShowHidden(!showHidden)}>{showHidden ? "Hide" : "Show"} {hiddenItems.length} ignored</button>
          {showHidden && (
            <ul className="mx-auto mt-3 max-w-md space-y-2 text-sm">
              {hiddenItems.map((i) => <li key={i.key} className="flex items-center justify-between"><span>{i.name}</span><button className="btn" onClick={() => hide(i.key, false)}>Restore</button></li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
