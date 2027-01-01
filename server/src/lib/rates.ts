import { addDays } from "./util.js";

export type Range = { from: string; to: string };
export type Rate = { date: string; rate: number };

/**
 * The dates to ask for: everything after the newest stored rate, and everything before the oldest one that an entry needs.
 * Gaps in between are left alone (conversion uses the nearest earlier rate), and stored rates are never replaced.
 * `triedFrom` is how far back was already asked for, so a currency without older rates isn't asked about every day.
 */
export function missingRanges(stored: { first: string; last: string } | null, firstNeeded: string, today: string, triedFrom?: string): Range[] {
  if (firstNeeded > today) firstNeeded = today;
  if (!stored) return [{ from: firstNeeded, to: today }];
  const out: Range[] = [];
  if (firstNeeded < stored.first && !(triedFrom && triedFrom <= firstNeeded)) out.push({ from: firstNeeded, to: addDays(stored.first, -1) });
  if (stored.last < today) out.push({ from: addDays(stored.last, 1), to: today });
  return out;
}

/** Reads the service's answer, keeping only usable rows for the pair and dates asked for. */
export function readRates(body: unknown, base: string, quote: string, range: Range): Rate[] {
  if (!Array.isArray(body)) throw new Error("Unexpected answer from the exchange rate service");
  const byDate = new Map<string, number>();
  for (const r of body as Record<string, unknown>[]) {
    if (r?.base !== base || r.quote !== quote || typeof r.date !== "string" || typeof r.rate !== "number") continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || !Number.isFinite(r.rate) || r.rate <= 0 || r.date < range.from || r.date > range.to) continue;
    byDate.set(r.date, r.rate);
  }
  return [...byDate].map(([date, rate]) => ({ date, rate })).sort((a, b) => a.date.localeCompare(b.date));
}
