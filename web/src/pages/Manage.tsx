import { useState } from "react";
import { api, type Category, type Named } from "../api";
import { Icon } from "../components/Icon";
import { HeroPills, PageHero } from "../components/PageHero";
import { ask, Heading, Lead, Line, Lines, MainButton, Sheet } from "../components/Sheet";
import { CatBadge, Dot, Empty, ErrorNote, Pills, Spinner } from "../components/ui";
import { useAction, useCategories, useCategoryColors, useMerchants, useReview, useTags } from "../hooks";

type Kind = "categories" | "merchants" | "tags";
const PALETTE = ["#eb5429", "#e99537", "#4da568", "#61c9ea", "#6471eb", "#805dee", "#df4e92", "#c92d58", "#db5a54", "#737373"];

type Draft = { id?: string; name: string; color: string; icon?: string; classification?: "expense" | "income"; in_budget?: boolean };

export default function Manage() {
  const [kind, setKind] = useState<Kind>("categories");
  const cats = useCategories(), merchants = useMerchants(), tags = useTags();
  const colors = useCategoryColors();
  const waiting = useReview().data?.uncategorized;
  const [editing, setEditing] = useState<Draft | null>(null);

  const rows: (Named | Category)[] | undefined = { categories: cats.data, merchants: merchants.data, tags: tags.data }[kind];
  const remove = useAction((id: string) => api(`/api/${kind}/${id}`, { method: "DELETE" }));
  const singular = { categories: "category", merchants: "merchant", tags: "tag" }[kind];

  return (
    <div className="page">
      <PageHero back={{ to: "/settings", label: "Back to settings" }} title="Categories"
        facts={waiting ? [{ label: "No category", value: `${waiting} to sort`, to: "/review" }] : []}
        controls={<HeroPills value={kind} onChange={setKind} options={[{ value: "categories", label: "Categories" }, { value: "merchants", label: "Merchants" }, { value: "tags", label: "Tags" }]} />}
        actions={<button className="hero-btn hero-btn-main" onClick={() => setEditing({ name: "", color: PALETTE[kind === "tags" ? 4 : 1]!, classification: "expense" })}><Icon name="plus" className="h-4 w-4" />New {singular}</button>} />
      <ErrorNote error={remove.error} />
      <section className="card overflow-hidden">
        {!rows ? <Spinner /> : rows.length === 0 ? <Empty>Nothing here yet.</Empty> : (
          <ul className="rows">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center gap-3 py-3">
                {"lucide_icon" in r ? <CatBadge name={r.name} icon={r.lucide_icon} color={colors.get(r.id) ?? r.color} /> : <Dot color={r.color} />}
                <span className="min-w-0 truncate text-[14px] font-medium">{r.name}</span>
                {"classification" in r && <span className="pill hidden bg-soft text-zinc-600 sm:inline-block">{r.classification}</span>}
                {"in_budget" in r && !r.in_budget && <span className="pill shrink-0 bg-soft text-zinc-600">not in budget</span>}
                <span className="muted ml-auto shrink-0 text-xs tabular-nums">{r.usage}</span>
                <button className="icon-btn shrink-0" aria-label={`Edit ${r.name}`} title="Edit" onClick={() => setEditing({ id: r.id, name: r.name, color: r.color, icon: "lucide_icon" in r ? r.lucide_icon : undefined, classification: "classification" in r ? r.classification : undefined, in_budget: "in_budget" in r ? r.in_budget : undefined })}><Icon name="edit" /></button>
                <button className="icon-btn shrink-0 hover:!bg-red-50 hover:!text-red-600" aria-label={`Delete ${r.name}`} title="Delete" disabled={remove.isPending} onClick={async () => { if (await ask({ title: `Delete “${r.name}”?`, text: r.usage ? `${r.usage} transaction${r.usage === 1 ? "" : "s"} will lose this ${singular}. Nothing else about ${r.usage === 1 ? "it" : "them"} changes.` : "Nothing uses it." })) remove.mutate(r.id); }}><Icon name="trash" /></button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {editing && <EditModal kind={kind} singular={singular} initial={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function EditModal({ kind, singular, initial, onClose }: { kind: Kind; singular: string; initial: Draft; onClose: () => void }) {
  const [name, setName] = useState(initial.name);
  const [color, setColor] = useState(initial.color);
  const [classification, setClassification] = useState(initial.classification ?? "expense");
  const [inBudget, setInBudget] = useState(initial.in_budget ?? true);
  const save = useAction(() => {
    const body = kind === "categories" ? { name, color, classification, in_budget: inBudget } : { name, color };
    return initial.id ? api(`/api/${kind}/${initial.id}`, { method: "PATCH", body }) : api(`/api/${kind}`, { method: "POST", body });
  }, onClose);
  const shown = name.trim() || `New ${singular}`;
  return (
    <Sheet title={`${initial.id ? "Edit" : "New"} ${singular}`} onClose={onClose} onSubmit={() => save.mutate()}
      hero={<Lead icon={kind === "categories" ? <span className="block scale-150 py-1.5"><CatBadge name={name} icon={initial.icon} color={color} /></span> : <span className="block h-10 w-10 rounded-full" style={{ background: color }} />}>{shown}</Lead>}
      footer={<MainButton disabled={save.isPending}>{save.isPending ? "Saving…" : initial.id ? "Save changes" : `Add ${singular}`}</MainButton>}>
      <input className="input !h-12 !rounded-2xl !px-4 !text-[15px]" required autoFocus={!initial.id} aria-label="Name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
      <div role="group" aria-label="Color">
        <Heading>Color</Heading>
        <div className="grid grid-cols-6 justify-items-center gap-y-2.5 rounded-2xl bg-surface p-3">
          {PALETTE.map((c) => (
            <button type="button" key={c} aria-label={c} aria-pressed={color === c} onClick={() => setColor(c)} className="h-9 w-9 rounded-full transition hover:scale-110" style={{ background: c, boxShadow: color === c ? "0 0 0 3px var(--color-surface), 0 0 0 5px var(--color-accent)" : undefined }} />
          ))}
          <label title="Any other color" className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-soft text-zinc-600 focus-within:ring-2 focus-within:ring-accent" style={PALETTE.includes(color) ? undefined : { background: color, color: "#f5f4ef", boxShadow: "0 0 0 3px var(--color-surface), 0 0 0 5px var(--color-accent)" }}>
            <Icon name="plus" className="h-4 w-4" />
            <input type="color" aria-label="Custom color" value={color} onChange={(e) => setColor(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
          </label>
        </div>
      </div>
      {kind === "categories" && (
        <Lines>
          <Line label="Used for"><Pills value={classification} onChange={setClassification} options={[{ value: "expense", label: "Expenses" }, { value: "income", label: "Income" }]} /></Line>
          <label className="block cursor-pointer"><Line label="Include in budget" note="If off, it still shows in transactions, reports and charts."><input type="checkbox" checked={inBudget} onChange={(e) => setInBudget(e.target.checked)} /></Line></label>
        </Lines>
      )}
      <ErrorNote error={save.error} />
    </Sheet>
  );
}
