import { useEffect, useState } from "react";
import { api, qs, type Account, type Category, type Entry } from "../api";
import { useAccounts, useAction, useCategories, useCategoryColors, useMerchants, useTags } from "../hooks";
import { cx, money, todayStr, TYPE_ICONS } from "../lib";
import { Icon } from "./Icon";
import { addDays, AmountInput, ask, Chips, DateLine, DeleteButton, Heading, IconChoice, Line, Lines, MainButton, Sheet } from "./Sheet";
import { CatBadge, ErrorNote, MoneyInput } from "./ui";
import { HeroPills } from "./PageHero";

const MIN_DATE = "2000-01-01";

/** Inline message under a field; only shown once the field was left or a save was attempted. */
function Problem({ text }: { text?: string }) {
  return text ? <p role="alert" className="mt-1.5 text-xs text-red-600">{text}</p> : null;
}

type Kind = "expense" | "income" | "transfer";
const KINDS = [{ value: "expense", label: "Expense" }, { value: "income", label: "Income" }, { value: "transfer", label: "Transfer" }] as const;
const DONE: Record<Kind, string> = { expense: "Add expense", income: "Add income", transfer: "Transfer" };
const TOP = 7; // categories shown before "More"

export function TransactionModal({ entry, defaultAccountId, onClose }: { entry?: Entry; defaultAccountId?: string; onClose: () => void }) {
  return <EntrySheet start="expense" entry={entry} accountId={defaultAccountId} onClose={onClose} />;
}
export function TransferModal({ onClose, fromId }: { onClose: () => void; fromId?: string }) {
  return <EntrySheet start="transfer" accountId={fromId} onClose={onClose} />;
}

/** Categories as their own coloured icons: the most used first, the rest behind "More". Tapping the chosen one again clears it. */
export function CategoryPicker({ type, value, suggestedId, onChange }: { type: "expense" | "income"; value: string; suggestedId?: string; onChange: (id: string) => void }) {
  const categories = useCategories().data ?? [];
  const colors = useCategoryColors();
  const [all, setAll] = useState(false);
  const byUse = [...categories].sort((a, b) => b.usage - a.usage || a.name.localeCompare(b.name));
  const same = byUse.filter((c) => c.classification === type);
  const other = byUse.filter((c) => c.classification !== type);
  // the chosen and the suggested one are always in view
  const pinned = same.filter((c) => c.id === suggestedId);
  let top = [...pinned, ...same.filter((c) => !pinned.includes(c))].slice(0, TOP);
  const chosen = categories.find((c) => c.id === value);
  if (chosen && !top.includes(chosen)) top = [...top.slice(0, TOP - 1), chosen];
  const item = (c: Category) => (
    <IconChoice key={c.id} on={c.id === value} name={c.name} note={c.id === suggestedId && !value ? "Suggested" : undefined} onClick={() => onChange(c.id === value ? "" : c.id)}
      icon={<CatBadge name={c.name} icon={c.lucide_icon} color={colors.get(c.id) ?? c.color} />} />
  );
  return (
    <div role="group" aria-label="Category">
      <Heading note={value ? undefined : "Optional"}>Category</Heading>
      <div className="grid grid-cols-4 gap-1">
        {(all ? same : top).map(item)}
        {(same.length > TOP || other.length > 0) && (
          <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="flex flex-col items-center gap-1.5 rounded-2xl px-1 py-2.5 text-xs text-zinc-600 transition hover:bg-soft">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-soft"><Icon name="chevronDown" className={cx("h-4 w-4", all && "rotate-180")} /></span>{all ? "Less" : "More"}
          </button>
        )}
      </div>
      {all && other.length > 0 && <div className="reveal"><p className="muted mb-1 mt-3 text-xs">{type === "expense" ? "Income categories" : "Expense categories, for refunds"}</p><div className="grid grid-cols-4 gap-1">{other.map(item)}</div></div>}
    </div>
  );
}

