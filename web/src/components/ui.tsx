import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { cx, moneyParts } from "../lib";
import { useGlide } from "../motion";
import { Icon, categoryIconName, specificIconName } from "./Icon";

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="muted mt-1 block text-xs">{hint}</span>}
    </label>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className="rounded-lg bg-red-50 td text-sm text-red-700">{(error as Error).message}</p>;
}

export function Spinner() {
  return <div className="muted p-10 text-center text-sm">Loading…</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="muted px-6 py-12 text-center text-sm">{children}</div>;
}

export function Progress({ value, max, over }: { value: number; max: number; over?: boolean }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0; // nothing to measure against -> empty track
  const isOver = over ?? (max > 0 && value > max);
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100">
      <div className={cx("bar h-full rounded-full", isOver ? "bg-red-500" : "bg-accent")} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Pills<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const ref = useGlide<HTMLDivElement>();
  return (
    <div ref={ref} className="relative inline-flex rounded-full bg-soft p-1">
      {options.map((o) => (
        <button type="button"
          key={o.value}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx("whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium transition", value === o.value ? "pill-on text-accent" : "text-zinc-500 hover:text-zinc-900")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Dot({ color }: { color: string | null }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color ?? "#9ca3af" }} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton", className)} />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-8" aria-busy="true" aria-label="Loading">
      <div><Skeleton className="h-8 w-48" /><Skeleton className="mt-3 h-4 w-64" /></div>
      <Skeleton className="h-72 w-full !rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-52 !rounded-2xl" /><Skeleton className="h-52 !rounded-2xl" /></div>
    </div>
  );
}

/** Calls `onVisible` when scrolled near the bottom. Used for load-as-you-scroll lists. */
export function LoadMore({ onVisible, loading, hasMore }: { onVisible: () => void; loading: boolean; hasMore: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && !loading && onVisible(), { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [onVisible, loading, hasMore]);
  if (!hasMore) return null;
  return (
    <div ref={ref} className="muted flex justify-center border-t border-zinc-100 py-5 text-[13px]">
      {loading ? "Loading more…" : <button className="btn" onClick={onVisible}>Load more</button>}
    </div>
  );
}

/** Hero balance: the cents are set smaller, like a bank statement. */
export function BigMoney({ value, currency, className, centsClass = "text-zinc-400" }: { value: number; currency: string; className?: string; centsClass?: string }) {
  const { main, cents } = moneyParts(value, currency);
  return (
    <span className={cx("tabular-nums tracking-tight", className)}>
      {main}
      {cents && <span className={cx("text-[0.55em] font-medium", centsClass)}>{cents}</span>}
    </span>
  );
}

/** A category's own colour as a soft fill with readable text, in light and dark. */
export const catColors = (color: string) => ({
  background: `color-mix(in srgb, ${color} 24%, var(--color-surface))`,
  color: `color-mix(in srgb, ${color} 40%, var(--color-zinc-900))`,
});

/** Category icon in a circle: teal, or solid in the category's colour when given. `transfer` shows a swap icon. */
export function CatBadge({ name, icon, color, transfer, size = "md" }: { name: string | null; icon?: string | null; color?: string | null; transfer?: boolean; size?: "xs" | "sm" | "md" }) {
  const box = { xs: "h-6 w-6", sm: "h-8 w-8", md: "h-9 w-9" }[size];
  return (
    <span className={cx("flex shrink-0 items-center justify-center rounded-full", !color && "bg-tint text-accent", box)} style={color ? { background: `color-mix(in srgb, ${color} 78%, #000)`, color: "#f5f4ef" } : undefined} aria-hidden="true">
      <Icon name={transfer ? "swap" : color ? specificIconName(icon, name) : categoryIconName(icon, name)} className={size === "xs" ? "h-3.5 w-3.5" : "h-4 w-4"} />
    </span>
  );
}

/** A tiny trend line with a dashed baseline at the starting value, like the account rows in Monarch. */
export function Sparkline({ values, good = true, className }: { values: number[] | null | undefined; good?: boolean; className?: string }) {
  if (!values || values.length < 2) return <div className={cx("h-8 w-28", className)} />;
  const w = 112, h = 32, pad = 3;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => (i / (values.length - 1)) * w;
  const y = (v: number) => h - pad - ((v - min) / span) * (h - pad * 2);
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={cx("h-8 w-28", className)} aria-hidden="true">
      <line x1="0" x2={w} y1={y(values[0]!)} y2={y(values[0]!)} stroke="var(--chart-line)" strokeDasharray="3 3" />
      <path d={d} fill="none" stroke={good ? "#10b981" : "#ef4444"} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Keep only what can be part of a money amount: digits, one decimal point, at most 2 decimals, optionally a leading minus. */
export function cleanAmount(raw: string, allowNegative = false): string {
  const neg = allowNegative && raw.trim().startsWith("-");
  let t = raw.replace(/[^0-9.]/g, "");
  const dot = t.indexOf(".");
  if (dot >= 0) t = t.slice(0, dot + 1) + t.slice(dot + 1).replace(/\./g, "");
  let [int = "", dec] = t.split(".");
  int = int.replace(/^0+(?=\d)/, "").slice(0, 9);
  const out = dec === undefined ? int : `${int || "0"}.${dec.slice(0, 2)}`;
  return neg ? `-${out}` : out;
}

/** A number box that cannot hold anything but an amount: typing or pasting letters, symbols or a third decimal does nothing, and the phone shows the numeric keypad. */
export function MoneyInput({ value, onChange, onBlur, currency, allowNegative, invalid, autoFocus, label, id }: {
  value: string; onChange: (v: string) => void; onBlur?: () => void; currency?: string; allowNegative?: boolean; invalid?: boolean; autoFocus?: boolean; label?: string; id?: string;
}) {
  const input = (
    <input
      id={id} type="text" inputMode="decimal" autoComplete="off" autoFocus={autoFocus} aria-label={label ?? "Amount"} aria-invalid={invalid || undefined} placeholder="0.00" value={value}
      onChange={(e) => onChange(cleanAmount(e.target.value, allowNegative))}
      onBlur={() => {
        const n = Number(value);
        if (value !== "" && Number.isFinite(n)) onChange(n.toFixed(2)); // 12.5 -> 12.50
        else if (value === "-" || value === ".") onChange("");
        onBlur?.();
      }}
      className="w-full min-w-0 bg-transparent text-[14px] tabular-nums outline-none placeholder:text-zinc-300"
    />
  );
  return (
    <div className={cx(
      "flex h-10 items-center gap-2 rounded-xl border bg-white px-3 transition focus-within:ring-4",
      invalid ? "border-red-400 focus-within:border-red-500 focus-within:ring-red-500/10" : "border-zinc-200 focus-within:border-accent focus-within:ring-accent/10",
    )}>
      {currency && <span className="muted shrink-0 text-xs font-medium">{currency}</span>}
      {input}
    </div>
  );
}

/** A headline number that opens the page behind it. Home's top row is made of these. */
export function Tile({ to, label, value, note, bad, children }: { to: string; label: string; value?: ReactNode; note: string; bad?: boolean; children?: ReactNode }) {
  return (
    <Link to={to} className="card block p-5 transition hover:bg-soft sm:p-6">
      <div className="flex items-center justify-between gap-3 text-[13px] text-zinc-500">{label}<Icon name="chevronRight" className="h-4 w-4 shrink-0" /></div>
      {value === undefined ? <Skeleton className="mt-2 h-8 w-32" /> : <div className={cx("mt-1 text-[26px] font-semibold leading-tight tracking-tight tabular-nums", bad && "text-red-600")}>{value}</div>}
      <p className="muted mt-1 text-[13px]">{note}</p>
      {children}
    </Link>
  );
}

/** The look of every chart tooltip. Without `itemStyle`, bars and slices get black text, which dark mode hides. */
export const TIP = {
  contentStyle: { borderRadius: 10, fontSize: 12, border: "1px solid var(--chart-line)", boxShadow: "none", background: "var(--color-white)", color: "var(--color-zinc-900)" },
  itemStyle: { color: "var(--color-zinc-900)" },
};

const tone = (name: string, pct: number) => `color-mix(in srgb, var(--color-${name}) ${pct}%, var(--color-surface))`;
/** Chart colours by rank: the kit's order (as on Home), then softer versions of it for long lists. */
const SERIES = ["var(--color-brand)", "var(--color-apricot)", "var(--color-orchid)", "var(--color-zinc-500)", tone("brand", 55), tone("apricot", 55), tone("orchid", 55), "var(--color-zinc-400)", tone("brand", 30), tone("apricot", 30), tone("orchid", 30), "var(--color-zinc-300)"];
export const seriesColor = (i: number) => SERIES[i] ?? "var(--color-zinc-200)";

/** A list line: icon, name over detail, amount. */
export function Row({ icon, title, sub, children }: { icon: string; title: ReactNode; sub: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3.5 py-3">
      <span className="icon-circle !h-9 !w-9"><Icon name={icon} className="h-4 w-4" /></span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-medium">{title}</div>
        <div className="muted mt-0.5 truncate text-xs">{sub}</div>
      </div>
      <div className="shrink-0 text-right text-[14px] font-semibold tabular-nums">{children}</div>
    </div>
  );
}
