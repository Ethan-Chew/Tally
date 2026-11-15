import { detectRecurring, type Recurring } from "../lib/recurring.js";
import { addDays, today } from "../lib/util.js";
import { loadLedger } from "./ledger.js";

const LOOKBACK_DAYS = 548; // about 18 months: enough for a yearly charge to show up twice

/** Repeating charges and deposits found in the transaction history (read-only, nothing is stored). Transfers and excluded entries are left out. */
export async function loadRecurring(familyId: string, currency: string): Promise<Recurring[]> {
  const now = today();
  const rows = await loadLedger(familyId, currency, { from: addDays(now, -LOOKBACK_DAYS), to: now, activeAccountsOnly: true });
  return detectRecurring(rows, now);
}
