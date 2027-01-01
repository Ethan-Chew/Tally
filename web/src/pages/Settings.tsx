import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Icon } from "../components/Icon";
import { PageHero } from "../components/PageHero";
import { ErrorNote, Field, PageSkeleton } from "../components/ui";
import { useAction, useMe, useRates } from "../hooks";
import { cx, fmtDate } from "../lib";
import { getTheme, setTheme, type Theme } from "../theme";

interface System {
  database: { host: string; port: string; name: string; user: string; local: boolean };
  counts: { accounts: number; transactions: number; entries: number };
  backups: { dir: string; mirror: string | null; keep: number; count: number; latest: { name: string; size: number; modified: string }[] };
}

const size = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card">
      <div className="card-head"><h2 className="section-title">{title}</h2></div>
      <div className="card-body">{children}</div>
    </section>
  );
}

function LinkRow({ to, icon, title }: { to: string; icon: string; title: string }) {
  return (
    <Link to={to} className="flex items-center gap-3.5 py-3 hover:opacity-75">
      <span className="icon-circle"><Icon name={icon} /></span>
      <span className="flex-1 text-[14px] font-medium">{title}</span>
      <Icon name="chevronRight" className="h-4 w-4 text-zinc-400" />
    </Link>
  );
}

/** Only shown when another currency is in use: with one currency there is nothing to convert. */
function ExchangeRates() {
  const { data: rates } = useRates();
  const sync = useAction(() => api("/api/rates/sync", { method: "POST" }));
  if (!rates?.currencies.length) return null;
  return (
    <Section title="Exchange rates">
      <div className="space-y-5">
        <div className="flex items-start gap-3.5">
          <span className="icon-circle"><Icon name="swap" /></span>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-medium">{!rates.enabled ? "Automatic updates are off" : rates.checked_at ? `Updated ${ago(rates.checked_at)}` : "Not updated yet"}</div>
            <div className="muted mt-0.5 text-xs">Converted to {rates.home}</div>
          </div>
          {rates.enabled && <button className="btn btn-primary shrink-0" disabled={sync.isPending} onClick={() => sync.mutate()}>{sync.isPending ? "Updating…" : "Update now"}</button>}
        </div>
        <ul className="space-y-2 text-[13px]">
          {rates.currencies.map((c) => (
            <li key={c.currency} className="flex items-baseline justify-between gap-4">
              <span className="font-medium">{c.currency}</span>
              <span className={cx("text-right", c.error || !c.latest ? "text-red-600" : "muted")}>{c.latest ? `Rates to ${fmtDate(c.latest)}` : "No rate, counted one for one"}{c.error && ` · ${c.error}`}</span>
            </li>
          ))}
        </ul>
        <ErrorNote error={sync.error} />
        <p className="muted text-xs">Daily rates from frankfurter.dev. Only currency codes and dates are sent.</p>
      </div>
    </Section>
  );
}

