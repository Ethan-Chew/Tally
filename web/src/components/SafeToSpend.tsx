import { Link } from "react-router-dom";
import { useForecast } from "../hooks";
import type { Forecast } from "../api";
import { cx, fmtDate, money } from "../lib";
import { Icon } from "./Icon";
import { BigMoney, Skeleton } from "./ui";

const day = (d: string) => fmtDate(d, { day: "numeric", month: "short" });

/** What the safe-to-spend number means, in a sentence. */
export const safeText = (f: Forecast) => {
  const until = f.payday ? `before ${f.payday.name} on ${day(f.payday.date)}` : `until ${day(f.safe_until)}`;
  const kept = f.buffer > 0 ? ` and ${money(f.buffer, f.currency, { maximumFractionDigits: 0 })} is kept aside` : "";
  return f.safe_to_spend < 0 ? `Short by ${money(-f.safe_to_spend, f.currency)} ${until}, once known bills are paid${kept}.` : `What's left ${until}, once known bills are paid${kept}.`;
};

/** Home's summary of the forecast. */
export function SafeToSpend() {
  const { data: f } = useForecast();
  if (f && !f.accounts.length) return null; // no cash or card account: nothing to work it out from
  const late = f?.events.filter((e) => e.late && e.amount < 0) ?? [];
  return (
    <Link to="/forecast" className="card flex items-center gap-4 px-5 py-5 transition hover:bg-soft sm:px-7">
      <div className="min-w-0 flex-1">
        <div className="eyebrow">Safe to spend</div>
        {!f ? <Skeleton className="mt-2 h-8 w-40" /> : (
          <>
            <div className={cx("stat mt-1", f.safe_to_spend < 0 && "!text-red-600")}><BigMoney value={Math.max(0, f.safe_to_spend)} currency={f.currency} /></div>
            <p className="muted mt-1 text-[13px]">{safeText(f)}</p>
            {late.length > 0 && <p className="mt-1 text-[13px] text-amber-700">Overdue: {late.map((e) => e.name).join(", ")}</p>}
          </>
        )}
      </div>
      <Icon name="chevronRight" className="h-4 w-4 shrink-0 text-zinc-400" />
    </Link>
  );
}
