<p align="center"><img src="web/public/favicon.svg" alt="" width="72" height="72"></p>

# Tally

Tally is a slimmed-down, single-user rewrite of [Maybe Finance](https://github.com/maybe-finance/maybe) as a plain web app with a minimal light UI:

- **Backend:** Fastify 5 + TypeScript, Drizzle ORM on `pg` (no hand-written SQL), Zod validation
- **Frontend:** React 19 + Vite + TypeScript, TanStack Query, Tailwind v4, Recharts
- **Database:** your existing Maybe Postgres database, used **as is**. There are no migrations and no data conversion: it reads and writes the original Rails tables (`accounts`, `account_entries`, `account_balances`, `budgets`, ...), so a `pg_dump` from the old app drops straight in.

![Home](docs/screenshots/dashboard.png)

<details>
<summary>More screenshots</summary>

| | |
|---|---|
| **Budget** (Fixed / Flexible / Non-monthly) | **Cash flow** |
| ![Budget](docs/screenshots/budget.png) | ![Cash flow](docs/screenshots/cashflow.png) |
| **Spending report** | **Accounts** |
| ![Spending](docs/screenshots/spending.png) | ![Accounts](docs/screenshots/accounts.png) |
| **Recurring** | **Calendar** |
| ![Recurring](docs/screenshots/recurring.png) | ![Calendar](docs/screenshots/calendar.png) |
| **Dark mode** | **Phone** |
| ![Budget, dark](docs/screenshots/budget-dark.png) | <img src="docs/screenshots/mobile-budget.png" width="300" alt="Budget on a phone"> |

</details>

The screenshots use made-up data (`scripts/demo-seed.mts`), not real accounts.

## Run it

```bash
npm install
npm run db:local:init                                    # a private Postgres in ~/.maybe-lite (needs: brew install postgresql@17)
npm run db:import -- "/path/to/maybe_2026-10-31_1049.dump"   # load your Maybe data
npm run dev                                              # API on :3001, web on :5173 (proxied)
# or production: npm run build && npm start              # everything on :3001
```

Other ways to host the database (Docker, a hosted Postgres), automatic backups to another folder, and
restores are covered in **[docs/DATABASE.md](docs/DATABASE.md)**. Quick reference:

| | |
|---|---|
| `npm run db:backup` | verified, dated backup (+ optional mirror folder, rotation) |
| `npm run db:backups` | list backups |
| `npm run db:restore -- <file>` | restore (takes a safety backup first) |
| `npm run db:backup:schedule -- install 02:30` | daily automatic backups |

Running it on a server (a Raspberry Pi behind a reverse proxy, with automatic updates from GitHub) is covered in **[docs/SELF-HOSTING.md](docs/SELF-HOSTING.md)**.

There is **no login**: the app acts as the first user/family in your database, so your existing data just appears. Because anyone who can reach the server can read and change everything, it listens on `127.0.0.1` only by default. Don't expose it to a network (`HOST=0.0.0.0`) unless you put your own access control in front of it.

## What's in

| Area | What you can do |
|---|---|
| **Accounts** | All 9 account types (cash, investment, crypto, property, vehicle, other asset, credit card, loan, other liability), grouped into collapsible cards per type with a 30-day change and a sparkline per account. Multi-currency with conversion to your home currency using the `exchange_rates` already in your data. Disable / rename / delete. **Rebalance** forces an account's balance to a given amount (to match a statement or an investment app). |
| **Activity** | Every transaction, with each category in its own colour and icon. Search, filter (account, category, tag, type, dates), pagination, create / edit / delete, merchants, tags, notes, "exclude from reports", bulk recategorize / delete. |
| **Transfers** | Create transfers between accounts (Transfer button on Home, Accounts, Activity and each account, or the Transfer tab when adding a transaction). Shows both balances before and after, starts from the account you are on, and handles two currencies, with the latest rate filled in on request; confirm or reject the auto-detected "pending" transfers already in your data. Transfers are excluded from spending/income. |
| **Budgets** | What is left to spend this month (and per day) on top, with spent vs. budget, income earned vs. expected, and a chart of spending against an even pace. Below it, spending by category with a progress line each; click a category to see its transactions for the month without leaving the page. Budgets are edited in place (click an amount). Categories are grouped as **Fixed**, **Flexible** and **Non-monthly** automatically, based on the recurring bills found in your history. Unused categories are folded away, and there is a 12-month history. A new month starts as a copy of the previous one. |
| **Calendar** | A month grid showing how much you spent each day, with category dots for *what* it went on and a heat tint for bigger days. Click a day for its category breakdown and every transaction. Monthly total, daily average, biggest day, no-spend days. Upcoming recurring bills are marked on their due dates. |
| **Recurring** | Finds repeating bills, subscriptions and income (weekly to yearly) from your transaction history: monthly totals, what is due in the next 30 days, per-item history, and a "not recurring" button. Only those choices are stored; the rest is recomputed from your transactions. |
| **Forecast** | **Safe to spend** (also on Home): the lowest your money gets before your next payday, with known bills paid and a buffer of your choice kept aside. Below it, a 30/60/90-day projection with the bills, income, regular transfers and future-dated transactions behind it. Starts from cash accounts less what is owed on cards (untick any account) and takes off your usual everyday spending. Overdue bills are flagged and still counted. |
| **Reports** | Three tabs. **Cash Flow:** income vs. spending as a Sankey diagram (income sources, the spending groups or categories they fed, and what was saved), with savings rate and a comparison with the previous period; a list view on phones. **Spending** and **Income:** by category, merchant or tag, as a donut with a legend or as a month-by-month stacked chart, a transaction list that follows the slice you click, and *Download CSV*. |
| **Suggestions** | The transaction form puts the category used for the same description before first in its list, CSV import can fill uncategorized rows the same way, and Activity has a *Needs review* shortcut. |
| **Rules** | "When the description contains GRAB, use this category, merchant and tags." Rules run on CSV imports and new transactions, and can be applied to past ones after a preview. They only fill in blanks; a category in the CSV comes first, then rules, then suggestions from history. |
| **Review** | Home counts transactions without a category and possible duplicates. Go through them one card at a time: swipe (or use the arrow keys) to accept the suggestion or skip, pick another category, and turn the choice into a rule. Nothing is deleted unless you press Delete. |
| **Import** | Upload (or paste) a bank CSV, match columns, preview, import. See below. |
| **Privacy** | The eye button (top right) hides every amount in the app, including charts, the calendar and editable budget fields. The choice is remembered in the browser. |
| **Home** | Net worth with its chart (7D-All), assets, liabilities and net flow in the header. Below it: safe to spend, budget left, anything to tidy up, spending by category, accounts and recent activity. |
| **Getting around** | Six pages in the top menu (Plan holds Forecast, Calendar and Recurring). Search (⌘K or Ctrl+K) jumps to any page, account or transaction. Phones get a tab bar with an add button, and the top-left button opens the full menu. |
| **Categories** | Manage categories, merchants and tags. Untick *Include in budget* on a category to keep it out of the budget while it still shows in transactions, reports and charts. |

## CSV import

Pick the account, upload the file, and check the column mapping (guessed from the headers). Nothing is written until you press Import, and the review step shows what will happen first.

- Handles quoted fields, `,` `;` tab and `|` delimiters, BOMs, `1,234.56` and `1.234,56`, `(12.50)` and `12.50-` negatives, currency symbols.
- One **Amount** column (choose whether spending is negative or positive in your file) or separate **Debit / Credit** columns.
- Date formats: ISO, `5 Jan 2026`, and `DD/MM/YYYY` or `MM/DD/YYYY`. It infers which when any value disambiguates (e.g. `13/05`), and otherwise asks you to choose rather than guessing.
- **Duplicates** already in the account (same date, amount and description) are skipped, so re-importing an overlapping statement is safe. Genuine repeats within one file are kept.
- Optional Category and Notes columns; unknown categories can be created automatically.
- Bad rows are skipped and listed with line numbers.

## Compatibility notes (things worth knowing)

These were reverse-engineered from your data and verified against it:

- **Sign convention:** an entry `amount > 0` is an outflow (expense, or more debt on a liability); `< 0` is an inflow.
- **Balances:** `account_balances` is rebuilt exactly like the original app did. The series starts at 0 the day *before* an account's first entry. Each day subtracts outflows (adds, for liabilities). A *valuation* entry resets the running balance to its value. Excluded entries still count toward balances. Recomputing every account from your dump reproduces all 3,831 stored rows, and create -> edit -> delete round-trips leave them byte-identical.
- **Because valuations are anchors,** a transaction dated *before* an account's latest Rebalance won't change today's balance. This matches the original behaviour.
- `accounts.classification` is a generated column in the schema, so it is never written.
- An account's current balance is its balance **as of today**: future-dated entries show on the calendar and in the daily series but don't change it yet.
- The app never touches tables for features that were removed, so nothing there is modified or deleted.

## Deliberately left out

Features that were unfinished, or depend on paid/third-party services:
Plaid bank sync, Stripe billing, the AI assistant / chats, data enrichment (Synth API), user accounts / login / invitations / multi-user families, impersonation, two-factor auth, security price syncing, and trade entry / holdings recalculation.

Investment **holdings and trades already in your data are shown read-only**; balances for those accounts are driven by Rebalance. Amounts in another currency use the nearest rate on/before each date (falling back to the nearest after).

**Exchange rates** are kept current from [Frankfurter](https://frankfurter.dev) (free, no key): at startup and every few hours Tally looks up the dates missing from `exchange_rates` for the currencies you use. It only ever adds dates, never changes a stored rate, and sends nothing but currency codes and dates. Settings shows how far the rates go and has an *Update now* button. Set `FX_SYNC=off` to never contact it. A currency with no rate at all is counted one for one, and Home and Accounts say so.

## Layout

```
server/src/
  index.ts      the app: plugins, error handling, static files
  owner.ts      every request acts as the one user in the database
  db/           client.ts (connection), schema.ts (the tables, as Drizzle definitions)
  routes/       one file per area of the API (accounts, entries, budgets, ...): request in, response out
  services/     what routes share: balances (recompute), ledger (the transactions that count), fx (currency conversion),
                recurring, forecast, rates, rules, review, settings, suggest, accounts, entries, categories
  lib/          no database: csv parsing, recurring-bill detection, forecast, rules, dates, validation helpers
web/src/        App.tsx, pages/*, components/*, ranges.ts (date ranges)
tests/          *.test.ts (unit tests: `npm test`),
                api.itest.mjs, import.itest.mjs (API integration tests; run against a COPY of your DB),
                forecast.itest.mjs, review.itest.mjs (the same, but the demo data will do)
scripts/        db/* (backup and restore), demo-seed.mts, screenshots.mjs (made-up data and the README screenshots)
deploy/       compose.pi.yml, core-postgres.yml, update.sh (see docs/SELF-HOSTING.md)
docs/         DATABASE.md, SELF-HOSTING.md
.github/      workflows/image.yml (builds the Docker image)
```

Checks: `npm run typecheck` (both packages) and `npm test`.

## Contributing, security, license

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, the demo data and the checks to run, and [SECURITY.md](SECURITY.md) before hosting it anywhere (there is no login). Tally is released under the [MIT License](LICENSE). It is an independent project and not affiliated with Maybe Finance.

## Deploying

Push to `main` and GitHub builds a Docker image (arm64, for the Pi) and publishes it to `ghcr.io/<owner>/tally`. A cron script on the server pulls it, backs up the database, restarts the app and rolls back if it doesn't come up healthy. Setup and day-to-day commands are in [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md).
