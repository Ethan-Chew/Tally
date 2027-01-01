import { Fragment, lazy, Suspense, useEffect, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigationType } from "react-router-dom";
import { ApiError } from "./api";
import { useHiddenRecurringMove } from "./hiddenRecurring";
import { useMe } from "./hooks";
import { TransactionModal, TransferModal } from "./components/EntryForms";
import { Asker } from "./components/Sheet";
import { HeroSlot } from "./components/Hero";
import { Icon } from "./components/Icon";
import { QuickFind } from "./components/QuickFind";
import { PageSkeleton } from "./components/ui";
import { isHidden, setHidden } from "./privacy";
import { useGlide, useHeaderHeight } from "./motion";
import { isDark, setTheme } from "./theme";
import { cx } from "./lib";

// One chunk per page (recharts only loads with the pages that draw charts).
const loaders = {
  "/": () => import("./pages/Dashboard"),
  "/accounts": () => import("./pages/Accounts"),
  "/accounts/:id": () => import("./pages/AccountDetail"),
  "/transactions": () => import("./pages/Transactions"),
  "/calendar": () => import("./pages/Calendar"),
  "/budgets": () => import("./pages/Budgets"),
  "/cashflow": () => import("./pages/CashFlow"),
  "/reports": () => import("./pages/Reports"),
  "/reports/income": () => import("./pages/Reports"),
  "/recurring": () => import("./pages/Recurring"),
  "/forecast": () => import("./pages/Forecast"),
  "/review": () => import("./pages/Review"),
  "/settings": () => import("./pages/Settings"),
  "/settings/rules": () => import("./pages/Rules"),
  "/settings/import": () => import("./pages/Import"),
  "/settings/categories": () => import("./pages/Manage"),
} as const;
const pages = Object.fromEntries(Object.entries(loaders).map(([k, l]) => [k, lazy(l)])) as unknown as Record<keyof typeof loaders, React.ComponentType>;

const NAV = [
  { to: "/", label: "Home", icon: "home", also: [] },
  { to: "/transactions", label: "Activity", icon: "transactions", also: ["/review"] },
  { to: "/budgets", label: "Budget", icon: "budgets", also: [] },
  { to: "/forecast", label: "Plan", icon: "calendar", also: ["/calendar", "/recurring"] },
  { to: "/reports", label: "Reports", icon: "trend", also: ["/cashflow"] },
  { to: "/accounts", label: "Accounts", icon: "accounts", also: [] },
];
const TABS = NAV.slice(0, 4); // phones: two either side of the add button; the rest is in the menu
/** Pages whose header holds a chart keep its height while they load. */
const TALL = ["/", "/budgets"];
const isOn = (n: (typeof NAV)[number], path: string) => (n.to === "/" ? path === "/" : [n.to, ...n.also].some((p) => path === p || path.startsWith(`${p}/`)));

const warm = (to: string) => loaders[to as keyof typeof loaders]?.();

