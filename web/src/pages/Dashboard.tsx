import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Area, AreaChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, qs, type Budget, type Dashboard as Dash } from "../api";
import { useAccounts, useReview } from "../hooks";
import { TransactionModal, TransferModal } from "../components/EntryForms";
import { Hero } from "../components/Hero";
import { categoryIconName, Icon } from "../components/Icon";
import { SafeToSpend } from "../components/SafeToSpend";
import { TidyUp } from "../components/TidyUp";
import { RatesNotice } from "../components/RatesNotice";
import { BigMoney, Dot, Empty, PageSkeleton, Progress, Tile } from "../components/ui";
import { currentMonth, cx, fmtDate, money, monthLabel, TYPE_ICONS, TYPE_LABELS } from "../lib";

const PERIODS = [
  { value: "7d", label: "7D" }, { value: "30d", label: "30D" }, { value: "90d", label: "90D" }, { value: "365d", label: "1Y" }, { value: "all", label: "All" },
];

const TIP = { borderRadius: 10, fontSize: 12, border: "1px solid var(--chart-line)", boxShadow: "none", background: "var(--color-white)", color: "var(--color-zinc-900)" };
const whole = { maximumFractionDigits: 0 };
/** Donut slices by size, in the kit's chart order, so the card stays calm whatever colours the categories have. */
const SLICES = ["var(--color-brand)", "var(--color-apricot)", "var(--color-orchid)", "var(--color-zinc-500)", "var(--color-zinc-400)", "var(--color-zinc-300)", "var(--color-zinc-200)"];
const slice = (i: number) => SLICES[Math.min(i, SLICES.length - 1)]!;

/** Every block on Home is one of these: same surface, padding and heading. */
function Panel({ title, sub, to, link, className, children }: { title: string; sub?: string; to: string; link: string; className?: string; children: ReactNode }) {
  return (
    <section className={cx("card p-5 sm:p-6", className)}>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 className="section-title">{title}{sub && <span className="muted ml-2 text-[13px] font-normal tracking-normal">{sub}</span>}</h2>
        <Link to={to} className="shrink-0 text-[13px] font-medium text-accent hover:underline">{link}</Link>
      </div>
      {children}
    </section>
  );
}

/** Every list line on Home: icon, name over detail, amount. */
function Row({ icon, title, sub, children }: { icon: string; title: string; sub: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3.5 py-3">
      <span className="icon-circle !h-9 !w-9"><Icon name={icon} className="h-4 w-4" /></span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-medium">{title}</div>
        <div className="muted mt-0.5 truncate text-xs">{sub}</div>
      </div>
      <div className="shrink-0 text-right text-[14px] font-semibold tabular-nums">{children}</div>
    </div>
  );
}

