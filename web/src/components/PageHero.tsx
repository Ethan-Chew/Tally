import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { cx } from "../lib";
import { useGlide } from "../motion";
import { Hero } from "./Hero";
import { Icon } from "./Icon";

/** Chart colours on the gradient. */
export const INK = { line: "var(--hero-line)", text: "var(--hero-muted)" };
export const HERO_TICK = { fontSize: 11, fill: INK.text };

type Fact = { label: string; value: ReactNode; note?: string; to?: string };

/**
 * The gradient header of a page, built like Home's: the one number the page is about, how it is going, the facts behind it,
 * a picture of it, then the controls. What is shown here is not repeated further down.
 */
export function PageHero({ label, back, value, title, chips = [], facts = [], chart, controls, actions, dim }: {
  label?: string; back?: { to: string; label: string }; value?: ReactNode; title?: string; chips?: (ReactNode | false | null | undefined)[]; facts?: Fact[];
  chart?: ReactNode; controls?: ReactNode; actions?: ReactNode; dim?: boolean;
}) {
  const row = !!(controls || chart); // short headers keep their buttons beside the title
  const buttons = actions && <div className="flex flex-wrap items-center gap-2 sm:ml-auto">{actions}</div>;
  const shown = chips.filter(Boolean);
  return (
    <Hero>
      <div className={cx("pt-6 transition-opacity md:pt-8", dim && "opacity-60")}>
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
          <div className="flex min-w-0 items-center gap-4">
            {back && <Link to={back.to} className="hero-icon" aria-label={back.label} title={back.label}><Icon name="chevronLeft" /></Link>}
            <div className="min-w-0">
              {title ? <h1 className="text-[32px] font-semibold leading-tight tracking-tight sm:text-[40px]">{title}</h1> : (
                <>
                  <h1 className="hero-muted text-[13px]">{label}</h1>
                  <div className="mt-1 text-[40px] font-semibold leading-tight tracking-tight tabular-nums sm:text-[52px]">{value}</div>
                </>
              )}
              {shown.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{shown.map((c, i) => <span key={i} className="hero-chip">{c}</span>)}</div>}
            </div>
          </div>
          {(facts.length > 0 || (!row && actions)) && <div className={cx("flex flex-wrap items-center gap-x-8 gap-y-5", row && "w-full sm:w-auto")}>
          {facts.length > 0 && (
            <dl className="grid w-full gap-4 sm:w-auto sm:gap-8" style={{ gridTemplateColumns: `repeat(${facts.length}, minmax(0, auto))` }}>
              {facts.map((s) => (
                <div key={s.label} className="min-w-0">
                  <dt className="hero-muted truncate text-xs">{s.label}</dt>
                  <dd className={cx("mt-1 text-[14px] font-semibold tabular-nums sm:text-[18px]", typeof s.value === "string" && "truncate")}>{s.to ? <Link to={s.to} className="hero-link">{s.value}</Link> : s.value}</dd>
                  {s.note && <dd className="hero-muted mt-0.5 truncate text-xs">{s.note}</dd>}
                </div>
              ))}
            </dl>
          )}
          {!row && buttons}
          </div>}
        </div>
        {chart && <div className="wipe mt-4 h-36 sm:h-44">{chart}</div>}
        {row && (controls || actions) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            {controls}
            {buttons}
          </div>
        )}
      </div>
    </Hero>
  );
}

export function HeroPills<T extends string>({ value, options, onChange }: { value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  const ref = useGlide<HTMLDivElement>();
  return <div ref={ref} className="hero-pills">{options.map((o) => <button type="button" key={o.value} aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cx("hero-pill", value === o.value && "hero-pill-on")}>{o.label}</button>)}</div>;
}

export function HeroSelect<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  return <select className="hero-btn hero-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
}

/** Step through months. */
export function MonthNav({ label, onPrev, onNext }: { label: string; onPrev: () => void; onNext: () => void }) {
  return (
    <div className="flex items-center gap-1">
      <button className="hero-icon" onClick={onPrev} aria-label="Previous month"><Icon name="chevronLeft" /></button>
      <div className="min-w-32 text-center text-[13px] font-medium">{label}</div>
      <button className="hero-icon" onClick={onNext} aria-label="Next month"><Icon name="chevronRight" /></button>
    </div>
  );
}

function Tabs({ label, tabs }: { label: string; tabs: { to: string; label: string; end?: boolean }[] }) {
  const ref = useGlide<HTMLElement>(label);
  return <nav ref={ref} className="hero-pills" aria-label={label}>{tabs.map((t) => <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => cx("hero-pill", isActive && "hero-pill-on")}>{t.label}</NavLink>)}</nav>;
}
/** The three views of the Reports area. */
export const ReportTabs = () => <Tabs label="Reports" tabs={[{ to: "/cashflow", label: "Cash flow" }, { to: "/reports", label: "Spending", end: true }, { to: "/reports/income", label: "Income" }]} />;
/** The three views of what is coming up. */
export const PlanTabs = () => <Tabs label="Plan" tabs={[{ to: "/forecast", label: "Forecast" }, { to: "/calendar", label: "Calendar" }, { to: "/recurring", label: "Recurring" }]} />;
