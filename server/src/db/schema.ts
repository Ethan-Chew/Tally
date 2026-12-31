import { bigserial, boolean, date, numeric, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";

/**
 * The tables Tally uses, as they exist in the original Maybe (Rails) database. Property names are the column names,
 * so rows can go out over the API as they are. Only the columns the app reads or writes are listed; anything else in
 * the real database is left alone. Tally never migrates the real database from this file.
 */

const id = () => uuid().primaryKey().defaultRandom();
/** Rails timestamps: UTC, stored without a time zone. */
const stamps = { created_at: timestamp({ precision: 6 }).notNull(), updated_at: timestamp({ precision: 6 }).notNull() };
const money = () => numeric({ precision: 19, scale: 4, mode: "number" });
const day = () => date({ mode: "string" });

export const families = pgTable("families", {
  id: id(), name: varchar(), currency: varchar().default("USD"), locale: varchar().default("en"), country: varchar().default("US"),
  date_format: varchar().default("%m-%d-%Y"), ...stamps,
});

export const users = pgTable("users", {
  id: id(), family_id: uuid().notNull().references(() => families.id), first_name: varchar(), last_name: varchar(), email: varchar(),
  role: varchar().default("member"), active: boolean().default(true), default_period: varchar().default("last_30_days"), ...stamps,
});

/** Each account points at one row of a per-type table (a Rails "delegated type"): accountable_type names it, accountable_id is its id. */
export const accounts = pgTable("accounts", {
  id: id(), family_id: uuid().notNull().references(() => families.id), name: varchar(), subtype: varchar(),
  accountable_type: varchar(), accountable_id: uuid(), balance: money(), cash_balance: money().default(0), currency: varchar(),
  is_active: boolean().notNull().default(true), ...stamps,
});

const accountable = (name: string) => pgTable(name, { id: id(), ...stamps });
export const depositories = accountable("depositories");
export const investments = accountable("investments");
export const cryptos = accountable("cryptos");
export const properties = accountable("properties");
export const vehicles = accountable("vehicles");
export const other_assets = accountable("other_assets");
export const credit_cards = accountable("credit_cards");
export const loans = accountable("loans");
export const other_liabilities = accountable("other_liabilities");

export const categories = pgTable("categories", {
  id: id(), family_id: uuid().notNull().references(() => families.id), name: varchar().notNull(), color: varchar().notNull().default("#6172F3"),
  parent_id: uuid(), classification: varchar().notNull().default("expense"), lucide_icon: varchar().notNull().default("shapes"), ...stamps,
});

/** Maybe's own key/value table. Tally keeps the few choices here that have no column of their own (see services/categories.ts). */
export const settings = pgTable("settings", {
  id: bigserial({ mode: "number" }).primaryKey(), var: varchar().notNull(), value: text(), ...stamps,
}, (t) => [uniqueIndex("index_settings_on_var").on(t.var)]);

export const merchants = pgTable("merchants", {
  id: id(), family_id: uuid().notNull().references(() => families.id), name: varchar().notNull(), color: varchar().notNull().default("#e99537"), ...stamps,
});

export const tags = pgTable("tags", {
  id: id(), family_id: uuid().notNull().references(() => families.id), name: varchar().notNull(), color: varchar().notNull().default("#e99537"), ...stamps,
});

export const taggings = pgTable("taggings", {
  id: id(), tag_id: uuid().notNull().references(() => tags.id), taggable_type: varchar(), taggable_id: uuid(), ...stamps,
});

/** An entry is one line in an account: a transaction, a valuation (balance set by hand) or a trade. entryable_type / entryable_id point at that row. */
export const account_entries = pgTable("account_entries", {
  id: id(), account_id: uuid().notNull().references(() => accounts.id), entryable_type: varchar(), entryable_id: uuid(),
  amount: money(), currency: varchar(), date: day(), name: varchar().notNull(), notes: text(), excluded: boolean().default(false), ...stamps,
});

export const account_transactions = pgTable("account_transactions", {
  id: id(), category_id: uuid().references(() => categories.id, { onDelete: "set null" }), merchant_id: uuid().references(() => merchants.id), ...stamps,
});

export const account_valuations = pgTable("account_valuations", { id: id(), ...stamps });

export const securities = pgTable("securities", { id: id(), ticker: varchar(), name: varchar(), logo_url: varchar(), ...stamps });

export const account_trades = pgTable("account_trades", {
  id: id(), security_id: uuid().notNull().references(() => securities.id), qty: money(), price: money(), currency: varchar(), ...stamps,
});

export const account_holdings = pgTable("account_holdings", {
  id: id(), account_id: uuid().notNull().references(() => accounts.id), security_id: uuid().notNull().references(() => securities.id),
  date: day(), qty: money(), price: money(), amount: money(), currency: varchar(), ...stamps,
});

/** One row per account per day, rebuilt from the entries (see services/balances.ts). */
export const account_balances = pgTable("account_balances", {
  id: id(), account_id: uuid().notNull().references(() => accounts.id, { onDelete: "cascade" }), date: day().notNull(),
  balance: money().notNull(), cash_balance: money().notNull().default(0), currency: varchar().notNull().default("USD"), ...stamps,
}, (t) => [uniqueIndex("index_account_balances_on_account_id_date_currency_unique").on(t.account_id, t.date, t.currency)]);

/** A transfer links the two transactions that make it up: money out of one account (amount > 0) and into another (amount < 0). */
export const transfers = pgTable("transfers", {
  id: id(), inflow_transaction_id: uuid().notNull().references(() => account_transactions.id, { onDelete: "cascade" }),
  outflow_transaction_id: uuid().notNull().references(() => account_transactions.id, { onDelete: "cascade" }),
  status: varchar().notNull().default("pending"), notes: text(), ...stamps,
});

export const rejected_transfers = pgTable("rejected_transfers", {
  id: id(), inflow_transaction_id: uuid().notNull(), outflow_transaction_id: uuid().notNull(), ...stamps,
});

export const budgets = pgTable("budgets", {
  id: id(), family_id: uuid().notNull().references(() => families.id), start_date: day().notNull(), end_date: day().notNull(),
  budgeted_spending: money(), expected_income: money(), currency: varchar().notNull(), ...stamps,
});

export const budget_categories = pgTable("budget_categories", {
  id: id(), budget_id: uuid().notNull().references(() => budgets.id), category_id: uuid().notNull().references(() => categories.id),
  budgeted_spending: money().notNull(), currency: varchar().notNull(), ...stamps,
}, (t) => [uniqueIndex("index_budget_categories_on_budget_id_and_category_id").on(t.budget_id, t.category_id)]);

export const exchange_rates = pgTable("exchange_rates", {
  id: id(), from_currency: varchar().notNull(), to_currency: varchar().notNull(), rate: numeric({ mode: "number" }).notNull(), date: day().notNull(), ...stamps,
});
