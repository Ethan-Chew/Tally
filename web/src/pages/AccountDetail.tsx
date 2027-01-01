import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, type Entry } from "../api";
import { EntryList } from "../components/EntryList";
import { Icon } from "../components/Icon";
import { TransactionModal, TransferModal } from "../components/EntryForms";
import { HERO_TICK, HeroPills, INK, PageHero } from "../components/PageHero";
import { AmountInput, ask, DateLine, DeleteButton, Lead, Line, Lines, MainButton, Sheet } from "../components/Sheet";
import { BigMoney, Empty, ErrorNote, LoadMore, PageSkeleton, Pills, TIP } from "../components/ui";
import { useAction, useEntries } from "../hooks";
import { fmtDate, money, todayStr, TYPE_ICONS, TYPE_LABELS } from "../lib";

interface Detail {
  account: { id: string; name: string; accountable_type: string; subtype: string | null; classification: "asset" | "liability"; balance: number; currency: string; is_active: boolean };
  series: { date: string; balance: number }[];
  holdings: { id: string; ticker: string; name: string | null; qty: number; price: number; amount: number; currency: string; date: string }[];
}

const RANGES = [{ value: "30", label: "30D" }, { value: "90", label: "90D" }, { value: "365", label: "1Y" }, { value: "all", label: "All" }];

