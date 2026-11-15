import { and, eq } from "drizzle-orm";
import { db, stamps, type Db } from "../db/client.js";
import * as s from "../db/schema.js";
import { HttpError } from "../lib/util.js";

/** accountable_type -> backing table (delegated type, as in the original schema) */
export const ACCOUNT_TABLES = {
  Depository: s.depositories,
  Investment: s.investments,
  Crypto: s.cryptos,
  Property: s.properties,
  Vehicle: s.vehicles,
  OtherAsset: s.other_assets,
  CreditCard: s.credit_cards,
  Loan: s.loans,
  OtherLiability: s.other_liabilities,
} as const;
export type AccountType = keyof typeof ACCOUNT_TABLES;

const LIABILITIES = new Set<string>(["CreditCard", "Loan", "OtherLiability"]);
/** Same rule as the database's generated `classification` column. */
export const classify = (type: string | null) => (type && LIABILITIES.has(type) ? "liability" : "asset");

export async function ownedAccount(familyId: string, id: string) {
  const [a] = await db.select().from(s.accounts).where(and(eq(s.accounts.id, id), eq(s.accounts.family_id, familyId)));
  if (!a) throw new HttpError(404, "Account not found");
  return a;
}

/** A valuation sets the account's balance on a date. */
export async function insertValuation(tx: Db, accountId: string, currency: string | null, date: string, amount: number, name: string) {
  const [v] = await tx.insert(s.account_valuations).values(stamps()).returning({ id: s.account_valuations.id });
  await tx.insert(s.account_entries).values({ account_id: accountId, entryable_type: "Account::Valuation", entryable_id: v!.id, amount, currency, date, name, excluded: false, ...stamps() });
}
