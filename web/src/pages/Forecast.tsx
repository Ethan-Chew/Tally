import { useEffect, useState } from "react";
import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, type Forecast as Data } from "../api";
import { Icon } from "../components/Icon";
import { PlanTabs } from "../components/PageTabs";
import { BigMoney, Empty, ErrorNote, MoneyInput, PageSkeleton, Pills } from "../components/ui";
import { useAction, useForecast } from "../hooks";
import { safeText } from "../components/SafeToSpend";
import { axisNum, cx, fmtDate, money } from "../lib";

const RANGES = [{ value: "30", label: "30 days" }, { value: "60", label: "60 days" }, { value: "90", label: "90 days" }] as const;
const KIND = { bill: "Bill", income: "Income", transfer: "Transfer", scheduled: "Scheduled" };
const short = (d: string) => fmtDate(d, { day: "numeric", month: "short" });

export default function ForecastPage() {
  const { data: f } = useForecast();
  const [range, setRange] = useState<(typeof RANGES)[number]["value"]>("30");
  const ignore = useAction((v: { key: string; hidden: boolean }) => api("/api/recurring/hidden", { method: "PUT", body: { keys: [v.key], hidden: v.hidden } }));
  if (!f) return <PageSkeleton />;
  const cur = f.currency;
  const series = f.series.slice(0, Number(range) + 1);
  const end = series.at(-1)!;
  const low = series.reduce((m, d) => (d.balance < m.balance ? d : m));
  const events = f.events.filter((e) => e.date <= end.date);
  const whole = { maximumFractionDigits: 0 };

  return (
    <div className="space-y-8 sm:space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="page-title">Forecast</h1>
        <Pills value={range} options={[...RANGES]} onChange={setRange} />
      </div>
      <PlanTabs />

      <section className="card">
        <div className="px-5 pt-6 sm:px-7 sm:pt-7">
          <div className="eyebrow">Safe to spend</div>
          <div className={cx("hero-num mt-2", f.safe_to_spend < 0 && "text-red-600")}><BigMoney value={Math.max(0, f.safe_to_spend)} currency={cur} /></div>
          <p className="muted mt-3 text-[13px]">{safeText(f)}</p>
        </div>
        <div className="mt-5 h-60 px-2">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="fc" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-brand)" stopOpacity={0.16} />
                  <stop offset="100%" stopColor="var(--color-brand)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="date" tickFormatter={short} tick={{ fontSize: 11, fill: "var(--chart-axis)" }} minTickGap={48} axisLine={false} tickLine={false} />
              <YAxis width={44} tickFormatter={axisNum} tick={{ fontSize: 11, fill: "var(--chart-axis)" }} axisLine={false} tickLine={false} />
              <Tooltip formatter={(v) => money(Number(v), cur)} labelFormatter={(l) => fmtDate(String(l))} contentStyle={{ borderRadius: 10, fontSize: 12, border: "1px solid var(--chart-line)", boxShadow: "none", background: "var(--color-white)", color: "var(--color-zinc-900)" }} />
              {low.balance < 0 && <ReferenceLine y={0} stroke="var(--chart-axis)" strokeDasharray="3 3" />}
              <Area isAnimationActive={false} type="stepAfter" dataKey="balance" name="Projected" stroke="var(--color-brand)" strokeWidth={2} fill="url(#fc)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
        <div className="grid grid-cols-2 border-t border-zinc-100 lg:grid-cols-4 lg:divide-x lg:divide-zinc-100">
          {[
            { label: "Now", value: money(f.available, cur, whole), hint: f.owed ? `${money(f.cash, cur, whole)} cash, ${money(f.owed, cur, whole)} owed on cards` : "In your cash accounts" },
            { label: `On ${short(end.date)}`, value: money(end.balance, cur, whole), hint: "Projected" },
            { label: "Lowest", value: money(low.balance, cur, whole), hint: short(low.date), bad: low.balance < 0 },
            { label: "Everyday spending", value: money(f.everyday_per_day, cur, whole), hint: "A day, from the last 12 weeks" },
          ].map((s, i) => (
            <div key={s.label} className={cx("px-5 py-5 sm:px-7", i >= 2 && "border-t border-zinc-100 lg:border-t-0")}>
              <div className="eyebrow">{s.label}</div>
              <div className={cx("stat mt-1.5", s.bad && "!text-red-600")}>{s.value}</div>
              <div className="muted mt-1 text-xs">{s.hint}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="card-head"><h2 className="section-title">Coming up</h2></div>
        <ErrorNote error={ignore.error} />
        {!events.length ? <Empty>Nothing expected. Bills and income show up here after three matching payments.</Empty> : (
          <ul className="divide-y divide-zinc-100">
            {events.map((e, i) => (
              <li key={`${e.key ?? e.name}-${e.date}-${i}`} className="group flex items-center gap-4 px-5 py-4 sm:px-7">
                <span className="icon-circle"><Icon name={e.kind === "transfer" ? "swap" : e.amount > 0 ? "arrowDown" : e.kind === "scheduled" ? "calendar" : "repeat"} /></span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium">{e.name}</div>
                  <div className={cx("mt-0.5 text-xs", e.late ? "text-amber-700" : "muted")}>{e.late ? `${e.amount < 0 ? "Overdue" : "Late"}, expected ${short(e.due)}` : `${KIND[e.kind]} · ${short(e.date)}`}</div>
                </div>
                <span className={cx("text-[14px] font-semibold tabular-nums", e.amount > 0 && "text-emerald-600")}>{e.amount > 0 ? "+" : ""}{money(e.amount, cur)}</span>
                {e.key && <button className="icon-btn shrink-0" title="Not recurring" aria-label={`${e.name} is not recurring`} disabled={ignore.isPending} onClick={() => ignore.mutate({ key: e.key!, hidden: true })}><Icon name="eyeOff" className="h-4 w-4" /></button>}
              </li>
            ))}
          </ul>
        )}
        {f.ignored.map((g) => (
          <div key={g.key} className="flex items-center justify-between gap-4 border-t border-zinc-100 px-5 py-3 text-[13px] sm:px-7">
            <span className="muted truncate">{g.name} is left out</span><button className="btn" onClick={() => ignore.mutate({ key: g.key, hidden: false })}>Restore</button>
          </div>
        ))}
      </section>

      <Options f={f} />
    </div>
  );
}

function Options({ f }: { f: Data }) {
  const [buffer, setBuffer] = useState("");
  useEffect(() => setBuffer(f.buffer ? f.buffer.toFixed(2) : ""), [f.buffer]);
  const save = useAction((body: { buffer?: number; excluded_accounts?: string[] }) => api("/api/forecast/settings", { method: "PUT", body }));
  const toggle = (id: string, on: boolean) => save.mutate({ excluded_accounts: f.accounts.filter((a) => (a.id === id ? !on : !a.included)).map((a) => a.id) });
  return (
    <section className="card">
      <div className="card-head"><h2 className="section-title">What counts</h2></div>
      <div className="card-body space-y-6">
        <ul className="space-y-3">
          {f.accounts.map((a) => (
            <li key={a.id}>
              <label className="flex items-center gap-3 text-[13px]">
                <input type="checkbox" checked={a.included} disabled={save.isPending} onChange={(e) => toggle(a.id, e.target.checked)} />
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
                <span className="muted tabular-nums">{a.type === "CreditCard" ? `${money(a.balance, f.currency)} owed` : money(a.balance, f.currency)}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="max-w-60">
          <span className="label">Keep aside</span>
          <MoneyInput label="Keep aside" currency={f.currency} value={buffer} onChange={setBuffer} onBlur={() => Number(buffer || 0) !== f.buffer && save.mutate({ buffer: Number(buffer || 0) })} />
        </div>
        <ErrorNote error={save.error} />
        <p className="muted text-xs">Bills whose amount changes a lot from month to month count as everyday spending, which safe to spend does not set aside.</p>
      </div>
    </section>
  );
}
