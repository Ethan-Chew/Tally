import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, qs, type EntriesResponse } from "../api";
import { Amount } from "../components/EntryList";
import { categoryIconName, Icon } from "../components/Icon";
import { MonthNav, PageHero, PlanTabs } from "../components/PageHero";
import { BigMoney, Dot, Empty, PageSkeleton, Row, seriesColor, Spinner } from "../components/ui";
import { monthFromUrl, cx, fmtDate, money, monthLabel, todayStr } from "../lib";
import { isHidden, MASK } from "../privacy";

interface Day { date: string; spent: number; income: number; count: number; categories: { name: string; color: string; icon: string | null; amount: number }[] }
interface Cal {
  month: string; prev_month: string; next_month: string; currency: string; days: Day[];
  upcoming: { date: string; name: string; amount: number; direction: "expense" | "income" }[];
  total_spent: number; total_income: number; spend_days: number; biggest_day: { date: string; spent: number } | null;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const short = (n: number) => (isHidden() ? MASK : n >= 10 ? Math.round(n).toLocaleString() : n.toFixed(n % 1 ? 1 : 0));

export default function CalendarPage() {
  const [month, setMonth] = useState(monthFromUrl);
  const [selected, setSelected] = useState<string>("");
  const cal = useQuery({ queryKey: ["calendar", month], queryFn: () => api<Cal>(`/api/calendar/${month}`), placeholderData: (p) => p });
  const data = cal.data;
  const today = todayStr();

  const byDate = useMemo(() => new Map((data?.days ?? []).map((d) => [d.date, d])), [data]);
  const max = useMemo(() => Math.max(0, ...(data?.days ?? []).map((d) => d.spent)), [data]);

  // one colour per category for the whole month: the kit's order, biggest first
  const colorOf = useMemo(() => {
    const sum = new Map<string, number>();
    for (const d of data?.days ?? []) for (const c of d.categories) sum.set(c.name, (sum.get(c.name) ?? 0) + c.amount);
    return new Map([...sum].sort((a, b) => b[1] - a[1]).map(([name], i) => [name, seriesColor(i)]));
  }, [data]);

  // pick a sensible day whenever the month changes: today, else the biggest spending day, else the 1st
  useEffect(() => {
    if (!data || data.month !== month) return;
    setSelected((cur) => {
      if (cur.startsWith(month)) return cur;
      if (today.startsWith(month)) return today;
      return data.biggest_day?.date ?? `${month}-01`;
    });
  }, [data, month, today]);

  const dayEntries = useQuery({
    queryKey: ["entries", "day", selected],
    queryFn: () => api<EntriesResponse>(`/api/entries${qs({ from: selected, to: selected, per_page: 100 })}`),
    enabled: !!selected,
  });

  if (!data) return <PageSkeleton />;
  const cur = data.currency;

  // build the 7-column grid, Monday first
  const [y, m] = month.split("-").map(Number) as [number, number];
  const daysInMonth = new Date(y, m, 0).getDate();
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  while (cells.length % 7) cells.push(null);

  const elapsed = today.startsWith(month) ? Number(today.slice(8)) : today < month + "-01" ? 0 : daysInMonth;
  const avg = elapsed > 0 ? data.total_spent / elapsed : 0;
  const noSpend = Math.max(0, elapsed - data.spend_days);
  const ahead = month > today.slice(0, 7); // nothing spent yet: what matters is what is due
  const billsDue = data.upcoming.reduce((n, u) => n + (u.direction === "expense" && u.date >= today ? u.amount : 0), 0);
  const sel = byDate.get(selected);
  const dueByDate = new Map<string, Cal["upcoming"]>();
  for (const u of data.upcoming) dueByDate.set(u.date, [...(dueByDate.get(u.date) ?? []), u]);
  const dueToday = dueByDate.get(selected) ?? [];

  return (
    <div className="page">
      <PageHero label={`${ahead ? "Bills due" : "Spent"} in ${monthLabel(month)}`} value={<BigMoney value={ahead ? billsDue : data.total_spent} currency={cur} centsClass="hero-muted" />}
        chips={[!ahead && billsDue > 0 && `${money(billsDue, cur, { maximumFractionDigits: 0 })} in bills still to come`]}
        facts={ahead ? [] : [
          { label: "A day", value: money(avg, cur, { maximumFractionDigits: 0 }), note: "On average" },
          { label: "Biggest day", value: data.biggest_day ? money(data.biggest_day.spent, cur, { maximumFractionDigits: 0 }) : "—", note: data.biggest_day ? fmtDate(data.biggest_day.date, { day: "numeric", month: "short" }) : undefined },
          { label: "No-spend days", value: String(noSpend), note: elapsed ? `Of ${elapsed}` : undefined },
        ]}
        controls={<PlanTabs />} actions={<MonthNav label={monthLabel(month)} onPrev={() => setMonth(data.prev_month)} onNext={() => setMonth(data.next_month)} />} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="card self-start overflow-hidden">
          <div className="grid grid-cols-7 border-b border-zinc-100">
            {WEEKDAYS.map((w) => <div key={w} className="px-2 py-3 text-center text-xs font-medium text-zinc-500 sm:px-3 sm:text-left">{w}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {cells.map((date, i) => {
              if (!date) return <div key={`b${i}`} className="min-h-[76px] border-b border-r border-zinc-100 sm:min-h-[96px]" />;
              const d = byDate.get(date);
              const isSel = date === selected;
              const isToday = date === today;
              const future = date > today;
              const heat = d && max > 0 ? 0.04 + (d.spent / max) * 0.22 : 0;
              return (
                <button
                  key={date}
                  onClick={() => setSelected(date)}
                  aria-label={`${fmtDate(date)}: ${d?.spent ? money(d.spent, cur) + " spent" : "no spending"}`}
                  aria-pressed={isSel}
                  className={cx(
                    "relative flex min-h-[76px] flex-col items-stretch border-b border-r border-zinc-100 p-1.5 text-left transition hover:bg-soft sm:min-h-[96px] sm:p-2.5",
                    isSel && "z-10 ring-2 ring-inset ring-accent",
                    future && "opacity-50",
                  )}
                  style={heat ? { backgroundColor: `color-mix(in srgb, var(--color-brand) ${Math.round(heat * 140)}%, transparent)` } : undefined}
                >
                  <span className={cx("inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium", isToday ? "bg-accent text-white" : "text-zinc-600")}>{Number(date.slice(8))}</span>
                  {dueByDate.has(date) && (
                    <span title={dueByDate.get(date)!.map((u) => `${u.name}: ${money(u.amount, cur)}`).join("\n")} className="absolute right-0.5 top-0.5 flex h-4 items-center gap-0.5 rounded-full bg-tint px-1 sm:h-5 sm:px-1.5 text-[10px] font-semibold text-accent sm:right-2.5 sm:top-2.5">
                      <Icon name="repeat" className="h-2.5 w-2.5 max-sm:hidden" />{dueByDate.get(date)!.length}
                    </span>
                  )}
                  {d && d.spent > 0 && (
                    <span className="mt-auto">
                      <span className="block text-[13px] font-semibold tabular-nums leading-tight">{short(d.spent)}</span>
                      <span className="mt-1.5 hidden gap-1 sm:flex">
                        {d.categories.slice(0, 4).map((c) => <span key={c.name} title={`${c.name}: ${money(c.amount, cur)}`} className="h-1.5 w-1.5 rounded-full" style={{ background: colorOf.get(c.name) }} />)}
                      </span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        <aside className="card self-start">
          <div className="card-head">
            <div>
              <h2 className="section-title">{selected ? fmtDate(selected, { weekday: "long", day: "numeric", month: "long" }) : "Pick a day"}</h2>
            </div>
          </div>
          <div className="space-y-6 px-5 pb-5 pt-3 sm:px-6">
            <div>
              <div className="eyebrow">Spent</div>
              <div className="stat mt-1">{money(sel?.spent ?? 0, cur)}</div>
              {!!sel?.income && <div className="mt-1 text-sm text-emerald-700">+{money(sel.income, cur)} income</div>}
            </div>

            {sel && sel.categories.length > 0 && (
              <div>
                <div className="eyebrow mb-3">On what</div>
                <div className="mb-4 flex h-2 overflow-hidden rounded-full bg-zinc-100">
                  {sel.categories.map((c) => <div key={c.name} style={{ width: `${(c.amount / sel.spent) * 100}%`, background: colorOf.get(c.name) }} />)}
                </div>
                <ul className="space-y-2.5 text-sm">
                  {sel.categories.map((c) => (
                    <li key={c.name} className="flex items-center gap-2.5"><Dot color={colorOf.get(c.name) ?? null} /><span className="truncate">{c.name}</span><span className="ml-auto font-medium tabular-nums">{money(c.amount, cur)}</span></li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {dueToday.length > 0 && (
            <div>
              <div className="eyebrow px-5 sm:px-6">Expected</div>
              <ul className="rows !pt-0">
                {dueToday.map((u) => (
                  <li key={u.name + u.direction}>
                    <Row icon="repeat" title={u.name} sub={u.direction === "income" ? "Income" : "Bill"}>
                      <span className={cx(u.direction === "income" && "text-emerald-700")}>{u.direction === "income" ? "+" : ""}{money(u.amount, cur)}</span>
                    </Row>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <div className="eyebrow px-5 sm:px-6">Transactions</div>
            {dayEntries.isLoading ? <Spinner /> : !dayEntries.data?.rows.length ? <Empty>Nothing on this day.</Empty> : (
              <ul className="rows !pt-0">
                {dayEntries.data.rows.map((e) => (
                  <li key={e.id}>
                    <Row icon={e.transfer_id ? "swap" : categoryIconName(e.category_icon, e.category_name)} title={e.name} sub={`${e.transfer_id ? "Transfer" : e.category_name ?? "Uncategorized"} · ${e.account_name}`}>
                      <Amount amount={e.amount} currency={e.currency} />
                    </Row>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