export default function Dashboard() {
  const [period, setPeriod] = useState("30d");
  const [modal, setModal] = useState<"txn" | "transfer" | null>(null);
  const qc = useQueryClient();
  const fetchPeriod = (p: string) => api<Dash>(`/api/dashboard${qs({ period: p })}`);
  const dash = useQuery({ queryKey: ["dashboard", period], queryFn: () => fetchPeriod(period), placeholderData: keepPreviousData });
  // warm the other ranges so switching is instant
  useEffect(() => {
    if (!dash.data) return;
    for (const p of PERIODS) qc.prefetchQuery({ queryKey: ["dashboard", p.value], queryFn: () => fetchPeriod(p.value), staleTime: 60_000 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!dash.data]);
  const budget = useQuery({ queryKey: ["budget", currentMonth()], queryFn: () => api<Budget>(`/api/budgets/${currentMonth()}`) });
  const d = dash.data;
  // one row per active account, biggest first
  const accountList = [...(useAccounts().data?.accounts ?? [])].filter((a) => a.is_active).sort((x, y) => y.balance_converted - x.balance_converted);
  const review = useReview().data;
  const tidy = review ? review.uncategorized + review.duplicates : 0;
  if (!d) return <PageSkeleton />;
  const switching = dash.isPlaceholderData;
  const cur = d.currency;
  const base = d.net_worth.current - d.net_worth.change;
  const pct = base !== 0 ? (d.net_worth.change / Math.abs(base)) * 100 : 0;
  const up = d.net_worth.change >= 0;
  const spendTotal = d.spending_by_category.reduce((s, c) => s + c.amount, 0);
  const b = budget.data;
  // the six biggest categories, then everything smaller as one slice
  const top = d.spending_by_category.slice(0, 6);
  const rest = spendTotal - top.reduce((s, c) => s + c.amount, 0);
  const slices = [...top.map((c) => ({ id: c.category_id ?? "none", name: c.name, amount: c.amount })), ...(rest > 0.005 ? [{ id: "other", name: "Other", amount: rest }] : [])];

  return (
    <div className="space-y-4">
      <Hero>
        <div className={cx("pt-6 transition-opacity md:pt-8", switching && "opacity-60")}>
          <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
            <div>
              <h1 className="hero-muted text-[13px]">Net worth</h1>
              <div className="mt-1 text-[40px] font-semibold leading-tight tracking-tight sm:text-[52px]"><BigMoney value={d.net_worth.current} currency={cur} centsClass="hero-muted" /></div>
              <span className="mt-2 inline-block rounded-full px-2.5 py-1 text-xs font-medium tabular-nums" style={{ background: "#ffffff1f" }}>
                {up ? "+" : "−"}{money(Math.abs(d.net_worth.change), cur)}{Number.isFinite(pct) && pct !== 0 ? ` · ${Math.abs(pct).toFixed(1)}%` : ""}
              </span>
            </div>
            <dl className="grid w-full grid-cols-3 gap-4 sm:w-auto sm:gap-8">
              {[
                { label: "Assets", value: money(d.net_worth.assets, cur, whole) },
                { label: "Liabilities", value: money(d.net_worth.liabilities, cur, whole) },
                { label: "Net flow", value: money(d.cashflow.income - d.cashflow.expenses, cur, whole) },
              ].map((s) => (
                <div key={s.label} className="min-w-0">
                  <dt className="hero-muted text-xs">{s.label}</dt>
                  <dd className="mt-1 text-[14px] font-semibold tabular-nums sm:text-[18px]">{s.value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="mt-4 h-36 sm:h-44">
            {d.series.length > 1 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={d.series} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
                  <XAxis dataKey="date" tickFormatter={(v) => fmtDate(v, { day: "numeric", month: "short" })} tick={{ fontSize: 11, fill: "#d3e2e0" }} minTickGap={48} axisLine={false} tickLine={false} />
                  <YAxis hide domain={["dataMin", "dataMax"]} />
                  <Tooltip formatter={(v) => money(Number(v), cur)} labelFormatter={(l) => fmtDate(String(l))} contentStyle={TIP} />
                  <Area isAnimationActive={false} type="monotone" dataKey="net_worth" name="Net worth" stroke="#2dc8c5" strokeWidth={2} fill="#2dc8c5" fillOpacity={0.13} />
                </AreaChart>
              </ResponsiveContainer>
            ) : <p className="hero-muted pt-12 text-center text-sm">Not enough history yet.</p>}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="hero-pills">
              {PERIODS.map((p) => <button key={p.value} aria-pressed={period === p.value} onClick={() => setPeriod(p.value)} className={cx("hero-pill", period === p.value && "hero-pill-on")}>{p.label}</button>)}
            </div>
            <div className="flex items-center gap-2 max-md:hidden">
              <Link to="/settings/import" className="hero-btn">Import</Link>
              <button className="hero-btn" onClick={() => setModal("transfer")}>Transfer</button>
              <button className="hero-btn hero-btn-main" onClick={() => setModal("txn")}><Icon name="plus" className="h-4 w-4" />Add</button>
            </div>
          </div>
        </div>
      </Hero>

      <RatesNotice />

      <div className={cx("grid gap-4", tidy ? "md:grid-cols-3" : "md:grid-cols-2")}>
        <SafeToSpend />
        <Tile to="/budgets" label="Budget left" value={!b ? undefined : b.budgeted_spending > 0 ? money(Math.max(0, b.budgeted_spending - b.actual_spending), cur, whole) : "Not set"}
          bad={!!b && b.budgeted_spending > 0 && b.actual_spending > b.budgeted_spending}
          note={!b ? "" : b.budgeted_spending <= 0 ? "Set a budget for this month" : b.actual_spending > b.budgeted_spending
            ? `${money(b.actual_spending - b.budgeted_spending, cur, whole)} over your ${money(b.budgeted_spending, cur, whole)} budget`
            : `${money(b.actual_spending, cur, whole)} of ${money(b.budgeted_spending, cur, whole)} spent in ${monthLabel(currentMonth()).split(" ")[0]}`}>
          {b && b.budgeted_spending > 0 && <div className="mt-3"><Progress value={b.actual_spending} max={b.budgeted_spending} /></div>}
        </Tile>
        {tidy > 0 && <TidyUp />}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Spending" sub={period === "all" ? "All time" : `Last ${period === "365d" ? "year" : `${parseInt(period)} days`}`} to="/reports" link="Reports">
          <dl className="mb-5 grid grid-cols-2 gap-4">
            <div><dt className="eyebrow">Spent</dt><dd className="stat mt-1">{money(d.cashflow.expenses, cur, whole)}</dd></div>
            <div><dt className="eyebrow">Income</dt><dd className="stat mt-1">{money(d.cashflow.income, cur, whole)}</dd></div>
          </dl>
          {spendTotal > 0 ? (
            <div className="flex flex-col items-center gap-6 sm:flex-row">
              <div className="h-36 w-36 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie isAnimationActive={false} data={slices} dataKey="amount" nameKey="name" innerRadius={48} outerRadius={70} paddingAngle={2} stroke="none">
                      {slices.map((c, i) => <Cell key={c.id} fill={slice(i)} />)}
                    </Pie>
                    <Tooltip formatter={(v) => money(Number(v), cur)} contentStyle={TIP} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="w-full min-w-0 flex-1 space-y-2.5 text-[14px]">
                {slices.map((c, i) => (
                  <li key={c.id} className="flex items-center gap-2.5">
                    <Dot color={slice(i)} /><span className="truncate">{c.name}</span>
                    <span className="muted ml-auto text-xs tabular-nums">{Math.round((c.amount / spendTotal) * 100)}%</span>
                    <span className="w-20 text-right font-semibold tabular-nums">{money(c.amount, cur, whole)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : <Empty>No spending in this period.</Empty>}
        </Panel>

        <Panel title="Accounts" to="/accounts" link="All accounts">
          <ul className="-my-3 divide-y divide-zinc-100">
            {accountList.map((a) => (
              <li key={a.id}>
                <Link to={`/accounts/${a.id}`} className="block hover:opacity-75">
                  <Row icon={TYPE_ICONS[a.accountable_type] ?? "accounts"} title={a.name} sub={a.subtype ? a.subtype.replace(/_/g, " ") : TYPE_LABELS[a.accountable_type] ?? a.accountable_type}>
                    {a.classification === "liability" ? "−" : ""}{money(a.balance, a.currency)}
                    {a.currency !== cur && <div className="muted mt-0.5 text-xs font-normal">≈ {money(a.balance_converted, cur)}</div>}
                  </Row>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Recent" to="/transactions" link="All activity" className="lg:col-span-2">
          <ul className="-my-3 divide-y divide-zinc-100">
            {d.recent.map((r) => (
              <li key={r.id}>
                <Row icon={r.is_transfer ? "swap" : categoryIconName(r.category_icon, r.category_name)} title={r.name}
                  sub={`${r.is_transfer ? "Transfer" : r.category_name ?? "Uncategorized"} · ${fmtDate(r.date, { day: "numeric", month: "short" })} · ${r.account_name}`}>
                  <span className={cx(!r.is_transfer && r.amount < 0 && "text-emerald-700")}>{r.amount < 0 ? "+" : "−"}{money(Math.abs(r.amount), r.currency)}</span>
                </Row>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
      {modal === "txn" && <TransactionModal onClose={() => setModal(null)} />}
      {modal === "transfer" && <TransferModal onClose={() => setModal(null)} />}
    </div>
  );
}
