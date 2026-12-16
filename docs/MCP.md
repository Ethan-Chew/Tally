# MCP server

Tally includes a [Model Context Protocol](https://modelcontextprotocol.io) server, so an MCP client such as Claude Desktop or Claude Code can answer questions about your money ("what did I spend on food last month?", "am I on track with this month's budget?") and record new transactions for you.

It runs over **stdio**: the client starts it as a child process and talks to it through stdin and stdout. It opens no port. It needs only `DATABASE_URL`, and the web server doesn't have to be running.

```
node server/dist/mcp.js          # after `npm run build`
npx tsx server/src/mcp.ts        # straight from the source, while developing
```

Start it with `node` (or `npx tsx`), **not `npm run`**. npm prints a banner to stdout, and that would corrupt the protocol.

## What it can do

| Tool | |
|---|---|
| `get_overview` | Net worth with its change and a short trend, assets and liabilities by type, income vs. spending, spending by category, latest transactions (7d / 30d / 90d / 365d / all) |
| `list_accounts`, `get_account` | Balances (own and home currency), balance 30 days ago; one account's balance history and holdings |
| `search_transactions` | Filter by account, category (or uncategorized), merchant, tag, text, dates, income / expense / transfer; paged, with totals |
| `list_categories`, `list_merchants`, `list_tags` | The ids the other tools take, with usage counts |
| `get_budget`, `get_budget_history` | A month's budget vs. actual per category (fixed / flexible / non-monthly), and month-by-month history |
| `get_cashflow` | Income and expenses per category between two dates, savings rate, the previous period for comparison |
| `get_spending_report` | Spending or income by category, merchant or tag, month by month |
| `get_calendar` | Day-by-day spending for a month and the recurring bills still to come |
| `list_recurring` | Detected subscriptions, bills and salary: cadence, amount, next due date |
| `suggest_category` | The category used before for the same description or merchant |
| `add_transaction` | Record an income or expense in an account. The balance is updated, and a new merchant name is created. |

All of them read, except `add_transaction`, and `get_budget`: like opening a month in the app, it creates that month's budget (a copy of the previous one) the first time. Nothing can be edited or deleted through MCP; use the app for that.

Set `TALLY_MCP_READ_ONLY=1` to leave `add_transaction` out entirely.

Every tool goes through the same API routes as the web app (in-process, via `app.inject()`), so validation, balance recomputation and the rules in the README's compatibility notes all apply. Responses leave out what only the UI needs (colours, icons, sparklines) and sample long balance histories down, to keep them small.

## Connect a client

Build once with `npm run build`, then use an absolute path to `server/dist/mcp.js`.

**Claude Code**

```bash
claude mcp add tally -e DATABASE_URL=postgres://localhost:5432/maybe_production -- node /path/to/Tally/server/dist/mcp.js
```

**Claude Desktop** (Settings, Developer, Edit Config: `claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "tally": {
      "command": "node",
      "args": ["/path/to/Tally/server/dist/mcp.js"],
      "env": { "DATABASE_URL": "postgres://localhost:5432/maybe_production" }
    }
  }
}
```

Add `"TALLY_MCP_READ_ONLY": "1"` to `env` for a read-only connection.

**Tally on the Pi** (see [SELF-HOSTING.md](SELF-HOSTING.md)): the image already contains the MCP server, and `docker exec` gives it the container's `.env`, so the client can start it over SSH. You need key-based SSH login to the Pi, and a user that may run `docker`.

```json
{
  "mcpServers": {
    "tally": {
      "command": "ssh",
      "args": ["-T", "piserv", "docker", "exec", "-i", "maybe-lite", "node", "server/dist/mcp.js"]
    }
  }
}
```

For read-only there, add `"-e", "TALLY_MCP_READ_ONLY=1"` after `"-i"`.

## Privacy and safety

- Whatever a tool returns (balances, transaction descriptions, merchants, notes) is sent to the model the client uses. Connect it only to a client and model provider you are happy to share your finances with.
- Like the app itself there is no login: anyone who can start the server with your `DATABASE_URL` can read everything. The server only speaks stdio, so it is exactly as exposed as that database URL or the SSH login to the Pi.
- `add_transaction` writes real entries. Clients normally ask before calling a tool that is not marked read-only; keep that confirmation on, or use `TALLY_MCP_READ_ONLY=1`.

## Testing

`tests/mcp.itest.mts` starts the server the way a client does, calls every tool, and adds two transactions (then deletes them). It **writes**, so run it against a copy or the demo data (see [CONTRIBUTING.md](../CONTRIBUTING.md)):

```bash
DATABASE_URL=postgres:///tally_demo npx tsx tests/mcp.itest.mts
DATABASE_URL=postgres:///tally_demo MCP_ENTRY=server/dist/mcp.js npx tsx tests/mcp.itest.mts   # the built server
```
