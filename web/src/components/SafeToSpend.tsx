import { useForecast } from "../hooks";
import type { Forecast } from "../api";
import { fmtDate, money } from "../lib";
import { Tile } from "./ui";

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
  const late = f?.events.filter((e) => e.late && e.amount < 0) ?? [];
  if (f && !f.accounts.length) return <Tile to="/forecast" label="Safe to spend" value="Not ready" note="Add a cash or card account to work it out." />;
  return (
    <Tile to="/forecast" label="Safe to spend" bad={!!f && f.safe_to_spend < 0} value={f && money(Math.max(0, f.safe_to_spend), f.currency, { maximumFractionDigits: 0 })} note={f ? safeText(f) : ""}>
      {late.length > 0 && <p className="mt-1 text-[13px] text-amber-700">Overdue: {late.map((e) => e.name).join(", ")}</p>}
    </Tile>
  );
}
