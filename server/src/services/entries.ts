import { and, eq, inArray, or } from "drizzle-orm";
import type { Db } from "../db/client.js";
import * as s from "../db/schema.js";
import { HttpError } from "../lib/util.js";
import { recomputeAccount } from "./balances.js";

/** entryable_type -> the table holding that kind of entry's own row */
export const ENTRY_TABLES = {
  "Account::Transaction": s.account_transactions,
  "Account::Valuation": s.account_valuations,
  "Account::Trade": s.account_trades,
} as const;

/** Removes everything that hangs off a set of transactions: tags, transfer links, remembered rejections. */
export async function detachTransactions(tx: Db, transactionIds: string[]) {
  if (!transactionIds.length) return;
  await tx.delete(s.taggings).where(and(eq(s.taggings.taggable_type, "Account::Transaction"), inArray(s.taggings.taggable_id, transactionIds)));
  await tx.delete(s.rejected_transfers).where(or(inArray(s.rejected_transfers.inflow_transaction_id, transactionIds), inArray(s.rejected_transfers.outflow_transaction_id, transactionIds)));
  await tx.delete(s.transfers).where(or(inArray(s.transfers.inflow_transaction_id, transactionIds), inArray(s.transfers.outflow_transaction_id, transactionIds)));
}

/** Deletes entries (plus their delegated rows, taggings, and the other half of any transfer), then recomputes balances. */
export async function deleteEntries(tx: Db, familyId: string, ids: string[]) {
  const e = s.account_entries;
  const fields = { id: e.id, account_id: e.account_id, type: e.entryable_type, entryable_id: e.entryable_id };
  let entries = await tx.select(fields).from(e).innerJoin(s.accounts, eq(s.accounts.id, e.account_id)).where(and(inArray(e.id, ids), eq(s.accounts.family_id, familyId)));
  if (!entries.length) throw new HttpError(404, "Entry not found");
  const transactionIds = (list: typeof entries) => list.filter((x) => x.type === "Account::Transaction").map((x) => x.entryable_id!);

  // a transfer is a pair: deleting one side removes both
  const own = transactionIds(entries);
  if (own.length) {
    const links = await tx.select({ inflow: s.transfers.inflow_transaction_id, outflow: s.transfers.outflow_transaction_id }).from(s.transfers)
      .where(or(inArray(s.transfers.inflow_transaction_id, own), inArray(s.transfers.outflow_transaction_id, own)));
    const partners = links.flatMap((l) => [l.inflow, l.outflow]).filter((id) => !own.includes(id));
    if (partners.length) entries = entries.concat(await tx.select(fields).from(e).where(and(eq(e.entryable_type, "Account::Transaction"), inArray(e.entryable_id, partners))));
  }

  await detachTransactions(tx, transactionIds(entries));
  await tx.delete(e).where(inArray(e.id, entries.map((x) => x.id)));
  for (const [type, table] of Object.entries(ENTRY_TABLES)) {
    const rowIds = entries.filter((x) => x.type === type).map((x) => x.entryable_id!);
    if (rowIds.length) await tx.delete(table).where(inArray(table.id, rowIds));
  }
  for (const accountId of new Set(entries.map((x) => x.account_id))) await recomputeAccount(tx, accountId);
}
