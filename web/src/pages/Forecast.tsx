import { useEffect, useState } from "react";
import { api, type Forecast as Data } from "../api";
import { Icon } from "../components/Icon";
import { PageHero, PlanTabs } from "../components/PageHero";
import { BigMoney, Empty, ErrorNote, MoneyInput, PageSkeleton, Pills } from "../components/ui";
import { useAction, useForecast } from "../hooks";
import { cx, fmtDate, money } from "../lib";

const RANGES = [{ value: "30", label: "30 days" }, { value: "60", label: "60 days" }, { value: "90", label: "90 days" }] as const;
const KIND = { bill: "Bill", income: "Income", transfer: "Transfer", scheduled: "Scheduled" };
const short = (d: string) => fmtDate(d, { day: "numeric", month: "short" });

export default function ForecastPage() {
  const { data: f } = useForecast();
  const [range, setRange] = useState<(typeof RANGES)[number]["value"]>("30");
  const ignore = useAction((v: { key: string; hidden: boolean }) => api("/api/recurring/hidden", { method: "PUT", body: { keys: [v.key], hidden: v.hidden } }));
  if (!f) return <PageSkeleton />;
  const cur = f.currency;
  const series = f.series.slice(0, Number(range) + 1);
  const end = series.at(-1)!;
  const low = series.reduce((m, d) => (d.balance < m.balance ? d : m));
  const events = f.events.filter((e) => e.date <= end.date);
  const left = new Map(series.map((d) => [d.date, d.balance])); // the balance once that day is over
  const overdue = f.events.filter((e) => e.late && e.amount < 0);
  const whole = { maximumFractionDigits: 0 };

  return (
    <div className="page">
      <PageHero label={`Safe to spend ${f.payday ? `before payday on ${short(f.payday.date)}` : `until ${short(f.safe_until)}`}`} value={<BigMoney value={Math.max(0, f.safe_to_spend)} currency={cur} centsClass="hero-muted" />}
        chips={[f.safe_to_spend < 0 && `Short by ${money(-f.safe_to_spend, cur)}`, overdue.length > 0 && `Overdue: ${overdue.map((e) => e.name).join(", ")}`]}
        facts={[
          { label: f.owed ? "Cash, less cards" : "Cash now", value: money(f.available, cur, whole) },
          { label: "Bills until then", value: `−${money(f.available - f.buffer - f.safe_to_spend, cur, whole)}` },
          ...(f.buffer ? [{ label: "Kept aside", value: `−${money(f.buffer, cur, whole)}` }] : []),
        ]}
        controls={<PlanTabs />} />

      <section className="card overflow-hidden">
        <div className="card-head flex-wrap">
          <div>
            <h2 className="section-title">Coming up</h2>
            <p className="card-sub">About {money(end.balance, cur, whole)} left on {short(end.date)}, counting {money(f.everyday_per_day, cur, whole)} a day of everyday spending{low.balance < 0 && <span className="font-medium text-red-600">. Runs out around {short(f.series.find((d) => d.balance < 0)!.date)}</span>}</p>
          </div>
          <Pills value={range} options={[...RANGES]} onChange={setRange} />
        </div>
        <ErrorNote error={ignore.error} />
        {!events.length ? <Empty>Nothing expected. Bills and income show up here after three matching payments.</Empty> : (
          <ul className="rows">
            {events.map((e, i) => (
              <li key={`${e.key ?? e.name}-${e.date}-${i}`} className="flex items-center gap-3.5 py-3">
                <span className="icon-circle"><Icon name={e.kind === "transfer" ? "swap" : e.amount > 0 ? "arrowDown" : e.kind === "scheduled" ? "calendar" : "repeat"} /></span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-medium">{e.name}</div>
                  <div className={cx("mt-0.5 text-xs", e.late ? "text-amber-700" : "muted")}>{e.late ? `${e.amount < 0 ? "Overdue" : "Late"}, expected ${short(e.due)}` : `${KIND[e.kind]} · ${short(e.date)}`}</div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div className={cx("text-[14px] font-semibold", e.amount > 0 && "text-emerald-700")}>{e.amount > 0 ? "+" : "−"}{money(Math.abs(e.amount), cur)}</div>
                  {events[i + 1]?.date !== e.date && left.has(e.date) && <div className={cx("mt-0.5 text-xs", left.get(e.date)! < 0 ? "text-red-600" : "muted")}>{money(left.get(e.date)!, cur, whole)} left</div>}
                </div>
                {e.key && <button className="icon-btn shrink-0" title="Not recurring" aria-label={`${e.name} is not recurring`} disabled={ignore.isPending} onClick={() => ignore.mutate({ key: e.key!, hidden: true })}><Icon name="eyeOff" className="h-4 w-4" /></button>}
              </li>
            ))}
          </ul>
        )}
        {f.ignored.map((g) => (
          <div key={g.key} className="flex items-center justify-between gap-4 px-5 pb-4 text-[13px] sm:px-6">
            <span className="muted truncate">{g.name} is left out</span><button className="btn" onClick={() => ignore.mutate({ key: g.key, hidden: false })}>Restore</button>
          </div>
        ))}
      </section>

      <Options f={f} />
    </div>
  );
}

function Options({ f }: { f: Data }) {
  const [buffer, setBuffer] = useState("");
  useEffect(() => setBuffer(f.buffer ? f.buffer.toFixed(2) : ""), [f.buffer]);
  const save = useAction((body: { buffer?: number; excluded_accounts?: string[] }) => api("/api/forecast/settings", { method: "PUT", body }));
  const toggle = (id: string, on: boolean) => save.mutate({ excluded_accounts: f.accounts.filter((a) => (a.id === id ? !on : !a.included)).map((a) => a.id) });
  return (
    <section className="card">
      <div className="card-head"><h2 className="section-title">What counts</h2></div>
      <div className="card-body space-y-6">
        <ul className="-mt-3 divide-y divide-zinc-100 border-b border-zinc-100">
          {f.accounts.map((a) => (
            <li key={a.id}>
              <label className="flex items-center gap-3.5 py-3 text-[14px]">
                <input type="checkbox" checked={a.included} disabled={save.isPending} onChange={(e) => toggle(a.id, e.target.checked)} />
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
                <span className="muted tabular-nums">{a.type === "CreditCard" ? `${money(a.balance, f.currency)} owed` : money(a.balance, f.currency)}</span>
              </label>
            </li>
          ))}
        </ul>
        <div className="max-w-60">
          <span className="label">Keep aside</span>
          <MoneyInput label="Keep aside" currency={f.currency} value={buffer} onChange={setBuffer} onBlur={() => Number(buffer || 0) !== f.buffer && save.mutate({ buffer: Number(buffer || 0) })} />
        </div>
        <ErrorNote error={save.error} />
        <p className="muted text-xs">Everyday spending is the average of the last 12 weeks. Bills whose amount changes a lot from month to month count as everyday spending, which safe to spend does not set aside.</p>
      </div>
    </section>
  );
}