export default function App() {
  const me = useMe();
  const loc = useLocation();
  const how = useNavigationType();
  const [, bump] = useState(0); // re-render the whole tree when the privacy flag flips
  const hidden = isHidden();
  const toggleHidden = () => { setHidden(!isHidden()); bump((n) => n + 1); };
  const dark = isDark();
  const toggleTheme = () => { setTheme(isDark() ? "light" : "dark"); bump((n) => n + 1); };

  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState<"find" | "add" | "transfer" | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const tall = TALL.includes(loc.pathname) || loc.pathname.startsWith("/accounts/");

  useHiddenRecurringMove();
  useHeaderHeight(slot);
  const menu = useGlide<HTMLElement>(), tabs = useGlide<HTMLElement>();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setOpen((o) => (o ? o : "find")); }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("keydown", onKey); };
  }, []);
  // a newly opened page starts at the top; Back keeps the browser's own position
  useEffect(() => { if (how !== "POP") window.scrollTo(0, 0); }, [loc.pathname, how]);

  // once the first page is up, fetch the other pages' code in the background
  useEffect(() => {
    const run = () => Object.values(loaders).forEach((l) => l());
    const w = window as any;
    const id = w.requestIdleCallback ? w.requestIdleCallback(run) : window.setTimeout(run, 800);
    return () => (w.cancelIdleCallback ? w.cancelIdleCallback(id) : clearTimeout(id));
  }, []);

  if (me.isLoading) return <div className="p-10"><PageSkeleton /></div>;
  if (me.error) {
    const msg = me.error instanceof ApiError ? me.error.message : "Can't reach the server";
    return <div className="mx-auto max-w-md p-10 text-center text-sm text-red-600">{msg}</div>;
  }

  return (
    <HeroSlot.Provider value={slot}>
      <header className={cx("sticky top-0 z-30", scrolled && "hero")}>
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-3 px-4 sm:px-6 md:px-10" style={{ color: "var(--hero-ink)" }}>
          <button onClick={() => setOpen("find")} className="hero-icon md:hidden" aria-label="Menu and search"><Icon name="grid" /></button>
          <Link to="/" className="flex items-center gap-2.5 max-md:mx-auto">
            <img src="/favicon.svg" alt="" className="h-7 w-7" /><span className="text-[15px] font-semibold tracking-tight md:hidden lg:inline">Tally</span>
          </Link>
          <nav ref={menu} className="hero-pills mx-auto hidden md:inline-flex" aria-label="Main">
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} onMouseEnter={() => warm(n.to)} aria-current={isOn(n, loc.pathname) ? "page" : undefined} className={cx("hero-pill", isOn(n, loc.pathname) && "hero-pill-on")}>{n.label}</Link>
            ))}
          </nav>
          <div className="flex items-center gap-1.5">
            <button onClick={() => setOpen("find")} className="hero-icon max-md:hidden" aria-label="Search" title="Search (⌘K)"><Icon name="search" /></button>
            <button onClick={toggleTheme} className="hero-icon max-md:hidden" aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"}><Icon name={dark ? "sun" : "moon"} /></button>
            <button onClick={toggleHidden} className="hero-icon" aria-pressed={hidden} aria-label={hidden ? "Show amounts" : "Hide amounts"} title={hidden ? "Show amounts" : "Hide amounts"}><Icon name={hidden ? "eyeOff" : "eye"} /></button>
            <Link to="/settings" className="hero-icon max-md:hidden" aria-label="Settings" title="Settings"><Icon name="settings" /></Link>
          </div>
        </div>
      </header>
      <div className={cx("hero -mt-16 pb-12 pt-16", tall ? "min-h-[440px]" : ["/forecast", "/calendar", "/recurring", "/cashflow", "/reports", "/reports/income"].includes(loc.pathname) ? "min-h-[300px]" : "min-h-[200px]")}><div ref={setSlot} className="hero-slot mx-auto w-full max-w-6xl px-4 sm:px-6 md:px-10" /></div>

      <main className="relative -mt-6 min-w-0 rounded-t-3xl bg-page">
        <div className="mx-auto w-full max-w-6xl px-4 pb-32 pt-6 sm:px-6 md:px-10 md:pb-16 md:pt-8">
          <Suspense fallback={<PageSkeleton />}>
            <Routes>
              {(Object.keys(pages) as (keyof typeof loaders)[]).map((path) => {
                const Page = pages[path];
                // a search picked from the menu while already on Activity has to start the page afresh
                return <Route key={path} path={path} element={<Page key={path === "/transactions" ? loc.search : undefined} />} />;
              })}
              <Route path="/import" element={<Navigate to="/settings/import" replace />} />
              <Route path="/manage" element={<Navigate to="/settings/categories" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </div>
      </main>

      {/* phone: floating tab bar with add in the middle */}
      <nav ref={tabs} className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 flex items-center rounded-full border border-zinc-200 bg-page p-1.5 shadow-sm md:hidden" aria-label="Main">
        {TABS.map((n, i) => (
          <Fragment key={n.to}>
            {i === 2 && <button onClick={() => setOpen("add")} className="btn-primary mx-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-full" aria-label="Add transaction"><Icon name="plus" className="h-5 w-5" /></button>}
            <Link to={n.to} aria-current={isOn(n, loc.pathname) ? "page" : undefined} className={cx("flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-full py-1.5 text-[11px] font-medium", isOn(n, loc.pathname) ? "pill-on text-accent [--pill:var(--color-tint)]" : "text-zinc-500")}>
              <Icon name={n.icon} className="h-5 w-5" />{n.label}
            </Link>
          </Fragment>
        ))}
      </nav>

      {open === "find" && <QuickFind onClose={() => setOpen(null)} onTransfer={() => setOpen("transfer")} />}
      {open === "add" && <TransactionModal onClose={() => setOpen(null)} />}
      {open === "transfer" && <TransferModal onClose={() => setOpen(null)} />}
      <Asker />
    </HeroSlot.Provider>
  );
}
