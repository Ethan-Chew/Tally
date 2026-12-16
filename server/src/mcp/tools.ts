import type { FastifyInstance } from "fastify";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { isoDate, today, uuid } from "../lib/util.js";

/**
 * Tally's MCP server: tools that let an assistant read the books and add transactions.
 *
 * Every tool goes through the app's own HTTP routes with `app.inject()` (in-process, no network), so validation,
 * ownership checks and balance recomputation are exactly what the web app gets. The tools then trim what the UI
 * needs but a model doesn't (colours, icons, sparklines, day-by-day series) to keep responses small.
 */

const INSTRUCTIONS = `Tally is a personal-finance app (accounts, transactions, budgets, reports) for one household.
- Amounts: on a transaction, amount > 0 is money OUT (spending, or more debt on a liability) and amount < 0 is money IN.
  Report totals (spent, income, expenses) are positive numbers. *_converted fields and every report are in the home currency, named in "currency".
- Transfers between accounts and transactions marked "excluded" are left out of spending, income, budgets and reports.
- Tools take ids: get them from list_accounts, list_categories, list_merchants and list_tags.
- Dates are YYYY-MM-DD, months are YYYY-MM. "Today" is the server's local date.
- Before add_transaction, check the account and category with the user if they are not obvious; suggest_category gives the category used for the same description before.`;

type Query = Record<string, string | number | boolean | undefined | null>;

class ApiError extends Error {}

/** Calls one of the app's routes in-process and returns its JSON, throwing the route's own error message on failure. */
function client(app: FastifyInstance) {
  return async function api<T = any>(method: "GET" | "POST" | "PUT", path: string, opts: { query?: Query; body?: unknown } = {}): Promise<T> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    const res = await app.inject({ method, url: qs.size ? `${path}?${qs}` : path, ...(opts.body !== undefined ? { payload: opts.body as object } : {}) });
    const data = res.body ? res.json() : null;
    if (res.statusCode >= 400) throw new ApiError(data?.error ?? `Request failed (${res.statusCode})`);
    return data as T;
  };
}

/** Rounds float noise away (123.4500000001 -> 123.45) without touching small quantities such as crypto units. */
const tidy = (_key: string, v: unknown) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e4) / 1e4 : v);

const ok = (data: unknown): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, tidy) }] });

/** Wraps a tool body: a thrown error becomes a tool error the model can read and act on, not a protocol failure. */
const run = <A>(fn: (args: A) => Promise<unknown>) => async (args: A): Promise<CallToolResult> => {
  try {
    return ok(await fn(args));
  } catch (err) {
    const message = err instanceof ApiError ? err.message : `Unexpected error: ${(err as Error)?.message ?? String(err)}`;
    return { isError: true, content: [{ type: "text", text: message }] };
  }
};

/** At most `n` points, evenly spaced, always keeping the first and the last. */
function thin<T>(xs: T[], n: number): T[] {
  if (xs.length <= n) return xs;
  const step = (xs.length - 1) / (n - 1);
  return Array.from({ length: n }, (_, i) => xs[Math.round(i * step)]!);
}

/** Drops keys whose value is null or undefined. */
const compact = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)) as Partial<T>;

const thisMonth = () => today().slice(0, 7);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "expected YYYY-MM");
const READ = { readOnlyHint: true, openWorldHint: false } as const;

export interface McpOptions {
  /** Leave out every tool that writes (add_transaction). */
  readOnly?: boolean;
}

