import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api, type Account, type Dashboard } from "../api";
import { Icon } from "../components/Icon";
import { TransferModal } from "../components/EntryForms";
import { RatesNotice } from "../components/RatesNotice";
import { PageHero } from "../components/PageHero";
import { AmountInput, Chips, Heading, IconChoice, Line, Lines, MainButton, Sheet } from "../components/Sheet";
import { BigMoney, ErrorNote, PageSkeleton, Sparkline } from "../components/ui";
import { useAccounts, useAction, useMe } from "../hooks";
import { ASSET_TYPES, cx, LIABILITY_TYPES, money, TYPE_ICONS, TYPE_LABELS } from "../lib";

const SUBTYPES: Record<string, string[]> = {
  Depository: ["checking", "savings"],
  Investment: ["brokerage", "retirement", "401k", "ira", "roth_ira", "hsa", "other"],
};

export function AccountRow({ a, currency }: { a: Account; currency: string }) {
  const change = a.balance_30d_ago !== null ? a.balance - a.balance_30d_ago : null;
  const good = change === null || (a.classification === "asset" ? change >= 0 : change <= 0);
  return (
    <Link to={`/accounts/${a.id}`} className={cx("flex items-center gap-3.5 py-3 hover:opacity-75", !a.is_active && "opacity-50")}>
      <span className="icon-circle"><Icon name={TYPE_ICONS[a.accountable_type] ?? "accounts"} /></span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-medium">{a.name} {!a.is_active && <span className="pill bg-soft text-zinc-600">Disabled</span>}</div>
        <div className="muted mt-0.5 truncate text-xs">{TYPE_LABELS[a.accountable_type] ?? a.accountable_type}{a.subtype ? ` · ${a.subtype.replace(/_/g, " ")}` : ""}{a.currency !== currency ? ` · ${a.currency}` : ""}</div>
      </div>
      <Sparkline values={a.spark} good={good} className="hidden sm:block" />
      <div className="w-28 shrink-0 text-right sm:w-36">
        <div className="text-[14px] font-semibold tabular-nums">{money(a.balance, a.currency)}</div>
        {a.currency !== currency && <div className="muted mt-0.5 text-xs tabular-nums">≈ {money(a.balance_converted, currency)}</div>}
      </div>
    </Link>
  );
}

/** One collapsible card per account type, headed by how much the group moved over the last 30 days. */
function Group({ type, list, currency }: { type: string; list: Account[]; currency: string }) {
  const [open, setOpen] = useState(true);
  const active = list.filter((a) => a.is_active);
  const total = active.reduce((s, a) => s + a.balance_converted, 0);
  const tracked = active.filter((a) => a.balance_30d_ago !== null);
  const change = tracked.reduce((s, a) => s + (a.balance - a.balance_30d_ago!) * a.rate, 0);
  const base = tracked.reduce((s, a) => s + a.balance_30d_ago! * a.rate, 0);
  const pct = base ? (change / Math.abs(base)) * 100 : null;
  const liability = list[0]?.classification === "liability";
  const good = liability ? change <= 0 : change >= 0;
  return (
    <section className="card overflow-hidden">
      <button onClick={() => setOpen(!open)} aria-expanded={open} className={cx("card-head w-full text-left hover:opacity-75", !open && "!pb-5 sm:!pb-6")}>
        <h2 className="section-title flex items-center gap-2">{TYPE_LABELS[type] ?? type}<Icon name="chevronDown" className={cx("h-4 w-4 text-zinc-400 transition", !open && "-rotate-90")} /></h2>
        <span className="shrink-0 whitespace-nowrap text-right">
          <span className="block text-[18px] font-semibold"><BigMoney value={total} currency={currency} /></span>
          {tracked.length > 0 && Math.abs(change) >= 0.005 && (
            <span className={cx("block text-xs tabular-nums", good ? "text-emerald-700" : "text-red-600")}>
              {change > 0 ? "↑" : "↓"} {money(Math.abs(change), currency)}{pct !== null && <span className="max-sm:hidden"> ({Math.abs(pct).toFixed(1)}%)</span>} <span className="muted">in 30 days</span>
            </span>
          )}
        </span>
      </button>
      {open && <div className="rows reveal">{list.map((a) => <AccountRow key={a.id} a={a} currency={currency} />)}</div>}
    </section>
  );
}

const SHADES = [1, 2, 3, 4, 5, 6].map((n) => `var(--hero-mix-${n})`);
/** What you own, split by kind of account. */
function Mix({ groups, currency }: { groups: { t: string; list: Account[] }[]; currency: string }) {
  const parts = groups.map((g) => ({ t: g.t, total: g.list.reduce((n, a) => n + (a.is_active ? Math.max(0, a.balance_converted) : 0), 0) })).filter((p) => p.total > 0).sort((a, b) => b.total - a.total);
  const all = parts.reduce((n, p) => n + p.total, 0);
  if (!all) return null;
  return (
    <div className="my-3 w-full">
      <div className="wipe flex h-3 gap-1">{parts.map((p, i) => <div key={p.t} className="min-w-1 rounded-full" style={{ flexGrow: p.total / all, flexBasis: 0, background: SHADES[i] }} />)}</div>
      <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
        {parts.map((p, i) => <li key={p.t} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: SHADES[i] }} />{TYPE_LABELS[p.t] ?? p.t}<span className="hero-muted tabular-nums">{money(p.total, currency, { maximumFractionDigits: 0 })} · {Math.round((p.total / all) * 100)}%</span></li>)}
      </ul>
    </div>
  );
}