export default function Settings() {
  const { data: me } = useMe();
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [currency, setCurrency] = useState("");
  const [saved, setSaved] = useState(false);
  const [theme, setThemeState] = useState<Theme>(getTheme());

  const system = useQuery({ queryKey: ["system"], queryFn: () => api<System>("/api/system") });
  const backup = useAction(() => api<{ file?: string }>("/api/system/backup", { method: "POST" }));
  const profile = useAction(() => api("/api/me", { method: "PATCH", body: { first_name: first, last_name: last, currency } }), () => setSaved(true));
  useEffect(() => { if (me) { setFirst(me.first_name ?? ""); setLast(me.last_name ?? ""); setCurrency(me.currency); } }, [me]);
  if (!me) return <PageSkeleton />;
  const sys = system.data;

  const themes: { v: Theme; label: string; icon: string }[] = [{ v: "light", label: "Light", icon: "sun" }, { v: "dark", label: "Dark", icon: "moon" }, { v: "system", label: "System", icon: "monitor" }];

  return (
    <div className="page">
      <PageHero label="Settings · Last backup" value={!sys ? "…" : sys.backups.latest[0] ? ago(sys.backups.latest[0].modified).replace(/^./, (c) => c.toUpperCase()) : "Never"}
        facts={sys ? [{ label: "Backups kept", value: String(sys.backups.count) }] : []}
        actions={<button className="hero-btn hero-btn-main" disabled={backup.isPending} onClick={() => backup.mutate(undefined, { onSuccess: () => system.refetch() })}>{backup.isPending ? "Backing up…" : "Back up now"}</button>} />

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <div className="page min-w-0">
      <Section title="Appearance">
        <div className="grid grid-cols-3 gap-3">
          {themes.map((t) => (
            <button key={t.v} onClick={() => { setTheme(t.v); setThemeState(t.v); }} aria-pressed={theme === t.v}
              className={cx("flex flex-col items-center gap-2 rounded-xl border px-3 py-4 text-[13px] font-medium transition", theme === t.v ? "border-accent bg-tint text-accent" : "border-transparent bg-soft text-zinc-600 hover:bg-tint-strong")}>
              <Icon name={t.icon} className="h-5 w-5" />{t.label}
            </button>
          ))}
        </div>
      </Section>

      <form className="card" onSubmit={(e: FormEvent) => { e.preventDefault(); setSaved(false); profile.mutate(); }}>
        <div className="card-head"><h2 className="section-title">Profile</h2></div>
        <div className="card-body space-y-5">
          <div className="grid grid-cols-2 gap-4">
            <Field label="First name"><input className="input" value={first} onChange={(e) => setFirst(e.target.value)} /></Field>
            <Field label="Last name"><input className="input" value={last} onChange={(e) => setLast(e.target.value)} /></Field>
          </div>
          <Field label="Home currency"><input className="input w-28 uppercase" maxLength={3} minLength={3} required value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} /></Field>
          <ErrorNote error={profile.error} />
          <div className="flex items-center gap-3"><button className="btn btn-primary" disabled={profile.isPending}>Save</button>{saved && <span className="text-sm text-emerald-700">Saved</span>}</div>
        </div>
      </form>

      <Section title="Data">
        {!sys ? <div className="skeleton h-24 w-full" /> : (
          <div className="space-y-6">
            <div className="flex items-start gap-3.5">
              <span className="icon-circle"><Icon name="database" /></span>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-medium">PostgreSQL · {sys.database.name}</div>
                <div className="muted mt-0.5 break-all text-xs">{sys.database.local ? "This computer" : "Hosted"} · {sys.database.host}:{sys.database.port}</div>
                <div className="muted mt-0.5 text-xs">{sys.counts.accounts} accounts · {sys.counts.transactions.toLocaleString()} transactions</div>
              </div>
            </div>
            <div className="flex items-start gap-3.5">
              <span className="icon-circle"><Icon name="shield" /></span>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-medium">{sys.backups.latest[0] ? `Last backup ${ago(sys.backups.latest[0].modified)}` : "No backups yet"}</div>
                <div className="muted mt-0.5 break-all text-xs">{sys.backups.dir}{sys.backups.mirror ? ` + ${sys.backups.mirror}` : ""}</div>
                {sys.backups.latest[0] && <div className="muted mt-0.5 text-xs">{sys.backups.count} saved · latest {size(sys.backups.latest[0].size)}</div>}
              </div>
            </div>
            <ErrorNote error={backup.error} />
            <p className="muted text-xs">Schedule automatic backups, add a second folder, or move the database: see docs/DATABASE.md.</p>
          </div>
        )}
      </Section>
      </div>
      <div className="page min-w-0">
      <section className="card overflow-hidden">
        <div className="card-head"><h2 className="section-title">Tools</h2></div>
        <div className="rows">
          <LinkRow to="/settings/import" icon="upload" title="Import transactions (CSV)" />
          <LinkRow to="/settings/categories" icon="categories" title="Categories, merchants & tags" />
          <LinkRow to="/settings/rules" icon="filter" title="Rules" />
          <LinkRow to="/review" icon="edit" title="Review transactions" />
        </div>
      </section>

      <ExchangeRates />
      </div>
      </div>
    </div>
  );
}
