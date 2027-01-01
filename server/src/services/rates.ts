import { and, asc, eq, isNotNull, max, min, or } from "drizzle-orm";
import { db, stamps } from "../db/client.js";
import { account_entries as e, accounts as a, exchange_rates as x, families, users } from "../db/schema.js";
import { missingRanges, readRates, type Range } from "../lib/rates.js";
import { today } from "../lib/util.js";
import { getSetting, setSetting } from "./settings.js";

const API = "https://api.frankfurter.dev/v2/rates"; // free, no key; it is sent currency codes and dates, nothing else
const STATE = "tally.rates";
const CHUNK = 500;
const HOUR = 3_600_000;

interface State {
  checked_at: string | null; // the last time every currency was looked up without an error
  errors: Record<string, string>;
  tried_from: Record<string, string>; // "USD>SGD" -> the oldest date already asked for
}
const EMPTY: State = { checked_at: null, errors: {}, tried_from: {} };

export const ratesEnabled = () => !/^(off|false|0)$/i.test(process.env.FX_SYNC ?? "");

/** The currencies in use besides the home currency, the first date each is needed and the span of rates stored for it. */
async function currenciesInUse(familyId: string, home: string) {
  const first = new Map<string, string>();
  const add = (currency: string | null, date: string | null) => {
    if (!currency || currency === home) return;
    const d = date ?? today();
    if (!first.has(currency) || d < first.get(currency)!) first.set(currency, d);
  };
  for (const r of await db.selectDistinct({ currency: a.currency }).from(a).where(eq(a.family_id, familyId))) add(r.currency, null);
  const used = await db.select({ currency: e.currency, date: min(e.date) }).from(e).innerJoin(a, eq(a.id, e.account_id)).where(and(eq(a.family_id, familyId), isNotNull(e.currency))).groupBy(e.currency);
  for (const r of used) add(r.currency, r.date);

  const spans = await db.select({ from: x.from_currency, to: x.to_currency, first: min(x.date), last: max(x.date) }).from(x)
    .where(or(eq(x.from_currency, home), eq(x.to_currency, home))).groupBy(x.from_currency, x.to_currency);
  return [...first].sort(([p], [q]) => p.localeCompare(q)).map(([currency, needed]) => {
    // a rate stored the other way round counts too: conversion inverts it
    const own = spans.filter((s) => (s.from === currency && s.to === home) || (s.from === home && s.to === currency));
    const stored = own.length ? { first: own.map((s) => s.first!).sort()[0]!, last: own.map((s) => s.last!).sort().at(-1)! } : null;
    return { currency, needed, stored };
  });
}

async function fetchRange(base: string, quote: string, range: Range) {
  const url = `${API}?${new URLSearchParams({ base, quotes: quote, from: range.from, to: range.to })}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (res.status === 404 || res.status === 422) throw new Error(`No rates published for ${base}`);
  if (!res.ok) throw new Error(`The exchange rate service answered ${res.status}`);
  return readRates(await res.json(), base, quote, range);
}

async function sync(familyId: string, home: string): Promise<number> {
  const state = { ...EMPTY, ...(await getSetting<Partial<State>>(STATE, {})) };
  const errors: Record<string, string> = {};
  let added = 0;
  for (const { currency, needed, stored } of await currenciesInUse(familyId, home)) {
    const pair = `${currency}>${home}`;
    try {
      for (const range of missingRanges(stored, needed, today(), state.tried_from[pair])) {
        const rates = await fetchRange(currency, home, range);
        const now = stamps();
        for (let i = 0; i < rates.length; i += CHUNK) {
          await db.insert(x).values(rates.slice(i, i + CHUNK).map((r) => ({ from_currency: currency, to_currency: home, ...r, ...now }))).onConflictDoNothing();
        }
        added += rates.length;
        if (!stored && !rates.length) errors[currency] = `No rates published for ${currency}`;
      }
      if (!state.tried_from[pair] || needed < state.tried_from[pair]) state.tried_from[pair] = needed;
    } catch (err) {
      const known = (err as Error).message;
      errors[currency] = /^(No rates|The exchange|Unexpected)/.test(known) ? known : "Couldn't reach the exchange rate service";
    }
  }
  await setSetting(db, STATE, { ...state, errors, checked_at: Object.keys(errors).length ? state.checked_at : new Date().toISOString() });
  return added;
}

let last: Promise<unknown> = Promise.resolve();
/** Adds the missing rates. Runs wait for each other, so the same date is never added twice. */
export function syncRates(familyId: string, home: string): Promise<number> {
  const run = last.then(() => sync(familyId, home));
  last = run.catch(() => {});
  return run;
}

/** For when a currency has just come into use: fetches its rates without holding up the request. Failures show in the status. */
export function syncRatesSoon(familyId: string, home: string) {
  if (ratesEnabled()) void syncRates(familyId, home).catch(() => {});
}

export async function ratesStatus(familyId: string, home: string) {
  const state = { ...EMPTY, ...(await getSetting<Partial<State>>(STATE, {})) };
  const currencies = (await currenciesInUse(familyId, home)).map((c) => ({ currency: c.currency, latest: c.stored?.last ?? null, error: state.errors[c.currency] ?? null }));
  return { enabled: ratesEnabled(), home, checked_at: state.checked_at, currencies, missing: currencies.filter((c) => !c.latest).map((c) => c.currency) };
}

/** Looks for new rates at startup and then a few times a day; once a day's rates are in, a run asks for nothing. */
export function scheduleRates(log: (message: string) => void) {
  if (!ratesEnabled()) return;
  const run = async () => {
    try {
      const [u] = await db.select({ familyId: users.family_id, currency: families.currency }).from(users).innerJoin(families, eq(families.id, users.family_id)).orderBy(asc(users.created_at)).limit(1);
      if (!u) return;
      const added = await syncRates(u.familyId, u.currency ?? "USD");
      if (added) log(`exchange rates: added ${added}`);
    } catch (err) { log(`exchange rates: ${(err as Error).message}`); }
  };
  void run();
  setInterval(run, 6 * HOUR).unref();
}
