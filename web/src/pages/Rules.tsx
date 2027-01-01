import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, type Rule, type RuleMatch } from "../api";
import { Amount } from "../components/EntryList";
import { Icon } from "../components/Icon";
import { Empty, ErrorNote, Field, Modal, PageSkeleton, Skeleton } from "../components/ui";
import { useAction, useCategories, useMerchants, useRules, useTags } from "../hooks";
import { cx, fmtDate } from "../lib";

export default function RulesPage() {
  const rules = useRules().data, categories = useCategories().data, merchants = useMerchants().data, tags = useTags().data;
  const [editing, setEditing] = useState<Rule | "new" | null>(null);
  const [applying, setApplying] = useState<Rule | null>(null);
  const remove = useAction((id: string) => api(`/api/rules/${id}`, { method: "DELETE" }));
  const order = useAction((ids: string[]) => api("/api/rules/order", { method: "POST", body: { ids } }));
  if (!rules || !categories || !merchants || !tags) return <PageSkeleton />;

  const describe = (r: Rule) => [
    categories.find((c) => c.id === r.category_id)?.name,
    merchants.find((m) => m.id === r.merchant_id)?.name,
    ...r.tag_ids.map((id) => `#${tags.find((t) => t.id === id)?.name}`),
  ].filter(Boolean).join(" · ");
  const moveUp = (i: number) => { const ids = rules.map((r) => r.id); [ids[i - 1], ids[i]] = [ids[i]!, ids[i - 1]!]; order.mutate(ids); };

  return (
    <div className="max-w-2xl space-y-8 sm:space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3"><Link to="/settings" className="icon-btn" aria-label="Back to settings"><Icon name="chevronLeft" /></Link><h1 className="page-title">Rules</h1></div>
        <button className="btn btn-primary" onClick={() => setEditing("new")}><Icon name="plus" className="h-4 w-4" />New rule</button>
      </div>
      <p className="muted text-[13px]">Rules fill in blanks on imported and new transactions. They never change something already set. When two match, the one higher up wins.</p>
      <ErrorNote error={remove.error ?? order.error} />
      <section className="card overflow-hidden">
        {!rules.length ? <Empty>No rules yet.</Empty> : (
          <ul className="divide-y divide-zinc-100">
            {rules.map((r, i) => (
              <li key={r.id} className="px-5 py-4 sm:flex sm:items-center sm:gap-3 sm:px-7">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-medium">“{r.text}”</div>
                  <div className={cx("mt-0.5 truncate text-xs", describe(r) ? "muted" : "text-amber-700")}>{describe(r) || "Does nothing: what it filled in was deleted"}</div>
                </div>
                <div className="mt-3 flex items-center gap-2 sm:mt-0">
                  <button className="btn" onClick={() => setApplying(r)}>Apply to past</button>
                  {i > 0 && <button className="icon-btn" title="Move up" aria-label={`Move ${r.text} up`} disabled={order.isPending} onClick={() => moveUp(i)}><Icon name="arrowUp" className="h-4 w-4" /></button>}
                  <button className="icon-btn" title="Edit" aria-label={`Edit ${r.text}`} onClick={() => setEditing(r)}><Icon name="edit" /></button>
                  <button className="icon-btn !bg-red-50 !text-red-600 hover:!bg-red-100" title="Delete" aria-label={`Delete ${r.text}`} disabled={remove.isPending} onClick={() => confirm(`Delete the rule for "${r.text}"? Transactions it filled in stay as they are.`) && remove.mutate(r.id)}><Icon name="trash" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {editing && <RuleModal rule={editing === "new" ? undefined : editing} merchantName={editing === "new" ? "" : merchants.find((m) => m.id === editing.merchant_id)?.name ?? ""} onClose={() => setEditing(null)} />}
      {applying && <ApplyModal rule={applying} what={describe(applying)} onClose={() => setApplying(null)} />}
    </div>
  );
}

function RuleModal({ rule, merchantName, onClose }: { rule?: Rule; merchantName: string; onClose: () => void }) {
  const categories = useCategories().data ?? [], merchants = useMerchants().data ?? [], tags = useTags().data ?? [];
  const [text, setText] = useState(rule?.text ?? "");
  const [category, setCategory] = useState(rule?.category_id ?? "");
  const [merchant, setMerchant] = useState(merchantName);
  const [tagIds, setTagIds] = useState(rule?.tag_ids ?? []);
  const save = useAction(() => api(rule ? `/api/rules/${rule.id}` : "/api/rules", { method: rule ? "PUT" : "POST", body: { text, category_id: category || null, merchant_name: merchant.trim() || null, tag_ids: tagIds } }), onClose);
  const nothing = !category && !merchant.trim() && !tagIds.length;
  const kind = (k: string) => categories.filter((c) => c.classification === k).map((c) => <option key={c.id} value={c.id}>{c.name}</option>);
  return (
    <Modal title={rule ? "Edit rule" : "New rule"} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
        <Field label="When the description contains"><input className="input" required minLength={2} maxLength={120} autoFocus value={text} placeholder="GRAB" onChange={(e) => setText(e.target.value)} /></Field>
        <Field label="Category"><select className="input" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Don't set</option><optgroup label="Expense">{kind("expense")}</optgroup><optgroup label="Income">{kind("income")}</optgroup></select></Field>
        <Field label="Merchant"><input className="input" list="rule-merchants" maxLength={80} value={merchant} placeholder="Don't set" autoComplete="off" onChange={(e) => setMerchant(e.target.value)} /></Field>
        <datalist id="rule-merchants">{merchants.map((m) => <option key={m.id} value={m.name} />)}</datalist>
        {tags.length > 0 && (
          <div>
            <span className="label">Tags</span>
            <div className="flex flex-wrap gap-1.5">
              {tags.map((t) => { const on = tagIds.includes(t.id); return <button type="button" key={t.id} aria-pressed={on} onClick={() => setTagIds(on ? tagIds.filter((x) => x !== t.id) : [...tagIds, t.id])} className={cx("pill border", on ? "text-white" : "muted border-zinc-200")} style={on ? { background: t.color, borderColor: t.color } : undefined}>{t.name}</button>; })}
            </div>
          </div>
        )}
        <ErrorNote error={save.error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={save.isPending || nothing}>Save</button></div>
      </form>
    </Modal>
  );
}

function ApplyModal({ rule, what, onClose }: { rule: Rule; what: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["rule-matches", rule.id], queryFn: () => api<{ total: number; rows: RuleMatch[] }>(`/api/rules/${rule.id}/matches`) });
  const apply = useAction(() => api(`/api/rules/${rule.id}/apply`, { method: "POST" }), onClose);
  const d = q.data;
  return (
    <Modal title="Apply to past transactions" onClose={onClose}>
      {!d ? <Skeleton className="h-32 w-full" /> : (
        <div className="space-y-4">
          <p className="text-[13px]">{d.total ? `${d.total} past transaction${d.total === 1 ? "" : "s"} containing “${rule.text}” ${d.total === 1 ? "has" : "have"} a blank to fill in: ${what}.` : `No past transaction containing “${rule.text}” has a blank to fill in.`}</p>
          {d.total > 0 && (
            <ul className="max-h-72 divide-y divide-zinc-100 overflow-y-auto">
              {d.rows.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-4 py-2.5 text-[13px]">
                  <div className="min-w-0"><div className="truncate font-medium">{r.name}</div><div className="muted text-xs">{fmtDate(r.date)} · {r.account_name}</div></div>
                  <Amount amount={r.amount} currency={r.currency} className="shrink-0" />
                </li>
              ))}
            </ul>
          )}
          {d.total > d.rows.length && <p className="muted text-xs">And {d.total - d.rows.length} more.</p>}
          <ErrorNote error={apply.error} />
          <div className="flex justify-end gap-2"><button className="btn" onClick={onClose}>{d.total ? "Cancel" : "Close"}</button>{d.total > 0 && <button className="btn btn-primary" disabled={apply.isPending} onClick={() => apply.mutate()}>Fill in {d.total}</button>}</div>
        </div>
      )}
      <ErrorNote error={q.error} />
    </Modal>
  );
}