export default function AccountDetail() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const [range, setRange] = useState("90");
  const [tab, setTab] = useState<"activity" | "holdings">("activity");
  const [editing, setEditing] = useState<Entry | "new" | null>(null);
  const [valuing, setValuing] = useState<Entry | boolean>(false);
  const [settings, setSettings] = useState(false);
  const [transfer, setTransfer] = useState(false);

  const detail = useQuery({ queryKey: ["account", id], queryFn: () => api<Detail>(`/api/accounts/${id}`) });
  const entries = useEntries({ account_id: id, kind: "all" }, 25);
  if (detail.isLoading) return <PageSkeleton />;
  if (!detail.data) return <Empty>Account not found. <Link className="underline" to="/accounts">Back to accounts</Link></Empty>;

  const { account: a, series, holdings } = detail.data;
  const cutoff = range === "all" ? "" : new Date(Date.now() - Number(range) * 864e5).toLocaleDateString("en-CA");
  const shown = series.filter((p) => p.date >= cutoff);
  const first = shown[0]?.balance ?? a.balance;
  const delta = a.balance - first;

  const onEdit = (e: Entry) => (e.entryable_type === "Account::Valuation" ? setValuing(e) : setEditing(e));

  return (
    <div className="page">
      <PageHero back={{ to: "/accounts", label: "Back to accounts" }} label={`${a.name} · ${TYPE_LABELS[a.accountable_type]}${a.is_active ? "" : " · Disabled"}`} value={<BigMoney value={a.balance} currency={a.currency} centsClass="hero-muted" />}
        chips={[shown.length > 1 && `${delta >= 0 ? "+" : "−"}${money(Math.abs(delta), a.currency)} ${range === "all" ? "since the start" : `in ${range === "365" ? "a year" : `${range} days`}`}`]}
        facts={shown.length > 1 ? [{ label: "Highest", value: money(Math.max(...shown.map((p) => p.balance)), a.currency, { maximumFractionDigits: 0 }) }, { label: "Lowest", value: money(Math.min(...shown.map((p) => p.balance)), a.currency, { maximumFractionDigits: 0 }) }] : []}
        chart={shown.length > 1 ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={shown} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
              <XAxis dataKey="date" tickFormatter={(v) => fmtDate(v, { day: "numeric", month: "short" })} tick={HERO_TICK} minTickGap={48} axisLine={false} tickLine={false} />
              <YAxis hide domain={["dataMin", "dataMax"]} />
              <Tooltip formatter={(v) => money(Number(v), a.currency)} labelFormatter={(l) => fmtDate(String(l))} {...TIP} />
              <Area isAnimationActive={false} type="stepAfter" dataKey="balance" name="Balance" stroke={INK.line} strokeWidth={2} fill={INK.line} fillOpacity={0.13} />
            </AreaChart>
          </ResponsiveContainer>
        ) : <p className="hero-muted pt-12 text-center text-sm">No balance history in this range.</p>}
        controls={<HeroPills value={range} options={RANGES} onChange={setRange} />}
        actions={<>
          <button className="hero-btn" onClick={() => setValuing(true)} title="Set the balance to match your statement">Rebalance</button>
          <button className="hero-btn" onClick={() => setTransfer(true)}>Transfer</button>
          <button className="hero-btn hero-btn-main" onClick={() => setEditing("new")}><Icon name="plus" className="h-4 w-4" />Add</button>
          <button className="hero-icon" onClick={() => setSettings(true)} aria-label="Account settings" title="Account settings"><Icon name="settings" /></button>
        </>} />

      <section className="card overflow-hidden">
        <div className="card-head">
          <h2 className="section-title">{tab === "activity" ? "Activity" : "Holdings"}</h2>
          {holdings.length > 0 && <Pills value={tab} onChange={setTab} options={[{ value: "activity", label: "Activity" }, { value: "holdings", label: "Holdings" }]} />}
        </div>
        {tab === "activity" ? (
          <>
            {entries.rows.length ? <EntryList entries={entries.rows} showAccount={false} onEdit={onEdit} /> : <Empty>{entries.loaded ? "No activity yet." : "Loading…"}</Empty>}
            <LoadMore onVisible={entries.loadMore} loading={entries.isFetchingNextPage} hasMore={entries.hasMore} />
          </>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-zinc-200"><th className="th">Holding</th><th className="th text-right">Qty</th><th className="th text-right">Price</th><th className="th text-right">Value</th></tr></thead>
              <tbody>
                {holdings.map((h) => (
                  <tr key={h.id} className="border-b border-zinc-100 last:border-0">
                    <td className="td"><div className="font-medium">{h.ticker}</div><div className="muted text-xs">{h.name}</div></td>
                    <td className="td text-right tabular-nums">{h.qty}</td>
                    <td className="td text-right tabular-nums">{money(h.price, h.currency)}</td>
                    <td className="td text-right font-medium tabular-nums">{money(h.amount, h.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted px-5 py-3.5 sm:px-6 text-xs">As of {holdings[0] && fmtDate(holdings[0].date)}. Holdings are read from your existing data and aren't recalculated here.</p>
          </div>
        )}
      </section>

      {editing && <TransactionModal entry={editing === "new" ? undefined : editing} defaultAccountId={id} onClose={() => setEditing(null)} />}
      {valuing && <ValuationModal accountId={id} currency={a.currency} current={a.balance} entry={typeof valuing === "object" ? valuing : undefined} onClose={() => setValuing(false)} />}
      {transfer && <TransferModal fromId={id} onClose={() => setTransfer(false)} />}
      {settings && <SettingsModal account={a} onClose={() => setSettings(false)} onDeleted={() => nav("/accounts")} />}
    </div>
  );
}

function ValuationModal({ accountId, currency, current, entry, onClose }: { accountId: string; currency: string; current: number; entry?: Entry; onClose: () => void }) {
  const [amount, setAmount] = useState((entry?.amount ?? current).toFixed(2));
  const [date, setDate] = useState(entry?.date ?? todayStr());
  const save = useAction(() => api(`/api/accounts/${accountId}/valuations`, { method: "POST", body: { date, amount: Number(amount) } }), onClose);
  const remove = useAction(() => api(`/api/entries/${entry!.id}`, { method: "DELETE" }), onClose);
  const valid = amount !== "" && Number.isFinite(Number(amount)) && /^\d{4}-\d{2}-\d{2}$/.test(date);
  const change = Number(amount) - current;
  return (
    <Sheet title={entry ? "Edit rebalance" : "Rebalance"} onClose={onClose} onSubmit={() => { if (valid && !save.isPending) save.mutate(); }}
      hero={<>
        <AmountInput balance autoFocus label="New balance" currency={currency} value={amount} onChange={setAmount} />
        <p className="hero-muted h-6 text-center text-xs tabular-nums">{!entry && date === todayStr() && amount !== "" && Math.abs(change) >= 0.005 ? <span className="hero-chip">{change > 0 ? "+" : "−"}{money(Math.abs(change), currency)} from {money(current, currency)}</span> : "New balance"}</p>
      </>}
      footer={<>
        {entry && <DeleteButton disabled={remove.isPending} onClick={async () => { if (await ask({ title: "Delete this balance update?", text: "The balance goes back to what your transactions add up to." })) remove.mutate(); }} />}
        <MainButton disabled={save.isPending || !valid}>{save.isPending ? "Saving…" : entry ? "Save changes" : "Set balance"}</MainButton>
      </>}>
      <Lines><DateLine label="As of" value={date} onChange={setDate} /></Lines>
      <p className="muted text-[13px]">Use this to match your statement or investment app. Transactions after this date build on top of it.</p>
      <ErrorNote error={save.error ?? remove.error} />
    </Sheet>
  );
}

function SettingsModal({ account, onClose, onDeleted }: { account: Detail["account"]; onClose: () => void; onDeleted: () => void }) {
  const [name, setName] = useState(account.name);
  const save = useAction(() => api(`/api/accounts/${account.id}`, { method: "PATCH", body: { name } }), onClose);
  const toggle = useAction(() => api(`/api/accounts/${account.id}`, { method: "PATCH", body: { is_active: !account.is_active } }), onClose);
  const del = useAction(() => api(`/api/accounts/${account.id}`, { method: "DELETE" }), onDeleted);
  return (
    <Sheet title="Account settings" onClose={onClose} onSubmit={() => save.mutate()}
      hero={<Lead icon={<span className="icon-circle !h-11 !w-11"><Icon name={TYPE_ICONS[account.accountable_type] ?? "accounts"} /></span>} note={`${TYPE_LABELS[account.accountable_type]} · ${money(account.balance, account.currency)}`}>{name.trim() || account.name}</Lead>}
      footer={<MainButton disabled={save.isPending || !name.trim() || name === account.name}>{save.isPending ? "Saving…" : "Save name"}</MainButton>}>
      <input className="input !h-12 !rounded-2xl !px-4 !text-[15px]" required aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      <Lines>
        <Line label={account.is_active ? "Disable account" : "Enable account"} note="Disabled accounts are left out of net worth."><button type="button" className="btn" onClick={() => toggle.mutate()} disabled={toggle.isPending}>{account.is_active ? "Disable" : "Enable"}</button></Line>
        <Line label="Delete account" note="Removes all of its transactions too."><button type="button" className="btn btn-danger" disabled={del.isPending} onClick={async () => { if (await ask({ title: `Delete “${account.name}”?`, text: "The account and all of its transactions will be removed. This can't be undone.", action: "Delete account" })) del.mutate(); }}>Delete</button></Line>
      </Lines>
      <ErrorNote error={save.error ?? toggle.error ?? del.error} />
    </Sheet>
  );
}
