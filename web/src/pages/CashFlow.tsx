import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ResponsiveContainer, Sankey, Tooltip } from "recharts";
import { api, qs } from "../api";
import { CatBadge, Empty, PageSkeleton, Pills, seriesColor, Stats } from "../components/ui";
import { ReportTabs } from "../components/PageTabs";
import { cx, fmtDate, money } from "../lib";
import { bounds, type Range } from "../ranges";

interface Node { id: string; name: string; color: string; icon: string | null; amount: number }
interface Totals { income: number; expenses: number; net: number; savings_rate: number | null }
interface Resp {
  currency: string; from: string; to: string; income: Node[]; expenses: Node[];
  totals: Totals; previous: Totals & { from: string; to: string };
}

const RANGES: { value: Range; label: string }[] = [
  { value: "month", label: "This month" }, { value: "last", label: "Last month" }, { value: "3m", label: "3M" },
  { value: "6m", label: "6M" }, { value: "ytd", label: "YTD" }, { value: "12m", label: "12M" },
];

const GREY = "var(--color-zinc-300)";
/** The kit's chart order, biggest first. */
const paint = (list: Node[]) => list.map((n, i) => ({ ...n, color: seriesColor(i) }));
const MAX_DESTINATIONS = 9;

/** Keep the diagram readable: the biggest spending categories, the rest folded into one "Other" node. */
function top(list: Node[], max: number): Node[] {
  if (list.length <= max) return list;
  const rest = list.slice(max - 1);
  return [...list.slice(0, max - 1), { id: "other", name: `Other (${rest.length})`, color: GREY, icon: null, amount: rest.reduce((s, n) => s + n.amount, 0) }];
}

/** Sources (income, plus savings drawn down if you spent more than you earned) -> Cash flow -> destinations (spending, plus what was saved). */
function build(d: Resp) {
  const sources = top(d.income, MAX_DESTINATIONS);
  const dests = top(d.expenses, MAX_DESTINATIONS);
  const { income, expenses, net } = d.totals;
  if (net < 0) sources.push({ id: "deficit", name: "From savings", color: GREY, icon: null, amount: -net });
  if (net > 0) dests.push({ id: "saved", name: "Saved", color: "var(--color-tint-strong)", icon: null, amount: net });
  const middle: Node = { id: "flow", name: "Cash flow", color: "var(--color-brand)", icon: null, amount: Math.max(income, expenses) };
  const nodes = [...sources, middle, ...dests];
  const mid = sources.length;
  const links = [
    ...sources.map((n, i) => ({ source: i, target: mid, value: n.amount, color: n.color })),
    ...dests.map((n, i) => ({ source: mid, target: mid + 1 + i, value: n.amount, color: n.color })),
  ];
  return { nodes, links, sources: sources.length };
}

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);

function Delta({ now, before, good }: { now: number; before: number; good: "up" | "down" }) {
  if (!before) return null;
  const change = (now - before) / Math.abs(before);
  if (Math.abs(change) < 0.005) return <span>no change</span>;
  const better = good === "up" ? change > 0 : change < 0;
  return <span className={cx("tabular-nums", better ? "text-emerald-700" : "text-red-600")}>{change > 0 ? "↑" : "↓"} {Math.abs(Math.round(change * 100))}% vs previous</span>;
}

