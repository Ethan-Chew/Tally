import { randomUUID } from "node:crypto";
import { and, eq, gte, lte } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { db, stamps } from "../db/client.js";
import { account_entries as e, account_transactions as t, categories } from "../db/schema.js";
import { guessMapping, inferDateFormat, parseAmount, parseCsv, parseDate } from "../lib/csv.js";
import { HttpError, parse, uuid } from "../lib/util.js";
import { ownedAccount } from "../services/accounts.js";
import { recomputeAccount } from "../services/balances.js";
import { fillBlanks, type Fields } from "../lib/rules.js";
import { setTags } from "../services/entries.js";
import { loadRules } from "../services/rules.js";
import { learnCategories, suggestCategory } from "../services/suggest.js";

const CHUNK = 500; // rows per insert statement

const mappingSchema = z.object({
  date: z.string().min(1),
  name: z.string().min(1),
  amount: z.string().optional(),
  debit: z.string().optional(),
  credit: z.string().optional(),
  category: z.string().optional(),
  notes: z.string().optional(),
});

const body = z.object({
  csv: z.string().min(1, "The file is empty"),
  account_id: uuid.optional(),
  mapping: mappingSchema.optional(),
  date_format: z.enum(["auto", "ymd", "dmy", "mdy"]).default("auto"),
  // Banks usually export spending as negative numbers. The app stores spending as positive.
  expense_sign: z.enum(["positive", "negative"]).default("negative"),
  skip_duplicates: z.boolean().default(true),
  create_categories: z.boolean().default(false),
  // rows with no category of their own get the one past transactions with the same description were filed under
  suggest_categories: z.boolean().default(false),
  commit: z.boolean().default(false),
});

const key = (date: string, amount: number, name: string) => `${date}|${amount.toFixed(4)}|${name.trim().toLowerCase()}`;

