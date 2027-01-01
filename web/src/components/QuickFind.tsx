import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, qs, type EntriesResponse } from "../api";
import { useAccounts } from "../hooks";
import { cx, fmtDate, money, TYPE_ICONS, TYPE_LABELS } from "../lib";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";

const PAGES = [
  { to: "/", label: "Home", icon: "home" }, { to: "/accounts", label: "Accounts", icon: "accounts" }, { to: "/transactions", label: "Activity", icon: "transactions" },
  { to: "/budgets", label: "Budget", icon: "budgets" }, { to: "/forecast", label: "Forecast", icon: "coin" }, { to: "/calendar", label: "Calendar", icon: "calendar" },
  { to: "/recurring", label: "Recurring", icon: "repeat" }, { to: "/reports", label: "Reports", icon: "trend" }, { to: "/review", label: "Review", icon: "edit" },
  { to: "/settings/rules", label: "Rules", icon: "filter" }, { to: "/settings/import", label: "Import CSV", icon: "upload" },
  { to: "/settings/categories", label: "Categories, merchants and tags", icon: "categories" }, { to: "/settings", label: "Settings", icon: "settings" },
];

interface Item { id: string; label: string; hint?: string; icon: string; run: () => void }

/** Jump to any page, account or transaction (⌘K / Ctrl+K). On phones it is also the menu. */
export function QuickFind({ onClose, onTransfer }: { onClose: () => void; onTransfer: () => void }) {
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const text = q.trim().toLowerCase();
  const [asked, setAsked] = useState("");
  useEffect(() => { const t = setTimeout(() => setAsked(text), 200); return () => clearTimeout(t); }, [text]);
  const accounts = useAccounts().data?.accounts ?? [];
  const found = useQuery({
    queryKey: ["entries", "find", asked], enabled: asked.length > 1, placeholderData: keepPreviousData,
    queryFn: () => api<EntriesResponse>(`/api/entries${qs({ q: asked, per_page: 5 })}`),
  });

  const go = (to: string) => () => { onClose(); nav(to); };
  const has = (s: string) => s.toLowerCase().includes(text);
  const items: Item[] = [
    ...PAGES.filter((p) => has(p.label)).map((p) => ({ id: p.to, label: p.label, icon: p.icon, run: go(p.to) })),
    ...(has("Transfer") ? [{ id: "transfer", label: "Transfer", icon: "swap", run: () => { onClose(); onTransfer(); } }] : []),
    ...(text ? accounts.filter((a) => has(a.name)).map((a) => ({ id: a.id, label: a.name, hint: TYPE_LABELS[a.accountable_type], icon: TYPE_ICONS[a.accountable_type] ?? "accounts", run: go(`/accounts/${a.id}`) })) : []),
    ...(text.length > 1 && asked.length > 1 ? (found.data?.rows ?? []).map((e) => ({
      id: e.id, label: e.name, hint: `${fmtDate(e.date, { day: "numeric", month: "short" })} · ${money(Math.abs(e.amount), e.currency)}`, icon: "transactions", run: go(`/transactions${qs({ q: e.name })}`),
    })) : []),
    ...(text ? [{ id: "all", label: `Search transactions for “${q.trim()}”`, icon: "search", run: go(`/transactions${qs({ q: q.trim() })}`) }] : []),
  ];
  const cur = Math.min(at, items.length - 1);

  return (
    <Sheet title="Go to" onClose={onClose} top={<div className="hero-pills flex h-11 min-w-0 flex-1 items-center gap-2.5 !px-4">
      <Icon name="search" className="h-[18px] w-[18px] shrink-0" />
      <input
        className="amount-input min-w-0 flex-1 bg-transparent text-[15px] outline-none" type="search" autoFocus={window.matchMedia("(pointer: fine)").matches} placeholder="Find a page or transaction" aria-label="Find a page, account or transaction" value={q}
        onChange={(e) => { setQ(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt(Math.min(cur + 1, items.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(cur - 1, 0)); }
          if (e.key === "Enter") { e.preventDefault(); items[cur]?.run(); }
        }}
      />
    </div>}>
      <ul className="-m-2 sm:min-h-[420px]">
        {items.map((i, n) => (
          <li key={i.id}>
            <button onClick={i.run} onMouseMove={() => n !== cur && setAt(n)} className={cx("flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-[14px]", n === cur && "bg-surface")}>
              <span className="icon-circle"><Icon name={i.icon} /></span><span className="truncate">{i.label}</span>
              {i.hint && <span className="muted ml-auto shrink-0 text-xs tabular-nums">{i.hint}</span>}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