export function createMcpServer(app: FastifyInstance, opts: McpOptions = {}): McpServer {
  const api = client(app);
  const server = new McpServer({ name: "tally", version: "1.0.0" }, { instructions: INSTRUCTIONS });

  // ---- overview and accounts

  server.registerTool(
    "get_overview",
    {
      title: "Financial overview",
      description: "Net worth (with its change and a short trend), assets and liabilities by account type, income vs. spending, spending by category, and the latest transactions, over a period ending today.",
      inputSchema: { period: z.enum(["7d", "30d", "90d", "365d", "all"]).default("30d").describe("How far back from today") },
      annotations: READ,
    },
    run(async ({ period }) => {
      const d = await api("GET", "/api/dashboard", { query: { period } });
      return {
        currency: d.currency,
        period: d.period,
        net_worth: d.net_worth,
        trend: thin(d.series as { date: string; net_worth: number }[], 13).map((p) => ({ date: p.date, net_worth: p.net_worth })),
        by_type: d.by_type,
        cashflow: d.cashflow,
        spending_by_category: d.spending_by_category.map((c: any) => ({ category_id: c.category_id, name: c.name, amount: c.amount })),
        recent: d.recent.map((r: any) => compact({ id: r.id, date: r.date, name: r.name, amount: r.amount, currency: r.currency, account: r.account_name, category: r.category_name, is_transfer: r.is_transfer || null })),
      };
    }),
  );

  server.registerTool(
    "list_accounts",
    {
      title: "List accounts",
      description: "Every account with its type (asset or liability), current balance in its own currency and in the home currency, and the balance 30 days ago. Totals count active accounts only.",
      inputSchema: { include_inactive: z.boolean().default(false).describe("Also list disabled accounts") },
      annotations: READ,
    },
    run(async ({ include_inactive }) => {
      const d = await api("GET", "/api/accounts");
      return {
        currency: d.currency,
        assets: d.assets,
        liabilities: d.liabilities,
        net_worth: d.net_worth,
        accounts: d.accounts
          .filter((x: any) => include_inactive || x.is_active)
          .map((x: any) => ({ id: x.id, name: x.name, type: x.accountable_type, subtype: x.subtype, classification: x.classification, balance: x.balance, currency: x.currency, balance_converted: x.balance_converted, balance_30d_ago: x.balance_30d_ago, is_active: x.is_active })),
      };
    }),
  );

  server.registerTool(
    "get_account",
    {
      title: "Account details",
      description: "One account: its details, its balance history (sampled to at most `points` dates) and, for investment accounts, the latest holdings.",
      inputSchema: {
        account_id: uuid,
        from: isoDate.optional().describe("Start of the balance history (default: the whole history)"),
        to: isoDate.optional().describe("End of the balance history (default: today or the last entry)"),
        points: z.number().int().min(2).max(400).default(24).describe("Most balance points to return"),
      },
      annotations: READ,
    },
    run(async ({ account_id, from, to, points }) => {
      const d = await api("GET", `/api/accounts/${account_id}`);
      const series = (d.series as { date: string; balance: number }[]).filter((p) => (!from || p.date >= from) && (!to || p.date <= to));
      return {
        account: d.account,
        balance_history: thin(series, points),
        holdings: d.holdings.map((h: any) => ({ ticker: h.ticker, name: h.name, qty: h.qty, price: h.price, amount: h.amount, currency: h.currency, date: h.date })),
      };
    }),
  );

  // ---- transactions

  server.registerTool(
    "search_transactions",
    {
      title: "Search transactions",
      description: "Transactions, newest first, filtered by account, category, merchant, tag, text, dates and type, a page at a time. The first page also returns how many match and their income and spending totals (home currency, transfers and excluded ones left out).",
      inputSchema: {
        account_id: uuid.optional(),
        category_id: uuid.optional().describe("A parent category also matches its sub-categories"),
        uncategorized: z.boolean().optional().describe("Only transactions without a category"),
        merchant_id: uuid.optional(),
        tag_id: uuid.optional(),
        query: z.string().optional().describe("Text in the description, notes, merchant or category name"),
        from: isoDate.optional(),
        to: isoDate.optional(),
        type: z.enum(["income", "expense", "transfer"]).optional(),
        kind: z.enum(["transaction", "valuation", "trade", "all"]).default("transaction").describe("valuation = a balance set by hand (Rebalance), trade = an investment buy or sell"),
        page: z.number().int().min(1).default(1),
        per_page: z.number().int().min(1).max(100).default(25),
      },
      annotations: READ,
    },
    run(async (a) => {
      if (a.uncategorized && a.category_id) throw new ApiError("Use either category_id or uncategorized, not both");
      const d = await api("GET", "/api/entries", {
        query: {
          account_id: a.account_id, category_id: a.uncategorized ? "none" : a.category_id, merchant_id: a.merchant_id, tag_id: a.tag_id,
          q: a.query, from: a.from, to: a.to, type: a.type, kind: a.kind, page: a.page, per_page: a.per_page,
        },
      });
      return {
        currency: d.currency,
        page: d.page,
        per_page: d.per_page,
        ...(d.total !== null ? { total: d.total, income: d.income, expense: d.expense } : {}),
        rows: d.rows.map((r: any) => compact({
          id: r.id,
          date: r.date,
          name: r.name,
          amount: r.amount,
          currency: r.currency,
          amount_converted: r.currency === d.currency ? null : r.amount_converted,
          kind: r.entryable_type === "Account::Transaction" ? null : r.entryable_type.replace("Account::", "").toLowerCase(),
          account_id: r.account_id,
          account: r.account_name,
          category_id: r.category_id,
          category: r.category_name,
          merchant: r.merchant_name,
          tags: r.tags.length ? r.tags.map((t: any) => t.name) : null,
          notes: r.notes,
          excluded: r.excluded || null,
          transfer: r.transfer_id ? r.transfer_status : null,
          ticker: r.ticker, qty: r.qty, price: r.price,
        })),
      };
    }),
  );

  server.registerTool(
    "suggest_category",
    {
      title: "Suggest a category",
      description: "The category that past transactions with the same description or merchant were filed under, when there is a clear answer (null otherwise).",
      inputSchema: { name: z.string().min(1).describe("The transaction description"), merchant: z.string().optional() },
      annotations: READ,
    },
    run(async ({ name, merchant }) => {
      const { category_id } = await api<{ category_id: string | null }>("GET", "/api/suggest-category", { query: { name, merchant } });
      if (!category_id) return { category_id: null, category: null };
      const cats = await api<{ id: string; name: string }[]>("GET", "/api/categories");
      return { category_id, category: cats.find((c) => c.id === category_id)?.name ?? null };
    }),
  );

  // ---- categories, merchants, tags

  server.registerTool(
    "list_categories",
    {
      title: "List categories",
      description: "Every category with its id, whether it is for income or expenses, its parent (sub-categories roll up into it) and how many transactions use it.",
      annotations: READ,
    },
    run(async () => {
      const rows = await api<any[]>("GET", "/api/categories");
      const names = new Map(rows.map((c) => [c.id, c.name]));
      return rows.map((c) => compact({ id: c.id, name: c.name, classification: c.classification, parent_id: c.parent_id, parent: c.parent_id ? names.get(c.parent_id) : null, usage: c.usage }));
    }),
  );

  for (const [kind, title] of [["merchants", "List merchants"], ["tags", "List tags"]] as const) {
    server.registerTool(
      `list_${kind}`,
      { title, description: `Every one of the ${kind} with its id and how many transactions use it.`, annotations: READ },
      run(async () => (await api<any[]>("GET", `/api/${kind}`)).map((x) => ({ id: x.id, name: x.name, usage: x.usage }))),
    );
  }

  // ---- budgets

  server.registerTool(
    "get_budget",
    {
      title: "Budget for a month",
      description: "A month's budget: total budgeted vs. spent, expected vs. actual income, and per expense category the budgeted amount, the actual spending, what is left and whether it is a fixed, flexible or non-monthly cost. Like opening the month in the app, the first look at a month with no budget yet creates one as a copy of the previous month's.",
      inputSchema: { month: month.optional().describe("YYYY-MM (default: this month)") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    run(async (a) => {
      const d = await api("GET", `/api/budgets/${a.month ?? thisMonth()}`);
      return {
        month: d.month,
        currency: d.currency,
        budgeted_spending: d.budgeted_spending,
        actual_spending: d.actual_spending,
        left_to_spend: d.budgeted_spending - d.actual_spending,
        allocated_spending: d.allocated_spending,
        unallocated_spending: d.unallocated_spending,
        uncategorized_spending: d.uncategorized_spending,
        expected_income: d.expected_income,
        actual_income: d.actual_income,
        categories: d.categories
          .filter((c: any) => c.budgeted_spending > 0 || c.actual_spending > 0)
          .map((c: any) => ({ category_id: c.category_id, name: c.name, parent_id: c.parent_id, bucket: c.bucket, budgeted: c.budgeted_spending, spent: c.actual_spending, left: c.budgeted_spending - c.actual_spending })),
        income_categories: d.income_categories.map((c: any) => ({ category_id: c.category_id, name: c.name, actual: c.actual })),
      };
    }),
  );

  server.registerTool(
    "get_budget_history",
    {
      title: "Budget history",
      description: "Month by month, up to this month: budgeted spending (null when the month had no budget), expected income, actual spending and actual income.",
      inputSchema: { months: z.number().int().min(1).max(36).default(12) },
      annotations: READ,
    },
    run(async ({ months }) => ({ currency: (await api("GET", "/api/me")).user.currency, months: await api("GET", "/api/budgets", { query: { months } }) })),
  );

  // ---- reports

  server.registerTool(
    "get_cashflow",
    {
      title: "Cash flow",
      description: "Where money came from and where it went between two dates: income and expenses per category (net of refunds), totals, savings rate, and the same totals for the equally long period just before, for comparison.",
      inputSchema: {
        from: isoDate,
        to: isoDate,
        group: z.enum(["category", "parent"]).default("parent").describe("parent rolls sub-categories up into their parent category"),
      },
      annotations: READ,
    },
    run(async (q) => {
      const d = await api("GET", "/api/cashflow", { query: q });
      const nodes = (xs: any[]) => xs.map((x) => ({ id: x.id, name: x.name, amount: x.amount }));
      return {
        currency: d.currency, from: d.from, to: d.to, group: d.group,
        totals: d.totals,
        income: nodes(d.income),
        expenses: nodes(d.expenses),
        previous: { from: d.previous.from, to: d.previous.to, income: d.previous.income, expenses: d.previous.expenses, net: d.previous.net, savings_rate: d.previous.savings_rate, expenses_by_category: nodes(d.previous.expenses_by_category) },
      };
    }),
  );

  server.registerTool(
    "get_spending_report",
    {
      title: "Spending or income report",
      description: "Spending (or income) between two dates grouped by category, merchant or tag: each group's total and its month-by-month amounts (the top 11 groups, the rest folded into one \"Other\"), plus the overall count, total, average and largest transaction.",
      inputSchema: {
        from: isoDate,
        to: isoDate,
        group: z.enum(["category", "merchant", "tag"]).default("category"),
        kind: z.enum(["expense", "income"]).default("expense"),
      },
      annotations: READ,
    },
    run(async (q) => {
      const d = await api("GET", "/api/reports", { query: q });
      return {
        currency: d.currency, from: d.from, to: d.to, group: d.group, kind: d.kind,
        summary: d.summary,
        months: d.months,
        series: d.series.map((s: any) => ({ id: s.id, name: s.name, total: s.total, by_month: s.values })),
      };
    }),
  );

  server.registerTool(
    "get_calendar",
    {
      title: "Spending calendar",
      description: "Day-by-day spending and income for a month, with each day's top categories, the month's totals and biggest day, and recurring bills expected later in the month.",
      inputSchema: { month: month.optional().describe("YYYY-MM (default: this month)") },
      annotations: READ,
    },
    run(async (a) => {
      const d = await api("GET", `/api/calendar/${a.month ?? thisMonth()}`);
      return {
        month: d.month, currency: d.currency,
        total_spent: d.total_spent, total_income: d.total_income, spend_days: d.spend_days, biggest_day: d.biggest_day,
        days: d.days.map((x: any) => ({ date: x.date, spent: x.spent, income: x.income, count: x.count, categories: x.categories.map((c: any) => ({ name: c.name, amount: c.amount })) })),
        upcoming: d.upcoming,
      };
    }),
  );

  server.registerTool(
    "list_recurring",
    {
      title: "Recurring bills and income",
      description: "Repeating charges and deposits (subscriptions, bills, salary) found in the last 18 months of transactions: cadence, typical amount, monthly equivalent, last and next due date. Detected from the history, nothing is stored.",
      inputSchema: { include_inactive: z.boolean().default(false).describe("Also list ones that seem to have stopped") },
      annotations: READ,
    },
    run(async ({ include_inactive }) => {
      const d = await api("GET", "/api/recurring");
      const cats = new Map((await api<any[]>("GET", "/api/categories")).map((c) => [c.id, c.name]));
      return {
        currency: d.currency,
        monthly_expenses: d.monthly_expenses,
        monthly_income: d.monthly_income,
        items: d.items
          .filter((i: any) => include_inactive || i.active)
          .map((i: any) => compact({
            name: i.name, direction: i.direction, cadence: i.cadence, amount: i.amount, monthly: i.monthly,
            category: i.category_id ? cats.get(i.category_id) : null, count: i.count, first_date: i.first_date, last_date: i.last_date,
            next_due: i.next_due, active: i.active, recent: i.history.slice(0, 3),
          })),
      };
    }),
  );

  // ---- writes

  if (!opts.readOnly) {
    server.registerTool(
      "add_transaction",
      {
        title: "Add a transaction",
        description: "Records one income or expense transaction in an account (in the account's currency) and updates its balance. Give the amount as a positive number and say whether it is an expense or income. Returns the new entry's id and the account's balance afterwards.",
        inputSchema: {
          account_id: uuid,
          name: z.string().trim().min(1).describe("Description, e.g. \"Lunch at Mario's\""),
          amount: z.number().positive().describe("Always positive; `type` decides the direction"),
          type: z.enum(["expense", "income"]),
          date: isoDate.optional().describe("YYYY-MM-DD (default: today)"),
          category_id: uuid.optional(),
          merchant_name: z.string().trim().min(1).optional().describe("An existing merchant's name, or a new one to create"),
          tag_ids: z.array(uuid).optional(),
          notes: z.string().optional(),
          excluded: z.boolean().optional().describe("Leave it out of budgets and reports (it still counts toward the balance)"),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      },
      run(async (a) => {
        const date = a.date ?? today();
        const { id } = await api<{ id: string }>("POST", "/api/entries", { body: { ...a, date } });
        const { account } = await api("GET", `/api/accounts/${a.account_id}`);
        return { id, account: account.name, date, name: a.name, amount: a.type === "expense" ? a.amount : -a.amount, currency: account.currency, balance_after: account.balance };
      }),
    );
  }

  return server;
}