export default function CashFlowPage() {
  const [range, setRange] = useState<Range>("3m");
  const [group, setGroup] = useState<"parent" | "category">("parent");
  const [view, setView] = useState<"flow" | "list">(() => (typeof window !== "undefined" && window.innerWidth < 640 ? "list" : "flow"));
  const { from, to } = useMemo(() => bounds(range), [range]);
  const q = useQuery({ queryKey: ["cashflow", from, to, group], queryFn: () => api<Resp>(`/api/cashflow${qs({ from, to, group })}`), placeholderData: (p) => p });
  const d = useMemo(() => q.data && { ...q.data, income: paint(q.data.income), expenses: paint(q.data.expenses) }, [q.data]);
  const graph = useMemo(() => (d ? build(d) : null), [d]);
  if (!d || !graph) return <PageSkeleton />;
  const cur = d.currency;
  const t = d.totals;
  const empty = !d.income.length && !d.expenses.length;
  // two-line labels need about 54px per node on the busier side, or neighbouring labels collide
  const height = Math.max(420, Math.max(graph.sources, graph.nodes.length - graph.sources - 1) * 54 + 24);

  const list = (title: string, nodes: Node[], total: number) => (
    <section>
      <div className="flex items-baseline justify-between border-b border-zinc-100 pb-2"><h3 className="eyebrow">{title}</h3><span className="text-[14px] font-semibold tabular-nums">{money(total, cur, { maximumFractionDigits: 0 })}</span></div>
      <ul className="divide-y divide-zinc-100">
        {nodes.map((n) => (
          <li key={n.id} className="py-3">
            <div className="flex items-center gap-3.5 text-[14px]">
              <CatBadge name={n.name} icon={n.icon} />
              <Link to={`/transactions${qs({ category_id: n.id === "uncategorized" ? undefined : n.id, from, to })}`} className="min-w-0 flex-1 truncate font-medium hover:underline">{n.name}</Link>
              <span className="muted text-xs tabular-nums">{total ? Math.round((n.amount / total) * 100) : 0}%</span>
              <span className="w-24 text-right font-semibold tabular-nums">{money(n.amount, cur, { maximumFractionDigits: 0 })}</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-100"><div className="h-full rounded-full" style={{ width: `${total ? (n.amount / total) * 100 : 0}%`, background: n.color }} /></div>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Reports</h1>
        </div>
        <div className="max-w-full overflow-x-auto"><Pills value={range} onChange={setRange} options={RANGES} /></div>
      </div>
      <ReportTabs />

      <Stats items={[
        { label: "Income", value: money(t.income, cur, { maximumFractionDigits: 0 }), note: <Delta now={t.income} before={d.previous.income} good="up" /> },
        { label: "Expenses", value: money(t.expenses, cur, { maximumFractionDigits: 0 }), note: <Delta now={t.expenses} before={d.previous.expenses} good="down" /> },
        { label: "Net", value: money(t.net, cur, { maximumFractionDigits: 0 }), note: <Delta now={t.net} before={d.previous.net} good="up" />, bad: t.net < 0 },
        { label: "Savings rate", value: pct(t.savings_rate), note: d.previous.savings_rate !== null ? `${pct(d.previous.savings_rate)} previously` : undefined },
      ]} />

      {empty ? <Empty>No income or spending in this period.</Empty> : (
        <section className="card overflow-hidden">
          <div className="card-head flex-wrap gap-3">
            <h2 className="section-title">Where it went<span className="muted ml-2 text-[13px] font-normal tracking-normal">{fmtDate(d.from)} – {fmtDate(d.to)}</span></h2>
            <div className="flex flex-wrap items-center gap-2">
              <Pills value={group} onChange={setGroup} options={[{ value: "parent", label: "Groups" }, { value: "category", label: "Categories" }]} />
              <Pills value={view} onChange={setView} options={[{ value: "flow", label: "Flow" }, { value: "list", label: "List" }]} />
            </div>
          </div>
          {view === "flow" ? (
            <div className="px-2 py-4 sm:px-4" style={{ height }}>
              <ResponsiveContainer width="100%" height="100%">
                <Sankey
                  data={{ nodes: graph.nodes, links: graph.links }}
                  nodePadding={30}
                  nodeWidth={10}
                  margin={{ top: 12, right: 150, bottom: 24, left: 150 }}
                  link={<FlowLink />}
                  node={<FlowNode sources={graph.sources} currency={cur} total={Math.max(t.income, t.expenses)} />}
                >
                  <Tooltip content={<FlowTip currency={cur} total={Math.max(t.income, t.expenses)} />} />
                </Sankey>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-8 px-5 pb-3 pt-4 sm:px-6 lg:grid-cols-2">
              {list("Income", d.income, t.income)}
              {list("Expenses", d.expenses, t.expenses)}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

// Recharts hands custom node/link renderers their geometry as props; amounts go through money() so privacy mode masks them.
function FlowLink(p: any) {
  const { sourceX, targetX, sourceY, targetY, sourceControlX, targetControlX, linkWidth, payload } = p;
  const color = payload?.color ?? GREY;
  return (
    <path
      d={`M${sourceX},${sourceY} C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`}
      fill="none" stroke={color} strokeOpacity={0.28} strokeWidth={Math.max(1, linkWidth)}
    />
  );
}

function FlowNode({ x, y, width, height, index, payload, sources, currency, total }: any) {
  const left = index < sources;
  const middle = index === sources;
  const n = payload as Node;
  const label = money(n.amount, currency, { maximumFractionDigits: 0 });
  const cx = left ? x - 8 : x + width + 8;
  return (
    <g>
      <rect x={x} y={y} width={width} height={Math.max(1, height)} rx={3} fill={n.color} />
      {!middle && (
        <text x={cx} y={y + height / 2} textAnchor={left ? "end" : "start"} dominantBaseline="middle" fontSize={12} fill="currentColor">
          <tspan fontWeight={600}>{n.name}</tspan>
          <tspan x={cx} dy={14} fill="var(--chart-axis)">{label}{total ? ` · ${Math.round((n.amount / total) * 100)}%` : ""}</tspan>
        </text>
      )}
    </g>
  );
}

function FlowTip({ active, payload, currency, total }: any) {
  const p = active ? payload?.[0]?.payload : null;
  if (!p) return null;
  // a link carries source/target, a node carries its own name
  const name = p.source && p.target ? `${p.source.name} → ${p.target.name}` : p.name;
  const value = p.value ?? p.amount ?? 0;
  return (
    <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs">
      <div className="font-medium">{name}</div>
      <div className="muted mt-0.5 tabular-nums">{money(value, currency)}{total ? ` · ${Math.round((value / total) * 100)}% of flow` : ""}</div>
    </div>
  );
}
