import { api, type Entry } from "../api";
import { useAction, useCategoryColors } from "../hooks";
import { cx, fmtDate, money } from "../lib";
import { Icon } from "./Icon";
import { CatBadge, catColors, Dot } from "./ui";

/** Positive amount = outflow (shown with a minus); negative amount = inflow (shown with a plus, green). */
export function Amount({ amount, currency, className, neutral }: { amount: number; currency: string; className?: string; neutral?: boolean }) {
  const inflow = amount < 0;
  return (
    <span className={cx("tabular-nums", neutral ? "text-zinc-500" : inflow ? "text-emerald-700" : "", className)}>
      {inflow ? "+" : amount > 0 ? "−" : ""}
      {money(Math.abs(amount), currency)}
    </span>
  );
}

function title(e: Entry) {
  if (e.entryable_type === "Account::Valuation") return e.name;
  if (e.entryable_type === "Account::Trade") return `${e.amount > 0 ? "Buy" : "Sell"} ${Math.abs(e.qty ?? 0)} ${e.ticker ?? ""}${e.price ? ` @ ${money(e.price, e.currency)}` : ""}`;
  return e.name;
}

function Badge({ e, color }: { e: Entry; color?: string }) {
  if (e.entryable_type === "Account::Valuation") return <span className="icon-circle"><Icon name="edit" /></span>;
  if (e.entryable_type === "Account::Trade") return <span className="icon-circle"><Icon name="trend" /></span>;
  if (!e.transfer_id && !e.category_name) return <span className="icon-circle border border-dashed border-zinc-400 !bg-transparent !text-zinc-500"><Icon name="categories" /></span>;
  return <CatBadge name={e.category_name} icon={e.category_icon} color={e.transfer_id ? null : color} transfer={!!e.transfer_id} />;
}

/** What kind of entry it is: the category in its own colour, anything else neutral. */
function Kind({ e, color }: { e: Entry; color?: string }) {
  const other = e.entryable_type === "Account::Valuation" ? "Balance update" : e.entryable_type === "Account::Trade" ? "Trade" : e.transfer_id ? "Transfer" : null;
  if (!other && !e.category_name) return <span className="pill border border-dashed border-zinc-400 text-zinc-600">Uncategorized</span>;
  return <span className={cx("pill max-w-full truncate", (other || !color) && "bg-soft text-zinc-600")} style={!other && color ? catColors(color) : undefined}>{other ?? e.category_name}</span>;
}

/** Merchant and account, after the category. */
function detail(e: Entry, showAccount: boolean) {
  return [e.merchant_name !== e.name && e.merchant_name, showAccount && e.account_name].filter(Boolean).join(" · ");
}

export function EntryList({
  entries, showAccount = true, selected, onSelect, onEdit,
}: {
  entries: Entry[]; showAccount?: boolean; selected?: Set<string>; onSelect?: (id: string, on: boolean) => void; onEdit: (e: Entry) => void;
}) {
  const colors = useCategoryColors();
  const colorOf = (e: Entry) => (e.category_id ? colors.get(e.category_id) ?? e.category_color ?? undefined : undefined);
  const confirm_ = useAction((id: string) => api(`/api/transfers/${id}/confirm`, { method: "POST" }));
  const unlink = useAction((id: string) => api(`/api/transfers/${id}/unlink`, { method: "POST" }));

  // group by day (entries already arrive newest-first)
  const groups: { date: string; rows: Entry[] }[] = [];
  for (const e of entries) {
    const g = groups[groups.length - 1];
    if (g && g.date === e.date) g.rows.push(e); else groups.push({ date: e.date, rows: [e] });
  }

  return (
    <div className="space-y-4 px-5 pb-2 pt-3 sm:px-6 sm:pb-3">
      {groups.map((g) => {
        const spendRows = g.rows.filter((e) => e.entryable_type === "Account::Transaction" && !e.transfer_id && !e.excluded);
        const sameCur = spendRows.length > 0 && spendRows.every((e) => e.currency === spendRows[0]!.currency);
        const net = spendRows.reduce((s, e) => s + e.amount, 0);
        const allSelected = !!onSelect && g.rows.every((e) => selected?.has(e.id));
        return (
          <div key={g.date}>
            <div className="flex items-center gap-3.5 border-b border-zinc-100 pb-2">
              {onSelect && <input type="checkbox" aria-label={`Select all on ${g.date}`} checked={allSelected} onChange={(ev) => g.rows.forEach((e) => onSelect(e.id, ev.target.checked))} />}
              <span className="eyebrow">{fmtDate(g.date, { month: "long", day: "numeric", year: "numeric" })}</span>
              <span className="muted text-xs">{g.rows.length}</span>
              {sameCur && <Amount amount={net} currency={spendRows[0]!.currency} neutral className="ml-auto text-xs font-medium" />}
            </div>
            <ul className="divide-y divide-zinc-100">
              {g.rows.map((e) => (
                <li key={e.id}>
                  <div role="button" tabIndex={0}
                    onClick={() => (e.entryable_type === "Account::Transaction" || e.entryable_type === "Account::Valuation") && onEdit(e)}
                    onKeyDown={(ev) => ev.key === "Enter" && onEdit(e)}
                    className={cx("flex cursor-pointer items-center gap-3.5 py-3 hover:opacity-75", e.excluded && "opacity-50")}>
                    {onSelect && (
                      <span onClick={(ev) => ev.stopPropagation()}>
                        <input type="checkbox" aria-label={`Select ${e.name}`} checked={selected?.has(e.id) ?? false} onChange={(ev) => onSelect(e.id, ev.target.checked)} />
                      </span>
                    )}
                    <Badge e={e} color={colorOf(e)} />
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 break-words text-[14px] font-medium sm:truncate">{title(e)}</div>
                      <div className="muted mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <Kind e={e} color={colorOf(e)} />
                        {detail(e, showAccount) && <span className="truncate">{detail(e, showAccount)}</span>}
                        {e.excluded && <span className="pill bg-soft text-zinc-600">Excluded</span>}
                        {e.tags.map((t) => <span key={t.id} className="pill inline-flex items-center gap-1.5 bg-soft text-zinc-600"><Dot color={t.color} />{t.name}</span>)}
                        {e.transfer_id && e.transfer_status === "pending" && (
                          <span className="inline-flex items-center gap-2" onClick={(ev) => ev.stopPropagation()}>
                            <span className="pill bg-amber-50 text-amber-700">Transfer?</span>
                            <button className="font-medium text-emerald-700 hover:underline" onClick={() => confirm_.mutate(e.transfer_id!)}>Confirm</button>
                            <button className="hover:underline" onClick={() => unlink.mutate(e.transfer_id!)}>Not a transfer</button>
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-[14px] font-semibold">
                      {e.entryable_type === "Account::Valuation" ? <span className="tabular-nums">{money(e.amount, e.currency)}</span> : <Amount amount={e.amount} currency={e.currency} neutral={!!e.transfer_id} />}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
