import { useState, type FormEvent } from "react";
import { api, type Category, type Named } from "../api";
import { Icon } from "../components/Icon";
import { BackTitle, CatBadge, Dot, Empty, ErrorNote, Field, Modal, Pills, Spinner } from "../components/ui";
import { useAction, useCategories, useMerchants, useTags } from "../hooks";

type Kind = "categories" | "merchants" | "tags";
const PALETTE = ["#eb5429", "#e99537", "#4da568", "#61c9ea", "#6471eb", "#805dee", "#df4e92", "#c92d58", "#db5a54", "#737373"];

export default function Manage() {
  const [kind, setKind] = useState<Kind>("categories");
  const cats = useCategories(), merchants = useMerchants(), tags = useTags();
  const [editing, setEditing] = useState<{ id?: string; name: string; color: string; classification?: "expense" | "income"; in_budget?: boolean } | null>(null);

  const rows: (Named | Category)[] | undefined = { categories: cats.data, merchants: merchants.data, tags: tags.data }[kind];
  const remove = useAction((id: string) => api(`/api/${kind}/${id}`, { method: "DELETE" }));
  const singular = { categories: "category", merchants: "merchant", tags: "tag" }[kind];

  return (
    <div className="page">
      <div className="page-head">
        <BackTitle to="/settings" back="Back to settings">Categories</BackTitle>
        <button className="btn btn-primary" onClick={() => setEditing({ name: "", color: PALETTE[kind === "tags" ? 4 : 1]!, classification: "expense" })}><Icon name="plus" className="h-4 w-4" />New {singular}</button>
      </div>
      <div><Pills value={kind} onChange={setKind} options={[{ value: "categories", label: "Categories" }, { value: "merchants", label: "Merchants" }, { value: "tags", label: "Tags" }]} /></div>
      <ErrorNote error={remove.error} />
      <section className="card overflow-hidden">
        {!rows ? <Spinner /> : rows.length === 0 ? <Empty>Nothing here yet.</Empty> : (
          <ul className="rows">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-3">
                {"lucide_icon" in r && <CatBadge name={r.name} icon={r.lucide_icon} />}
                <Dot color={r.color} />
                <span className="min-w-0 truncate text-[14px] font-medium">{r.name}</span>
                {"classification" in r && <span className="pill hidden bg-soft text-zinc-600 sm:inline-block">{r.classification}</span>}
                {"in_budget" in r && !r.in_budget && <span className="pill shrink-0 bg-soft text-zinc-600">not in budget</span>}
                <span className="muted ml-auto shrink-0 text-xs tabular-nums">{r.usage}</span>
                <button className="icon-btn shrink-0" aria-label={`Edit ${r.name}`} title="Edit" onClick={() => setEditing({ id: r.id, name: r.name, color: r.color, classification: "classification" in r ? r.classification : undefined, in_budget: "in_budget" in r ? r.in_budget : undefined })}><Icon name="edit" /></button>
                <button className="icon-btn shrink-0 hover:!bg-red-50 hover:!text-red-600" aria-label={`Delete ${r.name}`} title="Delete" disabled={remove.isPending} onClick={() => confirm(`Delete "${r.name}"? ${r.usage ? `It's used by ${r.usage} item(s); they'll simply lose this ${singular}.` : ""}`) && remove.mutate(r.id)}><Icon name="trash" /></button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {editing && <EditModal kind={kind} singular={singular} initial={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function EditModal({ kind, singular, initial, onClose }: { kind: Kind; singular: string; initial: { id?: string; name: string; color: string; classification?: "expense" | "income"; in_budget?: boolean }; onClose: () => void }) {
  const [name, setName] = useState(initial.name);
  const [color, setColor] = useState(initial.color);
  const [classification, setClassification] = useState(initial.classification ?? "expense");
  const [inBudget, setInBudget] = useState(initial.in_budget ?? true);
  const save = useAction(() => {
    const body = kind === "categories" ? { name, color, classification, in_budget: inBudget } : { name, color };
    return initial.id ? api(`/api/${kind}/${initial.id}`, { method: "PATCH", body }) : api(`/api/${kind}`, { method: "POST", body });
  }, onClose);
  const submit = (e: FormEvent) => { e.preventDefault(); save.mutate(); };
  return (
    <Modal title={`${initial.id ? "Edit" : "New"} ${singular}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Name"><input className="input" required autoFocus value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {kind === "categories" && (
          <Field label="Kind">
            <select className="input" value={classification} onChange={(e) => setClassification(e.target.value as "expense" | "income")}><option value="expense">Expense</option><option value="income">Income</option></select>
          </Field>
        )}
        <div>
          <span className="label">Color</span>
          <div className="flex flex-wrap items-center gap-2">
            {PALETTE.map((c) => (
              <button type="button" key={c} aria-label={c} onClick={() => setColor(c)} className="h-7 w-7 rounded-full" style={{ background: c, boxShadow: color === c ? `0 0 0 2px ${c}` : undefined, outline: color === c ? "2px solid white" : undefined, outlineOffset: -4 }} />
            ))}
            <input type="color" aria-label="Custom color" value={color} onChange={(e) => setColor(e.target.value)} className="h-7 w-9 cursor-pointer rounded border-0 bg-transparent p-0" />
          </div>
        </div>
        {kind === "categories" && (
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" className="mt-0.5" checked={inBudget} onChange={(e) => setInBudget(e.target.checked)} />
            <span>Include in budget <span className="muted block text-xs">If off, it still shows in transactions, reports and charts.</span></span>
          </label>
        )}
        <ErrorNote error={save.error} />
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={save.isPending}>Save</button></div>
      </form>
    </Modal>
  );
}