/** One end of a transfer: the account, what is in it, and what will be. */
function End({ label, value, accounts, after, onChange }: { label: string; value: string; accounts: Account[]; after: number | null; onChange: (id: string) => void }) {
  const a = accounts.find((x) => x.id === value);
  return (
    <label className="relative flex cursor-pointer items-center gap-3.5 rounded-2xl bg-surface p-4 transition focus-within:ring-2 focus-within:ring-accent hover:bg-soft">
      <span className="icon-circle !h-10 !w-10"><Icon name={TYPE_ICONS[a?.accountable_type ?? ""] ?? "accounts"} /></span>
      <span className="min-w-0 flex-1">
        <span className="muted block text-xs">{label}</span>
        <span className="block truncate text-[15px] font-semibold">{a?.name}</span>
        {a && (
          <span className="muted mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums">
            {a.classification === "liability" ? "Owed " : ""}{money(a.balance, a.currency)}
            {after !== null && <><Icon name="chevronRight" className="h-3 w-3" /><span className="font-medium text-zinc-900">{money(after, a.currency)}</span></>}
          </span>
        )}
      </span>
      <Icon name="chevronDown" className="h-4 w-4 shrink-0 text-zinc-500" />
      {/* the phone's own list, laid over the whole card */}
      <select aria-label={`${label} account`} value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
        {accounts.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.currency}</option>)}
      </select>
    </label>
  );
}

