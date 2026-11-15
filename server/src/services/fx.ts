import { eq, or } from "drizzle-orm";
import { db } from "../db/client.js";
import { exchange_rates } from "../db/schema.js";

/**
 * Converts amounts into the home currency.
 *
 * Mirrors how the original app resolved rates: use the nearest rate on/before the
 * date, else the nearest after it, else 1. Also falls back to the inverse of a
 * reverse-direction rate.
 */
export interface Fx {
  rate(currency: string | null, date: string): number;
  convert(amount: number, currency: string | null, date: string): number;
}

export async function loadFx(home: string): Promise<Fx> {
  const rows = await db
    .select({ from: exchange_rates.from_currency, to: exchange_rates.to_currency, rate: exchange_rates.rate, date: exchange_rates.date })
    .from(exchange_rates)
    .where(or(eq(exchange_rates.to_currency, home), eq(exchange_rates.from_currency, home)));
  const byCurrency = new Map<string, { date: string; rate: number | null }[]>();
  for (const r of rows) {
    if (r.from === r.to) continue;
    const direct = r.to === home;
    const list = byCurrency.get(direct ? r.from : r.to) ?? [];
    list.push({ date: r.date, rate: direct ? r.rate : r.rate === 0 ? null : 1 / r.rate });
    byCurrency.set(direct ? r.from : r.to, list);
  }
  for (const list of byCurrency.values()) list.sort((a, b) => a.date.localeCompare(b.date));

  const rate = (currency: string | null, date: string) => {
    if (!currency || currency === home) return 1;
    const list = byCurrency.get(currency);
    if (!list?.length) return 1;
    // last rate on or before the date (binary search); before the first rate, the first one
    let lo = 0, hi = list.length - 1, at = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid]!.date <= date) { at = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return list[at < 0 ? 0 : at]!.rate ?? 1;
  };
  return { rate, convert: (amount, currency, date) => amount * rate(currency, date) };
}
