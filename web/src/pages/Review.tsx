import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Link } from "react-router-dom";
import { api, type Category, type Review as Data, type ReviewEntry, type ReviewItem } from "../api";
import { Amount } from "../components/EntryList";
import { Icon } from "../components/Icon";
import { PageHero } from "../components/PageHero";
import { ask } from "../components/Sheet";
import { CatBadge, ErrorNote, PageSkeleton } from "../components/ui";
import { useAction, useCategories, useReview } from "../hooks";
import { cx, fmtDate } from "../lib";

const SWIPE = 90; // pixels before letting go counts as an answer

export default function ReviewPage() {
  const { data } = useReview();
  const categories = useCategories().data;
  if (!data || !categories) return <PageSkeleton />;
  return (
    <div className="page mx-auto max-w-lg">
      <Queue data={data} categories={categories} />
    </div>
  );
}

type Done = { text: string; undo: () => Promise<unknown>; rule?: { text: string; category: Category } };

function Queue({ data, categories }: { data: Data; categories: Category[] }) {
  const [skipped, setSkipped] = useState<Set<string>>(new Set()); // for this visit only
  const [done, setDone] = useState<Done | null>(null);
  const answer = useAction((v: { run: () => Promise<unknown>; done: Done | null }) => v.run().then(() => v.done), setDone);
  const undo = useAction((d: Done) => d.undo(), () => setDone(null));
  const left = data.items.filter((i) => !skipped.has(i.key));
  const item = left[0];
  const total = data.uncategorized + data.duplicates - skipped.size;
  const busy = answer.isPending || undo.isPending;

  const settle = (key: string, settled: boolean) => api("/api/review/settled", { method: "PUT", body: { key, settled } });
  const setCategory = (id: string, category_id: string | null) => api("/api/entries/bulk-update", { method: "POST", body: { ids: [id], category_id } });

  const choose = (i: ReviewItem & { type: "category" }, category: Category) => {
    answer.mutate({
      run: () => setCategory(i.entry.id, category.id),
      done: { text: `${i.entry.name}: ${category.name}`, undo: () => setCategory(i.entry.id, null), rule: i.by_rule ? undefined : { text: i.rule_text, category } },
    });
  };
  const keep = (i: ReviewItem) => answer.mutate({ run: () => settle(i.key, true), done: { text: i.type === "duplicate" ? `${i.entry.name}: kept both` : `${i.entry.name}: left as it is`, undo: () => settle(i.key, false) } });
  const remove = async (e: ReviewEntry) => {
    if (await ask({ title: `Delete “${e.name}”?`, text: `From ${fmtDate(e.date)}. This can't be undone.` })) answer.mutate({ run: () => api(`/api/entries/${e.id}`, { method: "DELETE" }), done: null });
  };

  const suggested = item?.type === "category" ? categories.find((c) => c.id === item.suggested_id) : undefined;
  const accept = !item ? undefined : item.type === "duplicate" ? () => keep(item) : suggested ? () => choose(item, suggested) : undefined;
  const skip = item ? () => { setSkipped((s) => new Set(s).add(item.key)); setDone(null); } : undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, select, textarea, [role=dialog]")) return;
      if (e.key === "ArrowRight" && accept) { e.preventDefault(); accept(); }
      if (e.key === "ArrowLeft" && skip) { e.preventDefault(); skip(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <>
      <PageHero back={{ to: "/transactions", label: "Back to activity" }} label="Left to review" value={String(total)}
        facts={[{ label: "No category", value: String(data.uncategorized) }, { label: "Possible duplicates", value: String(data.duplicates) }]} />
      {item ? (
        <>
          <SwipeCard key={item.key} onRight={accept} onLeft={skip} disabled={busy} right={item.type === "duplicate" ? "Keep both" : suggested?.name}>
            {item.type === "duplicate" ? (
              <>
                <h2 className="section-title">Is this a duplicate?</h2>
                <div className="mt-5 divide-y divide-zinc-100">
                  {[item.other, item.entry].map((e) => (
                    <div key={e.id} className="flex items-center gap-4 py-4">
                      <Details e={e} />
                      <button className="btn btn-danger shrink-0" disabled={busy} onClick={() => remove(e)}>Delete</button>
                    </div>
                  ))}
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <button className="btn !h-11" disabled={busy} onClick={skip}>Skip</button>
                  <button className="btn btn-primary !h-11" disabled={busy} onClick={accept}>Keep both</button>
                </div>
              </>
            ) : (
              <>
                <Details e={item.entry} large />
                <div className="mt-6 space-y-3">
                  {suggested && (
                    <button className="flex w-full items-center gap-3 rounded-xl bg-tint px-4 py-3 text-left transition hover:bg-tint-strong disabled:opacity-50" disabled={busy} onClick={accept}>
                      <CatBadge name={suggested.name} icon={suggested.lucide_icon} />
                      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-accent">{suggested.name}</span>
                      <span className="muted shrink-0 text-xs">{item.by_rule ? "From a rule" : "Like past ones"}</span>
                    </button>
                  )}
                  <CategorySelect categories={categories} expense={item.entry.amount > 0} disabled={busy} label={suggested ? "Something else…" : "Choose a category…"} onPick={(c) => choose(item, c)} />
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <button className="btn !h-11" disabled={busy} onClick={skip}>Skip</button>
                  <button className="btn !h-11" disabled={busy} onClick={() => keep(item)}>Leave it</button>
                </div>
              </>
            )}
          </SwipeCard>
          <p className="muted text-center text-xs"><span className="md:hidden">{accept ? "Swipe right to accept, left to skip" : "Swipe left to skip"}</span><span className="hidden md:inline">{accept ? "→ accepts, ← skips" : "← skips"}</span></p>
        </>
      ) : (
        <section className="card px-6 py-14 text-center">
          <h2 className="section-title">{skipped.size ? "That's the rest of them" : "All tidy"}</h2>
          <p className="muted mt-2 text-[13px]">{skipped.size ? `${skipped.size} skipped for now.` : "Every transaction has a category and nothing looks doubled."}</p>
          <div className="mt-5">{skipped.size ? <button className="btn" onClick={() => setSkipped(new Set())}>Go through the skipped ones</button> : <Link className="btn" to="/transactions">Transactions</Link>}</div>
        </section>
      )}

      <ErrorNote error={answer.error ?? undo.error} />
      {done && (
        <section className="card space-y-4 p-5" aria-live="polite">
          <div className="flex items-center justify-between gap-4 text-[13px]">
            <span className="min-w-0 truncate">{done.text}</span>
            <button className="btn shrink-0" disabled={busy} onClick={() => undo.mutate(done)}>Undo</button>
          </div>
          {done.rule && <RuleOffer key={done.text} {...done.rule} />}
        </section>
      )}
    </>
  );
}

function Details({ e, large }: { e: ReviewEntry; large?: boolean }) {
  return (
    <div className={cx("min-w-0 flex-1", large && "text-center")}>
      {large && <Amount amount={e.amount} currency={e.currency} className="text-[32px] font-semibold tracking-tight" />}
      <div className={cx("font-medium", large ? "mt-2 break-words text-[16px]" : "truncate text-[14px]")}>{e.name}</div>
      <div className="muted mt-1 text-xs">{fmtDate(e.date)} · {e.account_name}{!large && e.category_name ? ` · ${e.category_name}` : ""}</div>
      {!large && <Amount amount={e.amount} currency={e.currency} className="mt-1 block text-[13px] font-semibold" />}
    </div>
  );
}

function CategorySelect({ categories, expense, label, disabled, onPick }: { categories: Category[]; expense: boolean; label: string; disabled: boolean; onPick: (c: Category) => void }) {
  const same = categories.filter((c) => (c.classification === "expense") === expense), other = categories.filter((c) => (c.classification === "expense") !== expense);
  const option = (c: Category) => <option key={c.id} value={c.id}>{c.name}</option>;
  return (
    <select className="input !h-11 !rounded-xl !text-[14px]" aria-label="Category" value="" disabled={disabled} onChange={(e) => { const c = categories.find((x) => x.id === e.target.value); if (c) onPick(c); }}>
      <option value="">{label}</option>
      {same.map(option)}
      {other.length > 0 && <optgroup label={expense ? "Income categories" : "Expense categories"}>{other.map(option)}</optgroup>}
    </select>
  );
}

/** After a category was picked: turn the choice into a rule, then offer to fill in the past ones it matches. */
function RuleOffer({ text: initial, category }: { text: string; category: Category }) {
  const [text, setText] = useState(initial);
  const [made, setMade] = useState<{ id: string; matches: number } | null>(null);
  const [filled, setFilled] = useState<number | null>(null);
  const create = useAction(() => api<{ id: string; matches: number }>("/api/rules", { method: "POST", body: { text, category_id: category.id } }), setMade);
  const apply = useAction(() => api<{ updated: number }>(`/api/rules/${made!.id}/apply`, { method: "POST" }), (r) => setFilled(r.updated));
  if (made) return (
    <div className="flex items-center justify-between gap-4 border-t border-zinc-100 pt-4 text-[13px]">
      <span>{filled !== null ? `Filled in ${filled} more.` : "Rule saved."} <ErrorNote error={apply.error} /></span>
      {filled === null && made.matches > 0 && <button className="btn shrink-0" disabled={apply.isPending} onClick={() => apply.mutate()}>Also fill in {made.matches} past</button>}
    </div>
  );
  return (
    <form className="border-t border-zinc-100 pt-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
      <label className="label" htmlFor="rule-text">Always use {category.name} when the description contains</label>
      <div className="flex gap-2">
        <input id="rule-text" className="input !h-9" value={text} minLength={2} maxLength={120} required onChange={(e) => setText(e.target.value)} />
        <button className="btn shrink-0" disabled={create.isPending}>Save rule</button>
      </div>
      <ErrorNote error={create.error} />
    </form>
  );
}

/** A card that follows the finger sideways. Scrolling up and down still works, and mouse users have the buttons. */
function SwipeCard({ children, onLeft, onRight, right, disabled }: { children: React.ReactNode; onLeft?: () => void; onRight?: () => void; right?: string; disabled: boolean }) {
  const start = useRef<{ x: number; y: number; on: boolean } | null>(null);
  const [dx, setDx] = useState(0);
  const down = (e: PointerEvent) => { if (e.pointerType !== "mouse" && e.isPrimary && !disabled) start.current = { x: e.clientX, y: e.clientY, on: false }; };
  const move = (e: PointerEvent) => {
    const s = start.current;
    if (!s || !e.isPrimary) return;
    const x = e.clientX - s.x;
    if (!s.on) {
      if (Math.abs(x) < 10) return;
      if (Math.abs(x) < Math.abs(e.clientY - s.y)) { start.current = null; return; }
      s.on = true;
      e.currentTarget.setPointerCapture(e.pointerId); // from here on it is a swipe, so a button under the finger isn't pressed
    }
    setDx(x > 0 && !onRight ? x / 5 : x); // nothing to accept: it resists
  };
  const up = () => {
    const swiped = start.current?.on;
    start.current = null;
    if (swiped && dx > SWIPE && onRight) onRight();
    else if (swiped && dx < -SWIPE && onLeft) onLeft();
    setDx(0);
  };
  return (
    <section className={cx("card relative touch-pan-y select-none p-6 sm:p-6", dx === 0 && "transition-transform")} style={{ transform: dx ? `translateX(${dx}px) rotate(${dx / 40}deg)` : undefined }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { start.current = null; setDx(0); }}>
      {Math.abs(dx) > 30 && (dx < 0 || onRight) && <span className="chip absolute top-3 left-1/2 -translate-x-1/2"><Icon name={dx > 0 ? "chevronRight" : "chevronLeft"} className="h-3.5 w-3.5" />{dx > 0 ? right : "Skip"}</span>}
      {children}
    </section>
  );
}