export async function importRoutes(app: FastifyInstance) {
  app.post("/api/import", { bodyLimit: 10 * 1024 * 1024 }, async (req) => {
    const b = parse(body, req.body);
    const { delimiter, rows } = parseCsv(b.csv);
    if (rows.length < 2) throw new HttpError(400, "Need a header row and at least one data row");
    const headers = rows[0]!.map((h) => h.trim());
    const data = rows.slice(1);

    // Step 1: no mapping yet, so describe the file
    if (!b.mapping) {
      return { delimiter, headers, row_count: data.length, sample: data.slice(0, 5), suggested_mapping: guessMapping(headers) };
    }

    const m = b.mapping;
    if (!m.amount && !m.debit && !m.credit) throw new HttpError(400, "Map an Amount column, or Debit/Credit columns");
    for (const col of Object.values(m)) if (col && !headers.includes(col)) throw new HttpError(400, `Column "${col}" isn't in the file`);
    if (!b.account_id) throw new HttpError(400, "Choose an account");
    const acct = await ownedAccount(req.user.familyId, b.account_id);
    const idx = (c?: string) => (c ? headers.indexOf(c) : -1);
    const iDate = idx(m.date), iName = idx(m.name), iAmt = idx(m.amount), iDeb = idx(m.debit), iCred = idx(m.credit), iCat = idx(m.category), iNotes = idx(m.notes);

    const cats = await db.select({ id: categories.id, name: categories.name }).from(categories).where(eq(categories.family_id, req.user.familyId));
    const catByName = new Map(cats.map((c) => [c.name.trim().toLowerCase(), c.id]));

    const dateFormat = b.date_format === "auto" ? inferDateFormat(data.map((r) => r[iDate] ?? "")) : b.date_format;

    interface Parsed { line: number; date: string; name: string; amount: number; category: string; notes: string }
    const parsed: Parsed[] = [];
    const errors: { line: number; message: string }[] = [];
    data.forEach((r, i) => {
      const line = i + 2;
      const cell = (n: number) => (n >= 0 ? (r[n] ?? "").trim() : "");
      const date = parseDate(cell(iDate), dateFormat);
      if (!date) return errors.push({ line, message: `Unrecognised date "${cell(iDate)}"${dateFormat === "auto" && /^\d+[-/.]\d+[-/.]\d+$/.test(cell(iDate)) ? " (pick a date format)" : ""}` });
      const name = cell(iName);
      if (!name) return errors.push({ line, message: "Missing description" });

      // Normalise to "positive = outflow" (the database convention)
      let amount: number;
      if (iAmt >= 0) {
        const a = parseAmount(cell(iAmt));
        if (Number.isNaN(a)) return errors.push({ line, message: `Unreadable amount "${cell(iAmt)}"` });
        amount = b.expense_sign === "negative" ? -a : a;
      } else {
        const d = parseAmount(cell(iDeb)), c = parseAmount(cell(iCred));
        amount = (Number.isNaN(d) ? 0 : Math.abs(d)) - (Number.isNaN(c) ? 0 : Math.abs(c));
      }
      if (amount === 0) return errors.push({ line, message: "Amount is zero" });
      parsed.push({ line, date, name, amount: Math.round(amount * 10000) / 10000, category: cell(iCat), notes: cell(iNotes) });
    });

    // Duplicates: match against what's already in the account (with multiplicity, so genuine repeats in the file survive)
    let toImport = parsed;
    let duplicates = 0;
    if (b.skip_duplicates && parsed.length) {
      const dates = parsed.map((p) => p.date).sort();
      const existing = await db
        .select({ date: e.date, amount: e.amount, name: e.name })
        .from(e)
        .where(and(eq(e.account_id, acct.id), eq(e.entryable_type, "Account::Transaction"), gte(e.date, dates[0]!), lte(e.date, dates[dates.length - 1]!)));
      const seen = new Map<string, number>();
      for (const x of existing) { const k = key(x.date!, x.amount ?? 0, x.name); seen.set(k, (seen.get(k) ?? 0) + 1); }
      toImport = parsed.filter((p) => {
        const k = key(p.date, p.amount, p.name);
        const n = seen.get(k) ?? 0;
        if (n > 0) { seen.set(k, n - 1); duplicates++; return false; }
        return true;
      });
    }

    // a category named in the file wins, then the rules, and only rows still without one are filled from history
    const rules = await loadRules(req.user.familyId);
    const ruled = new Map<Parsed, Partial<Fields>>();
    for (const p of toImport) {
      const inFile = p.category && (catByName.get(p.category.toLowerCase()) ?? (b.create_categories ? "new" : null));
      const fill = fillBlanks(rules, p.name, { category_id: inFile || null, merchant_id: null, tag_ids: [] });
      if (Object.keys(fill).length) ruled.set(p, fill);
    }
    const learned = b.suggest_categories ? await learnCategories(req.user.familyId) : null;
    const suggested = new Map<Parsed, string>();
    if (learned) for (const p of toImport) {
      if (p.category && (catByName.has(p.category.toLowerCase()) || b.create_categories)) continue;
      if (ruled.get(p)?.category_id) continue;
      const id = suggestCategory(learned, p.name);
      if (id) suggested.set(p, id);
    }

    const unknownCats = [...new Set(toImport.map((p) => p.category).filter((c) => c && !catByName.has(c.toLowerCase())))];
    const summary = {
      account: acct.name, currency: acct.currency, date_format_used: dateFormat, total_rows: data.length, valid: parsed.length, to_import: toImport.length, suggested: suggested.size, ruled: ruled.size,
      duplicates, errors: errors.slice(0, 50), error_count: errors.length, unknown_categories: unknownCats,
      preview: toImport.slice(0, 8).map((p) => ({ date: p.date, name: p.name, amount: p.amount, category: p.category })),
      income: toImport.filter((p) => p.amount < 0).reduce((s, p) => s - p.amount, 0),
      expense: toImport.filter((p) => p.amount > 0).reduce((s, p) => s + p.amount, 0),
    };
    if (!b.commit) return { ...summary, imported: 0 };
    if (!toImport.length) throw new HttpError(400, "Nothing to import");

    await db.transaction(async (tx) => {
      if (b.create_categories) {
        for (const name of unknownCats) {
          const first = toImport.find((p) => p.category === name)!;
          const [created] = await tx.insert(categories).values({ family_id: req.user.familyId, name, color: "#737373", classification: first.amount > 0 ? "expense" : "income", lucide_icon: "shapes", ...stamps() }).returning({ id: categories.id });
          catByName.set(name.toLowerCase(), created!.id);
        }
      }
      // ids are generated here so each transaction row and its entry can be inserted in bulk
      const now = stamps();
      const rows = toImport.map((p) => ({ id: randomUUID(), p }));
      for (let i = 0; i < rows.length; i += CHUNK) {
        const chunk = rows.slice(i, i + CHUNK);
        await tx.insert(t).values(chunk.map(({ id, p }) => ({ id, category_id: catByName.get(p.category.toLowerCase()) ?? ruled.get(p)?.category_id ?? suggested.get(p) ?? null, merchant_id: ruled.get(p)?.merchant_id ?? null, ...now })));
        await tx.insert(e).values(chunk.map(({ id, p }) => ({ account_id: acct.id, entryable_type: "Account::Transaction", entryable_id: id, amount: p.amount, currency: acct.currency, date: p.date, name: p.name, notes: p.notes || null, excluded: false, ...now })));
      }
      for (const { id, p } of rows) { const tagIds = ruled.get(p)?.tag_ids; if (tagIds) await setTags(tx, id, tagIds); }
      await recomputeAccount(tx, acct.id);
    });
    return { ...summary, imported: toImport.length };
  });
}