/** Add or edit a transaction, or move money between accounts. The amount is always entered positive; the tab decides what it means. */
function EntrySheet({ start, entry, accountId: startAccount, onClose }: { start: Kind; entry?: Entry; accountId?: string; onClose: () => void }) {
  const accounts = useAccounts().data?.accounts.filter((a) => a.is_active || a.id === entry?.account_id) ?? [];
  const categories = useCategories().data ?? [];
  const merchants = useMerchants().data ?? [];
  const tags = useTags().data ?? [];

  const [kind, setKind] = useState<Kind>(entry ? (entry.amount > 0 ? "expense" : "income") : start);
  const moving = kind === "transfer";
  const [amount, setAmount] = useState(entry ? Math.abs(entry.amount).toFixed(2) : "");
  const [date, setDate] = useState(entry?.date ?? todayStr());
  const [name, setName] = useState(entry?.name ?? "");
  const [pickedAccount, setAccountId] = useState(entry?.account_id ?? startAccount ?? "");
  const lastUsed = (() => { try { return localStorage.getItem("tally.lastAccount") ?? ""; } catch { return ""; } })();
  // until one is chosen: the account used for the last new transaction, else the first bank account
  const accountId = pickedAccount || (accounts.some((a) => a.id === lastUsed) ? lastUsed : (accounts.find((a) => a.accountable_type === "Depository") ?? accounts[0])?.id) || "";
  const account = accounts.find((a) => a.id === accountId);
  const [pickedTo, setTo] = useState("");
  const toId = pickedTo && pickedTo !== accountId ? pickedTo : accounts.find((a) => a.id !== accountId)?.id ?? "";
  const toAccount = accounts.find((a) => a.id === toId);
  const [toAmount, setToAmount] = useState("");
  const [categoryId, setCategoryId] = useState(entry?.category_id ?? "");
  const [merchant, setMerchant] = useState(entry?.merchant_name ?? "");
  const [tagIds, setTagIds] = useState<string[]>(entry?.tags.map((t) => t.id) ?? []);
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [excluded, setExcluded] = useState(entry?.excluded ?? false);
  // the less common fields stay folded away unless the transaction already uses them
  const [more, setMore] = useState(!!(entry && (entry.merchant_name || entry.tags.length || entry.notes || entry.excluded)));
  const [seen, setSeen] = useState<Record<string, boolean>>({});
  const [tried, setTried] = useState(false);
  const touch = (k: string) => setSeen((s) => ({ ...s, [k]: true }));

  // while the category is empty, look up what similar past transactions were filed under and offer it (never applied silently)
  const [suggestedId, setSuggestedId] = useState("");
  useEffect(() => {
    if (categoryId || name.trim().length < 3) { setSuggestedId(""); return; }
    let live = true;
    const t = setTimeout(() => {
      api<{ category_id: string | null }>(`/api/suggest-category${qs({ name: name.trim(), merchant: merchant.trim() || undefined })}`)
        .then((r) => live && setSuggestedId(r.category_id ?? ""))
        .catch(() => live && setSuggestedId(""));
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [name, merchant, categoryId]);

  const today = todayStr();
  const maxDate = addDays(today, 365);
  const n = Number(amount);
  const otherCurrency = moving && !!account && !!toAccount && account.currency !== toAccount.currency;
  const received = otherCurrency ? Number(toAmount) : n;
  const problems: Record<string, string | undefined> = {
    amount: !(n > 0) ? "Enter an amount above 0" : n >= 1e9 ? "That amount is too large" : undefined,
    name: !moving && !name.trim() ? "Describe it in a few words, e.g. Groceries." : undefined,
    date: !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) ? "Pick a valid date." : date < MIN_DATE || date > maxDate ? "Pick a date within the last decades and the next year." : undefined,
    account: !accountId ? "Choose an account." : undefined,
    received: otherCurrency && !(received > 0) ? `Enter how much arrives in ${toAccount.name}.` : undefined,
  };
  const shown = (k: string) => ((seen[k] || tried) ? problems[k] : undefined);
  const firstBad = ["amount", "received", "name", "date", "account"].find((k) => problems[k]);

  const save = useAction(
    () => {
      if (moving) return api("/api/transfers", { method: "POST", body: { from_account_id: accountId, to_account_id: toId, amount: n, to_amount: otherCurrency ? received : undefined, date } });
      const body = {
        account_id: accountId, date, name: name.trim(), amount: n, type: kind,
        category_id: categoryId || null,
        merchant_name: merchant.trim() || null,
        ...(entry && !merchant.trim() ? { merchant_id: null, merchant_name: undefined } : {}),
        tag_ids: tagIds, notes: notes.trim() || null, excluded,
      };
      if (!entry) { try { localStorage.setItem("tally.lastAccount", accountId); } catch { /* remembering is a convenience only */ } }
      return entry ? api(`/api/entries/${entry.id}`, { method: "PATCH", body }) : api("/api/entries", { method: "POST", body });
    },
    onClose,
  );
  const remove = useAction(() => api(`/api/entries/${entry!.id}`, { method: "DELETE" }), onClose);
  const submit = () => {
    if (save.isPending || (moving && !toId)) return;
    setTried(true);
    if (firstBad) { document.getElementById(`tx-${firstBad}`)?.focus(); return; }
    save.mutate();
  };
  const pick = (k: Kind) => {
    setKind(k);
    if (k !== "transfer" && categoryId && categories.find((c) => c.id === categoryId)?.classification !== k) setCategoryId("");
  };
  // choosing the account at the other end swaps the two
  const setFrom = (id: string) => { if (id === toId) setTo(accountId); setAccountId(id); setToAmount(""); };
  const setDest = (id: string) => { if (id === accountId) setAccountId(toId); setTo(id); setToAmount(""); };
  const swap = () => { setAccountId(toId); setTo(accountId); setToAmount(""); };
  /** What an account will hold afterwards. Only for today: other dates depend on what else happens in between. */
  const after = (a: Account | undefined, change: number) => (a && date === today && change ? a.balance + (a.classification === "liability" ? -change : change) : null);
  const guess = otherCurrency && n > 0 && account.rate > 0 && toAccount.rate > 0 ? ((n * account.rate) / toAccount.rate).toFixed(2) : "";

  const err = "!border-red-400 focus:!border-red-500 focus:!ring-red-500/10";
  const title = entry ? "Edit transaction" : moving ? "New transfer" : "New transaction";

  return (
    <Sheet title={title} onClose={onClose} onSubmit={submit} noValidate
      top={<HeroPills value={kind} options={entry ? KINDS.slice(0, 2) : KINDS} onChange={pick} />}
      hero={<>
        <AmountInput id="tx-amount" value={amount} onChange={setAmount} onBlur={() => touch("amount")} currency={account?.currency} invalid={!!shown("amount")} autoFocus={!entry} />
        <p role={shown("amount") ? "alert" : undefined} className="h-6 text-center text-xs">{shown("amount") ? <span className="hero-chip">{shown("amount")}</span> : <span className="hero-muted">{moving ? "Doesn't count as income or spending" : ""}</span>}</p>
      </>}
      footer={<>
        {entry && <DeleteButton disabled={remove.isPending} onClick={async () => { if (await ask({ title: `Delete “${entry.name}”?`, text: entry.transfer_id ? "This is half of a transfer, so both sides will be deleted." : "This can't be undone." })) remove.mutate(); }} />}
        <MainButton disabled={save.isPending || (moving && !toId)}>{save.isPending ? "Saving…" : entry ? "Save changes" : moving && n > 0 ? `Transfer ${money(n, account?.currency ?? "")}` : DONE[kind]}</MainButton>
      </>}>
      {moving ? (toId ? (
        <>
          <div className="relative space-y-2">
            <End label="From" value={accountId} accounts={accounts} after={after(account, -n)} onChange={setFrom} />
            <button type="button" onClick={swap} aria-label="Swap the two accounts" title="Swap" className="absolute right-14 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border-4 border-page bg-accent text-white transition hover:opacity-90 dark:text-[#161616]"><Icon name="arrowDown" className="h-4 w-4" /></button>
            <End label="To" value={toId} accounts={accounts} after={after(toAccount, received)} onChange={setDest} />
          </div>
          {otherCurrency && (
            <div>
              <span className="mb-1.5 block text-[13px] font-medium">Amount received</span>
              <MoneyInput id="tx-received" label="Amount received" currency={toAccount.currency} value={toAmount} onChange={setToAmount} onBlur={() => touch("received")} invalid={!!shown("received")} />
              {guess && guess !== toAmount && <button type="button" onClick={() => setToAmount(guess)} className="chip mt-2 hover:bg-tint-strong">Use {money(Number(guess), toAccount.currency)}, at the latest rate</button>}
              <Problem text={shown("received")} />
            </div>
          )}
        </>
      ) : <p className="muted py-6 text-center text-sm">You need two accounts to move money between them.</p>) : (
        <>
          <div>
            <input id="tx-name" className={cx("input !h-12 !rounded-2xl !px-4 !text-[15px]", shown("name") && err)} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => touch("name")}
              placeholder={kind === "income" ? "Where did it come from?" : "What was it for?"} aria-label="Description" aria-invalid={!!shown("name") || undefined} autoComplete="off" />
            <Problem text={shown("name")} />
          </div>
          <CategoryPicker type={kind as "expense" | "income"} value={categoryId} suggestedId={suggestedId} onChange={setCategoryId} />
        </>
      )}

      <div>
        <Lines>
          {!moving && (
            <Line icon={TYPE_ICONS[account?.accountable_type ?? ""] ?? "accounts"} label="Account">
              <select id="tx-account" className="line-input min-w-0 text-right" aria-label="Account" value={accountId} onChange={(e) => setAccountId(e.target.value)} onBlur={() => touch("account")}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.currency}</option>)}
              </select>
            </Line>
          )}
          <DateLine id="tx-date" min={MIN_DATE} max={maxDate} value={date} onChange={setDate} onBlur={() => touch("date")} invalid={!!shown("date")} />
        </Lines>
        <Problem text={shown("date") ?? shown("account")} />
      </div>

      {!moving && (
        <div className="rounded-2xl bg-surface">
          <button type="button" className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 text-left text-[14px]" aria-expanded={more} onClick={() => setMore(!more)}>
            <Icon name="categories" className="h-[18px] w-[18px] text-zinc-500" />Details <span className="muted ml-auto text-xs">Merchant, tags, notes</span>
            <Icon name="chevronDown" className={cx("h-4 w-4 shrink-0 text-zinc-500 transition", more && "rotate-180")} />
          </button>
          {more && (
            <div className="reveal space-y-4 px-4 pb-4">
              <div>
                <span className="label">Merchant</span>
                <input className="input" list="merchant-list" maxLength={80} value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="Optional" aria-label="Merchant" autoComplete="off" />
                <datalist id="merchant-list">{merchants.map((m) => <option key={m.id} value={m.name} />)}</datalist>
              </div>
              {tags.length > 0 && (
                <div>
                  <span className="label">Tags</span>
                  <Chips label="Tags" options={tags} on={tagIds} onToggle={(t) => setTagIds(tagIds.includes(t) ? tagIds.filter((x) => x !== t) : [...tagIds, t])} />
                </div>
              )}
              <div>
                <span className="label">Notes</span>
                <textarea className="input" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Notes" />
              </div>
              <label className="flex items-start gap-2.5 text-sm">
                <input type="checkbox" className="mt-0.5 shrink-0" checked={excluded} onChange={(e) => setExcluded(e.target.checked)} />
                <span>Leave out of budgets and reports <span className="muted block text-xs">It still counts toward the account balance.</span></span>
              </label>
            </div>
          )}
        </div>
      )}
      <ErrorNote error={save.error ?? remove.error} />
    </Sheet>
  );
}
