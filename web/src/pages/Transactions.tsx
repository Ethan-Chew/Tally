import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type Entry } from "../api";
import { EntryList } from "../components/EntryList";
import { TransactionModal, TransferModal } from "../components/EntryForms";
import { Icon } from "../components/Icon";
import { PageHero } from "../components/PageHero";
import { ask } from "../components/Sheet";
import { BigMoney, Empty, LoadMore, Skeleton } from "../components/ui";
import { useAccounts, useAction, useCategories, useDaily, useEntries, useReview, useTags } from "../hooks";
import { cx, money } from "../lib";

const EMPTY = { q: "", account_id: "", category_id: "", tag_id: "", type: "", from: "", to: "" };

/** Where the money went lately: the last 30 days, day by day, against the 30 before. */
function ActivityHero({ onAdd, onTransfer }: { onAdd: () => void; onTransfer: () => void }) {
  const daily = useDaily(60);
  const review = useReview().data;
  if (!daily) return null;
  const cur = daily.currency, whole = { maximumFractionDigits: 0 };
  const sum = (list: typeof daily.days, k: "spent" | "income") => list.reduce((n, d) => n + d[k], 0);
  const before = daily.days.slice(0, 30), now = daily.days.slice(30);
  const spent = sum(now, "spent"), income = sum(now, "income"), prior = sum(before, "spent");
  const change = prior > 0 ? Math.round(((spent - prior) / prior) * 100) : null;
  return (
    <PageHero label="Spent in the last 30 days" value={<BigMoney value={spent} currency={cur} centsClass="hero-muted" />}
      chips={[change !== null && (change === 0 ? "Same as the 30 days before" : `${Math.abs(change)}% ${change > 0 ? "more" : "less"} than the 30 days before`)]}
      facts={[
        { label: "Income", value: money(income, cur, whole) },
        { label: income >= spent ? "Left over" : "Overspent", value: money(Math.abs(income - spent), cur, whole) },
        ...(review?.uncategorized ? [{ label: "No category", value: `${review.uncategorized} to sort`, to: "/review" }] : []),
      ]}
      actions={<div className="flex gap-2 max-md:hidden"><Link to="/settings/import" className="hero-btn">Import</Link><button className="hero-btn" onClick={onTransfer}>Transfer</button><button className="hero-btn hero-btn-main" onClick={onAdd}><Icon name="plus" className="h-4 w-4" />Add</button></div>} />
  );
}

