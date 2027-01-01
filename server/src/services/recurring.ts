import { detectRecurring, type Recurring } from "../lib/recurring.js";
import { addDays, today } from "../lib/util.js";
import { loadLedger } from "./ledger.js";
import { getSetting } from "./settings.js";

export const LOOKBACK_DAYS = 548; // about 18 months: enough for a yearly charge to show up twice
export const HIDDEN = "tally.recurring.hidden";

/** Keys of the items marked "not recurring". */
export const hiddenKeys = async () => new Set(await getSetting<string[]>(HIDDEN, []));

/** Repeating charges and deposits found in the transaction history (nothing is stored but the "not recurring" choices). Transfers and excluded entries are left out. */
export async function loadAllRecurring(familyId: string, currency: string): Promise<(Recurring & { hidden: boolean })[]> {
  const now = today();
  const rows = await loadLedger(familyId, currency, { from: addDays(now, -LOOKBACK_DAYS), to: now, activeAccountsOnly: true });
  const hidden = await hiddenKeys();
  return detectRecurring(rows, now).map((r) => ({ ...r, hidden: hidden.has(r.key) }));
}

/** The same, without the ones marked "not recurring". */
export const loadRecurring = async (familyId: string, currency: string) => (await loadAllRecurring(familyId, currency)).filter((r) => !r.hidden);
