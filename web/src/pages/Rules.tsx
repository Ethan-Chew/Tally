import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, type Rule, type RuleMatch } from "../api";
import { Amount } from "../components/EntryList";
import { Icon } from "../components/Icon";
import { CategoryPicker } from "../components/EntryForms";
import { PageHero } from "../components/PageHero";
import { ask, Chips, Heading, Lead, MainButton, Sheet } from "../components/Sheet";
import { Empty, ErrorNote, Field, PageSkeleton, Skeleton } from "../components/ui";
import { useAction, useCategories, useMerchants, useReview, useRules, useTags } from "../hooks";
import { cx, fmtDate } from "../lib";

export default function RulesPage() {
  const rules = useRules().data, categories = useCategories().data, merchants = useMerchants().data, tags = useTags().data;
  const waiting = useReview().data?.uncategorized;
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
    <div className="page">
      <PageHero back={{ to: "/settings", label: "Back to settings" }} title="Rules" facts={waiting ? [{ label: "No category", value: `${waiting} to sort`, to: "/review" }] : []}
        actions={<button className="hero-btn hero-btn-main" onClick={() => setEditing("new")}><Icon name="plus" className="h-4 w-4" />New rule</button>} />
      <p className="muted text-[13px]">Rules fill in blanks on imported and new transactions. They never change something already set. When two match, the one higher up wins.</p>
      <ErrorNote error={remove.error ?? order.error} />
      <section className="card overflow-hidden">
        {!rules.length ? <Empty>No rules yet.</Empty> : (
          <ul className="rows">
            {rules.map((r, i) => (
              <li key={r.id} className="py-3 sm:flex sm:items-center sm:gap-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-medium">“{r.text}”</div>
                  <div className={cx("mt-0.5 truncate text-xs", describe(r) ? "muted" : "text-amber-700")}>{describe(r) || "Does nothing: what it filled in was deleted"}</div>
                </div>
                <div className="mt-3 flex items-center gap-2 sm:mt-0">
                  <button className="btn" onClick={() => setApplying(r)}>Apply to past</button>
                  {i > 0 && <button className="icon-btn" title="Move up" aria-label={`Move ${r.text} up`} disabled={order.isPending} onClick={() => moveUp(i)}><Icon name="arrowUp" className="h-4 w-4" /></button>}
                  <button className="icon-btn" title="Edit" aria-label={`Edit ${r.text}`} onClick={() => setEditing(r)}><Icon name="edit" /></button>
                  <button className="icon-btn hover:!bg-red-50 hover:!text-red-600" title="Delete" aria-label={`Delete ${r.text}`} disabled={remove.isPending} onClick={async () => { if (await ask({ title: `Delete the rule for “${r.text}”?`, text: "Transactions it filled in stay as they are." })) remove.mutate(r.id); }}><Icon name="trash" /></button>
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
  return (
    <Sheet title={rule ? "Edit rule" : "New rule"} onClose={onClose} onSubmit={() => save.mutate()}
      hero={(
        <label className="block px-5 pt-5 text-center">
          <span className="hero-muted text-[13px]">When the description contains</span>
          <input className="amount-input mt-1 w-full bg-transparent text-center text-[32px] font-semibold tracking-tight outline-none" required minLength={2} maxLength={120} autoFocus={!rule} autoComplete="off" value={text} placeholder="e.g. GRAB" onChange={(e) => setText(e.target.value)} />
        </label>
      )}
      footer={<MainButton disabled={save.isPending || nothing}>{save.isPending ? "Saving…" : nothing ? "Choose what to fill in" : rule ? "Save changes" : "Add rule"}</MainButton>}>
      <CategoryPicker type={categories.find((c) => c.id === category)?.classification ?? "expense"} value={category} onChange={setCategory} />
      <Field label="Merchant"><input className="input" list="rule-merchants" maxLength={80} value={merchant} placeholder="Optional" autoComplete="off" onChange={(e) => setMerchant(e.target.value)} /></Field>
      <datalist id="rule-merchants">{merchants.map((m) => <option key={m.id} value={m.name} />)}</datalist>
      {tags.length > 0 && <div><Heading note="Optional">Tags</Heading><Chips label="Tags" options={tags} on={tagIds} onToggle={(t) => setTagIds(tagIds.includes(t) ? tagIds.filter((x) => x !== t) : [...tagIds, t])} /></div>}
      <ErrorNote error={save.error} />
    </Sheet>
  );
}

function ApplyModal({ rule, what, onClose }: { rule: Rule; what: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["rule-matches", rule.id], queryFn: () => api<{ total: number; rows: RuleMatch[] }>(`/api/rules/${rule.id}/matches`) });
  const apply = useAction(() => api(`/api/rules/${rule.id}/apply`, { method: "POST" }), onClose);
  const d = q.data;
  return (
    <Sheet title="Apply to past transactions" onClose={onClose}
      hero={<Lead label={`Containing “${rule.text}”`} note={d && d.total > 0 ? `Will be filled in with ${what}` : undefined}>{!d ? "Looking…" : d.total ? `${d.total} transaction${d.total === 1 ? "" : "s"}` : "Nothing to fill in"}</Lead>}
      footer={d && d.total > 0 ? <MainButton disabled={apply.isPending} onClick={() => apply.mutate()}>{apply.isPending ? "Filling in…" : `Fill in ${d.total}`}</MainButton> : <MainButton onClick={onClose}>Close</MainButton>}>
      {!d ? !q.error && <Skeleton className="h-32 w-full" /> : d.total > 0 ? (
        <div>
          <ul className="divide-y divide-zinc-100 rounded-2xl bg-surface px-4">
            {d.rows.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-4 py-3 text-[14px]">
                <div className="min-w-0"><div className="truncate font-medium">{r.name}</div><div className="muted mt-0.5 text-xs">{fmtDate(r.date)} · {r.account_name}</div></div>
                <Amount amount={r.amount} currency={r.currency} className="shrink-0 font-semibold" />
              </li>
            ))}
          </ul>
          {d.total > d.rows.length && <p className="muted mt-2 text-center text-xs">And {d.total - d.rows.length} more.</p>}
        </div>
      ) : <p className="muted text-center text-[14px]">Every past transaction containing “{rule.text}” already has what this rule fills in.</p>}
      <ErrorNote error={apply.error ?? q.error} />
    </Sheet>
  );
}