export default function Transactions() {
  const accounts = useAccounts().data?.accounts ?? [];
  const categories = useCategories().data ?? [];
  const tags = useTags().data ?? [];

  // other pages (cash flow, reports) link here with filters in the URL
  const [params] = useSearchParams();
  const [f, setF] = useState(() => ({ ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, params.get(k) ?? ""]).filter(([, v]) => v)) } as typeof EMPTY));
  const [debouncedQ, setDebouncedQ] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Entry | "new" | null>(null);
  const [transfer, setTransfer] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(() => Object.keys(EMPTY).some((k) => k !== "q" && params.get(k)));

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(f.q), 250);
    return () => clearTimeout(t);
  }, [f.q]);
  useEffect(() => setSelected(new Set()), [debouncedQ, f.account_id, f.category_id, f.tag_id, f.type, f.from, f.to]);

  const list = useEntries({ ...f, q: debouncedQ }, 30);
  const bulkDelete = useAction(() => api("/api/entries/bulk-delete", { method: "POST", body: { ids: [...selected] } }), () => setSelected(new Set()));
  const bulkCategory = useAction((category_id: string) => api("/api/entries/bulk-update", { method: "POST", body: { ids: [...selected], category_id: category_id || null } }), () => setSelected(new Set()));

  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const filterCount = Object.entries(f).filter(([k, v]) => k !== "q" && v).length;
  const toggle = (id: string, on: boolean) => setSelected((s) => { const n = new Set(s); on ? n.add(id) : n.delete(id); return n; });

  return (
    <div className="page">
      <ActivityHero onAdd={() => setEditing("new")} onTransfer={() => setTransfer(true)} />

      <section className={cx("card overflow-hidden transition-opacity", list.isFetching && !list.isFetchingNextPage && "opacity-60")}>
        <div className="space-y-3 px-5 pb-2 pt-5 sm:px-6 sm:pt-6">
          <div className="flex flex-wrap gap-2">
            <div className="relative w-full sm:w-auto sm:flex-1">
              <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input className="input !pl-10" type="search" placeholder="Search transactions" aria-label="Search" value={f.q} onChange={(e) => set("q")(e.target.value)} />
            </div>
            <button className={cx("btn !h-10", f.category_id === "none" && "!bg-tint !text-accent")} aria-pressed={f.category_id === "none"} onClick={() => set("category_id")(f.category_id === "none" ? "" : "none")}>Needs review</button>
            <button className={cx("btn !h-10", filtersOpen && "!bg-tint !text-accent")} onClick={() => setFiltersOpen(!filtersOpen)} aria-expanded={filtersOpen}>
              <Icon name="filter" className="h-4 w-4" />Filter{filterCount > 0 && <span className="rounded-full bg-accent px-1.5 text-[11px] text-white">{filterCount}</span>}
            </button>
          </div>
          {filtersOpen && (
            <div className="reveal grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <select className="input" aria-label="Account" value={f.account_id} onChange={(e) => set("account_id")(e.target.value)}><option value="">All accounts</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
              <select className="input" aria-label="Category" value={f.category_id} onChange={(e) => set("category_id")(e.target.value)}><option value="">All categories</option><option value="none">Uncategorized</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              <select className="input" aria-label="Type" value={f.type} onChange={(e) => set("type")(e.target.value)}><option value="">Income & expenses</option><option value="expense">Expenses</option><option value="income">Income</option><option value="transfer">Transfers</option></select>
              <select className="input" aria-label="Tag" value={f.tag_id} onChange={(e) => set("tag_id")(e.target.value)}><option value="">All tags</option>{tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
              <input className="input" type="date" aria-label="From date" value={f.from} onChange={(e) => set("from")(e.target.value)} />
              <input className="input" type="date" aria-label="To date" value={f.to} onChange={(e) => set("to")(e.target.value)} />
              {filterCount > 0 && <button className="btn btn-ghost sm:col-span-2 lg:col-span-3" onClick={() => setF({ ...EMPTY, q: f.q })}>Clear filters</button>}
            </div>
          )}
          {(filterCount > 0 || debouncedQ) && list.loaded && (
            <p className="muted text-[13px] tabular-nums">{list.total.toLocaleString()} found{list.expense > 0 && <> · <span className="font-medium text-zinc-900">{money(list.expense, list.currency)}</span> spent</>}{list.income > 0 && <> · <span className="font-medium text-emerald-700">{money(list.income, list.currency)}</span> income</>}</p>
          )}
          {f.category_id === "none" && list.total > 0 && <Link to="/review" className="inline-block text-[13px] font-medium text-accent hover:underline">Go through them one by one</Link>}
          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-tint px-4 py-3 text-[13px]">
              <span className="font-medium text-accent">{selected.size} selected</span>
              <select className="input !w-auto" aria-label="Set category" value="" onChange={(e) => e.target.value !== "" && bulkCategory.mutate(e.target.value === "none" ? "" : e.target.value)}>
                <option value="">Set category…</option><option value="none">Uncategorized</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button className="btn btn-danger" disabled={bulkDelete.isPending} onClick={async () => { if (await ask({ title: `Delete ${selected.size} transaction${selected.size === 1 ? "" : "s"}?`, text: "Both sides of a transfer are deleted. This can't be undone." })) bulkDelete.mutate(); }}>Delete</button>
              <button className="btn btn-ghost" onClick={() => setSelected(new Set())}>Clear</button>
            </div>
          )}
        </div>

        {!list.loaded ? (
          <div className="space-y-4 p-6">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
        ) : list.rows.length === 0 ? (
          <Empty>{filterCount || f.q ? "No transactions match." : "No transactions yet."}</Empty>
        ) : (
          <>
            <EntryList entries={list.rows} selected={selected} onSelect={toggle} onEdit={setEditing} />
            <LoadMore onVisible={list.loadMore} loading={list.isFetchingNextPage} hasMore={list.hasMore} />
          </>
        )}
      </section>

      {editing && <TransactionModal entry={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
      {transfer && <TransferModal onClose={() => setTransfer(false)} />}
    </div>
  );
}
