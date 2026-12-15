// Integration test for the MCP server (server/src/mcp.ts). It starts the server over stdio the way an MCP client
// would, calls every tool, and adds one transaction (then deletes it). It WRITES, so only point it at a COPY or the demo data:
//   DATABASE_URL=postgres:///tally_demo npx tsx tests/mcp.itest.mts
// MCP_ENTRY=server/dist/mcp.js tests the built server instead of the TypeScript source.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "../server/src/app.ts";
import { pool } from "../server/src/db/client.ts";

if (!process.env.DATABASE_URL) { console.error("Set DATABASE_URL to a COPY of your DB (or the demo database)"); process.exit(2); }
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entry = process.env.MCP_ENTRY ?? "server/src/mcp.ts";
const args = entry.endsWith(".ts") ? ["--import", "tsx", entry] : [entry];

let pass = 0, fail = 0;
const ok = (c: unknown, m: string) => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + m); };

async function connect(extraEnv: Record<string, string> = {}) {
  const transport = new StdioClientTransport({ command: process.execPath, args, cwd: root, env: { ...process.env, ...extraEnv } as Record<string, string>, stderr: "inherit" });
  const client = new Client({ name: "tally-itest", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

const client = await connect();
const call = async (name: string, a: Record<string, unknown> = {}) => {
  const r: any = await client.callTool({ name, arguments: a });
  const text = r.content?.[0]?.text ?? "";
  if (r.isError) return { error: text };
  return JSON.parse(text);
};

// the side app is only for cleanup and a direct comparison, never for the calls under test
const app = await buildApp({ logLevel: "warn", serveWeb: false });
const direct = async (method: "GET" | "DELETE", url: string) => (await app.inject({ method, url })).json();

// 1. tools are listed, and read-only mode drops the write
const tools = (await client.listTools()).tools.map((t) => t.name);
const expected = ["get_overview", "list_accounts", "get_account", "search_transactions", "suggest_category", "list_categories", "list_merchants", "list_tags", "get_budget", "get_budget_history", "get_cashflow", "get_spending_report", "get_calendar", "list_recurring", "add_transaction"];
ok(expected.every((n) => tools.includes(n)) && tools.length === expected.length, `lists ${expected.length} tools (${tools.join(", ")})`);
const ro = await connect({ TALLY_MCP_READ_ONLY: "1" });
const roTools = (await ro.listTools()).tools.map((t) => t.name);
ok(!roTools.includes("add_transaction") && roTools.length === expected.length - 1, "TALLY_MCP_READ_ONLY=1 leaves out add_transaction");
await ro.close();
const listed = (await client.listTools()).tools;
ok(listed.find((t) => t.name === "list_accounts")?.annotations?.readOnlyHint === true && listed.find((t) => t.name === "add_transaction")?.annotations?.readOnlyHint === false, "tools carry read-only hints");

// 2. reads match the app's own API
const accounts = await call("list_accounts");
const api = await direct("GET", "/api/accounts");
ok(accounts.accounts.length > 0 && Math.abs(accounts.net_worth - api.net_worth) < 1e-6, `list_accounts matches the API (net worth ${accounts.net_worth} ${accounts.currency})`);
ok(accounts.accounts.every((a: any) => !("spark" in a)), "list_accounts drops UI-only fields");
const asset = accounts.accounts.find((a: any) => a.classification === "asset");

const overview = await call("get_overview", { period: "90d" });
ok(overview.currency && overview.trend.length > 1 && overview.trend.length <= 13 && Array.isArray(overview.recent), `get_overview (${overview.trend.length} trend points, net worth ${overview.net_worth.current})`);

const acct = await call("get_account", { account_id: asset.id, points: 10 });
ok(acct.account.id === asset.id && acct.balance_history.length <= 10 && acct.balance_history.length >= 2, `get_account samples history to ${acct.balance_history.length} points`);

const page = await call("search_transactions", { per_page: 5 });
ok(page.rows.length === 5 && page.total > 5 && typeof page.expense === "number", `search_transactions page 1 (5 of ${page.total})`);
const page2 = await call("search_transactions", { per_page: 5, page: 2 });
ok(page2.rows.length === 5 && page2.total === undefined && page2.rows[0].id !== page.rows[0].id, "page 2 has different rows and no totals");
const uncategorized = await call("search_transactions", { uncategorized: true, per_page: 100 });
ok(uncategorized.rows.every((r: any) => !r.category_id), `uncategorized filter (${uncategorized.total} rows)`);

const cats = await call("list_categories");
ok(cats.length > 0 && cats.every((c: any) => c.id && c.name && c.classification), `list_categories (${cats.length})`);
const merchants = await call("list_merchants");
const tags = await call("list_tags");
ok(Array.isArray(merchants) && Array.isArray(tags), `list_merchants (${merchants.length}), list_tags (${tags.length})`);

const named = page.rows.find((r: any) => r.category_id);
const suggestion = await call("suggest_category", { name: named?.name ?? "x" });
ok("category_id" in suggestion && (!suggestion.category_id || cats.some((c: any) => c.id === suggestion.category_id)), `suggest_category for "${named?.name}" -> ${suggestion.category ?? "none"}`);

const month = new Date().toLocaleDateString("en-CA").slice(0, 7);
const budget = await call("get_budget");
ok(budget.month === month && typeof budget.left_to_spend === "number", `get_budget defaults to this month (${budget.month}: ${budget.actual_spending} of ${budget.budgeted_spending})`);
const history = await call("get_budget_history", { months: 6 });
ok(history.months.length === 6 && history.months[5].month === month, "get_budget_history");

const from = `${month}-01`, to = new Date().toLocaleDateString("en-CA");
const flow = await call("get_cashflow", { from: history.months[0].month + "-01", to });
ok(flow.totals && Array.isArray(flow.expenses) && flow.previous.from < flow.from, `get_cashflow (net ${flow.totals.net})`);
const report = await call("get_spending_report", { from: history.months[0].month + "-01", to, group: "merchant" });
ok(report.series.length > 0 && report.series[0].by_month.length === report.months.length, `get_spending_report by merchant (${report.series.length} series)`);
const calendar = await call("get_calendar", { month });
ok(calendar.month === month && Array.isArray(calendar.days), `get_calendar (${calendar.days.length} days with activity)`);
const recurring = await call("list_recurring");
ok(Array.isArray(recurring.items) && recurring.items.every((i: any) => i.active), `list_recurring (${recurring.items.length} active)`);

// 3. errors come back as tool errors with the app's message
ok((await call("get_calendar", { month: "2026-13" })).error, "a bad month is a tool error");
ok(/not found/i.test((await call("get_account", { account_id: "00000000-0000-4000-8000-000000000000" })).error ?? ""), "an unknown account says it was not found");

// 4. add_transaction writes through the app: the balance moves, it shows up in search, and deleting it restores the balance
const food = cats.find((c: any) => c.classification === "expense");
const before = (await direct("GET", `/api/accounts/${asset.id}`)).account.balance;
const added = await call("add_transaction", { account_id: asset.id, name: "MCP ITEST lunch", amount: 12.5, type: "expense", category_id: food.id, merchant_name: "MCP ITEST Cafe", date: from });
ok(added.id && Math.abs(added.balance_after - (before - 12.5)) < 1e-6, `add_transaction lowers the balance (${before} -> ${added.balance_after})`);
const found = await call("search_transactions", { query: "MCP ITEST" });
ok(found.total === 1 && found.rows[0].id === added.id && found.rows[0].merchant === "MCP ITEST Cafe" && found.rows[0].category === food.name && found.rows[0].amount === 12.5, "the new transaction is searchable with its merchant and category");
const income = await call("add_transaction", { account_id: asset.id, name: "MCP ITEST refund", amount: 2.5, type: "income" });
ok(income.amount === -2.5 && Math.abs(income.balance_after - (before - 10)) < 1e-6 && income.date === to, "income raises the balance and the date defaults to today");
await direct("DELETE", `/api/entries/${added.id}`);
await direct("DELETE", `/api/entries/${income.id}`);
const merchant = (await direct("GET", "/api/merchants")).find((m: any) => m.name === "MCP ITEST Cafe");
if (merchant) await app.inject({ method: "DELETE", url: `/api/merchants/${merchant.id}` });
ok(Math.abs((await direct("GET", `/api/accounts/${asset.id}`)).account.balance - before) < 1e-6, "cleanup restores the balance");
ok((await call("add_transaction", { account_id: asset.id, name: "x", amount: -1, type: "expense" })).error, "a negative amount is rejected");

await client.close();
await app.close();
await pool.end();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
