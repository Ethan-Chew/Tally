import { NavLink } from "react-router-dom";
import { cx } from "../lib";

type Tab = { to: string; label: string; end?: boolean };
const REPORTS: Tab[] = [
  { to: "/cashflow", label: "Cash Flow" },
  { to: "/reports", label: "Spending", end: true },
  { to: "/reports/income", label: "Income" },
];
const PLAN: Tab[] = [
  { to: "/forecast", label: "Forecast" },
  { to: "/calendar", label: "Calendar" },
  { to: "/recurring", label: "Recurring" },
];

function Tabs({ label, tabs }: { label: string; tabs: Tab[] }) {
  return (
    <nav className="-mt-2 flex gap-6 border-b border-zinc-200" aria-label={label}>
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => cx("-mb-px border-b-2 pb-3 text-sm font-medium transition-colors", isActive ? "border-accent text-accent" : "border-transparent text-zinc-500 hover:text-zinc-900")}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}

/** The three views of the Reports area. */
export const ReportTabs = () => <Tabs label="Reports" tabs={REPORTS} />;
/** The three views of what is coming up. */
export const PlanTabs = () => <Tabs label="Plan" tabs={PLAN} />;