export default function Accounts() {
  const { data, isLoading } = useAccounts();
  const moved = useQuery({ queryKey: ["dashboard", "30d"], queryFn: () => api<Dashboard>("/api/dashboard?period=30d") }).data?.net_worth.change;
  const [adding, setAdding] = useState(false);
  const [transfer, setTransfer] = useState(false);
  if (isLoading || !data) return <PageSkeleton />;
  const cur = data.currency;
  const groups = (types: string[]) => types.map((t) => ({ t, list: data.accounts.filter((a) => a.accountable_type === t) })).filter((g) => g.list.length);
  const assets = groups(ASSET_TYPES);
  const liabilities = groups(LIABILITY_TYPES);
  return (
    <div className="page">
      <PageHero label={`Net worth across ${data.accounts.filter((a) => a.is_active).length} accounts`} value={<BigMoney value={data.net_worth} currency={cur} centsClass="hero-muted" />}
        chips={[moved !== undefined && Math.abs(moved) >= 0.005 && `${moved > 0 ? "+" : "−"}${money(Math.abs(moved), cur, { maximumFractionDigits: 0 })} in 30 days`]}
        facts={[{ label: "You own", value: money(data.assets, cur, { maximumFractionDigits: 0 }) }, { label: "You owe", value: money(data.liabilities, cur, { maximumFractionDigits: 0 }) }]}
        controls={<Mix groups={assets} currency={cur} />}
        actions={<><button className="hero-btn" onClick={() => setTransfer(true)}>Transfer</button><button className="hero-btn hero-btn-main" onClick={() => setAdding(true)}><Icon name="plus" className="h-4 w-4" />Add account</button></>} />
      <RatesNotice />
      {assets.map((g) => <Group key={g.t} type={g.t} list={g.list} currency={cur} />)}
      {liabilities.length > 0 && <h2 className="section-title mt-4">Liabilities</h2>}
      {liabilities.map((g) => <Group key={g.t} type={g.t} list={g.list} currency={cur} />)}
      {!assets.length && !liabilities.length && <p className="muted p-5 text-sm">Nothing here yet.</p>}
      {adding && <NewAccountModal onClose={() => setAdding(false)} />}
      {transfer && <TransferModal onClose={() => setTransfer(false)} />}
    </div>
  );
}

function NewAccountModal({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const me = useMe().data;
  const [type, setType] = useState("Depository");
  const [name, setName] = useState("");
  const [subtype, setSubtype] = useState("");
  const [balance, setBalance] = useState("");
  const [currency, setCurrency] = useState(me?.currency ?? "USD");
  const [date, setDate] = useState("");
  const save = useAction(
    () => api<{ id: string }>("/api/accounts", { method: "POST", body: { name, type, subtype: subtype || null, balance: Number(balance), currency, date: date || undefined } }),
    (r) => { onClose(); nav(`/accounts/${r.id}`); },
  );
  const liability = LIABILITY_TYPES.includes(type);
  const choices = (types: string[]) => (
    <div className="grid grid-cols-3 gap-1">
      {types.map((t) => <IconChoice key={t} on={type === t} name={TYPE_LABELS[t]!} onClick={() => { setType(t); setSubtype(""); }} icon={<span className="icon-circle"><Icon name={TYPE_ICONS[t] ?? "accounts"} /></span>} />)}
    </div>
  );
  return (
    <Sheet title="New account" onClose={onClose} onSubmit={() => save.mutate()}
      hero={<>
        <AmountInput balance label={liability ? "Amount owed" : "Current balance"} currency={currency} value={balance} onChange={setBalance} />
        <p className="hero-muted h-6 text-center text-xs">{liability ? "Amount owed" : "Current balance"}</p>
      </>}
      footer={<MainButton disabled={save.isPending}>{save.isPending ? "Creating…" : "Create account"}</MainButton>}>
      <input className="input !h-12 !rounded-2xl !px-4 !text-[15px]" required autoFocus aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. DBS Savings" autoComplete="off" />
      <div role="group" aria-label="Something you own"><Heading>Something you own</Heading>{choices(ASSET_TYPES)}</div>
      <div role="group" aria-label="Something you owe"><Heading>Something you owe</Heading>{choices(LIABILITY_TYPES)}</div>
      {SUBTYPES[type] && <div><Heading note="Optional">Kind of account</Heading><Chips label="Kind of account" options={SUBTYPES[type]!.map((s) => ({ id: s, name: s.replace(/_/g, " ") }))} on={[subtype]} onToggle={(s) => setSubtype(s === subtype ? "" : s)} /></div>}
      <div>
        <Lines>
          <Line icon="coin" label="Currency"><input className="line-input w-16 text-right uppercase" aria-label="Currency" maxLength={3} minLength={3} required value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} /></Line>
          <Line icon="calendar" label="Balance as of"><input className="line-input" type="date" aria-label="Balance as of" value={date} onChange={(e) => setDate(e.target.value)} /></Line>
        </Lines>
        <p className="muted mt-1.5 text-xs">Leave the date empty for yesterday, so transactions you add today count on top.</p>
      </div>
      <ErrorNote error={save.error} />
    </Sheet>
  );
}
