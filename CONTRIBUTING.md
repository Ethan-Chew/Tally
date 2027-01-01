# Contributing

Thanks for looking. Tally is a small personal-finance app, kept deliberately slim, so the best contributions are focused ones: a bug fix, a clearer page, a better import. For anything bigger, open an issue first so we can agree on the shape before you spend time on it.

## Ground rules

- **The database is the original Maybe schema, used as is.** No migrations, no new tables. Features are computed from existing data (see how `server/src/recurring.ts` and `routes/cashflow.ts` do it).
- **Sign convention:** an entry `amount > 0` is an outflow. Transfers and excluded entries stay out of spending and income queries. Conversion to the home currency goes through `fxJoin` / `fxRate`.
- **No login and no third-party services** (bank sync, billing, AI). The one exception is the exchange rate lookup in `services/rates.ts`, which sends only currency codes and dates. See "Deliberately left out" in the [README](README.md).
- **Amounts go through `money()`** in the web app, so privacy mode can mask them.
- Match the surrounding code: comment density, naming, Drizzle queries (no hand-written SQL; sums and currency conversion happen in TypeScript, see `services/ledger.ts`), Zod on every route body.

## Set up

```bash
npm install
npm run db:local:init       # a private Postgres in ~/.maybe-lite (needs: brew install postgresql@17)
npm run dev                 # API on :3001, web on :5173
```

You need a database with the Maybe tables. Either restore a Maybe dump (`npm run db:import -- <file>`, see [docs/DATABASE.md](docs/DATABASE.md)) or use the demo data below.

### Demo data (no real finances needed)

`scripts/demo-seed.mts` fills an empty database with a made-up household: twelve months of transactions, five accounts, recurring bills, budgets. The empty tables come from the Drizzle schema (`server/src/db/schema.ts`), so no Maybe dump is needed.

```bash
createdb tally_demo
(cd server && SCHEMA_URL=postgres:///tally_demo npx drizzle-kit push)     # creates the tables in the EMPTY database
npm run build
DATABASE_URL=postgres:///tally_demo PORT=3003 npm start &
DATABASE_URL=postgres:///tally_demo API_URL=http://localhost:3003 npx tsx scripts/demo-seed.mts
```

Two guards against touching real data: `drizzle-kit push` only reads `SCHEMA_URL` (never `DATABASE_URL`), and the seed refuses to run if the database already has users. **Never point `SCHEMA_URL` at a real Maybe database**: the schema file lists only the columns Tally uses, and push would try to reshape the database to match it.

## Checks

Run these before opening a pull request:

```bash
npm run typecheck
npm test
```

`tests/api.itest.mjs` and `tests/import.itest.mjs` exercise the API and **write to the database**. Only run them against a copy (`createdb -T <db> maybe_test`), never your real data. `tests/forecast.itest.mjs` and `tests/review.itest.mjs` also write, and run on the demo data:

```bash
API_URL=http://localhost:3003 node tests/forecast.itest.mjs
API_URL=http://localhost:3003 node tests/review.itest.mjs
```

## Screenshots

The images in `docs/screenshots` come from the demo data, never from real accounts. To refresh them after a UI change, start the demo server as above and run:

```bash
API_URL=http://localhost:3003 node scripts/screenshots.mjs          # light
API_URL=http://localhost:3003 node scripts/screenshots.mjs dark     # dark (only dashboard and budget are kept)
```

It needs Google Chrome (set `CHROME=` if it is installed elsewhere).

## Pull requests

- One change per pull request, with a commit message that says what and why.
- Say how you checked it (the commands above, plus what you clicked through for UI changes).
- Merging to `main` publishes a new Docker image (see [docs/SELF-HOSTING.md](docs/SELF-HOSTING.md)), so `main` should always build.

By contributing you agree that your work is released under the [MIT License](LICENSE).
