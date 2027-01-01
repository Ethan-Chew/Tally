// Integration test for rules and the review list. It WRITES (and cleans up), so point it at the demo data (see CONTRIBUTING.md) or a copy, never your real database:
//   API_URL=http://localhost:3003 node tests/review.itest.mjs
const B = process.env.API_URL;
if (!B) { console.error("Set API_URL to a server running on demo data or a COPY of your DB"); process.exit(2); }
const api = async (method, path, body) => {
  const r = await fetch(B + path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw Object.assign(new Error(`${method} ${path} -> ${r.status} ${t}`), { status: r.status });
  return t ? JSON.parse(t) : null;
};
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + m); };
const status = (p) => p.then(() => 200, (e) => e.status);
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };
const review = () => api("GET", "/api/review");
const entry = async (id) => (await api("GET", `/api/entries?account_id=${account}&kind=transaction&per_page=200`)).rows.find((r) => r.id === id);

const before = { review: await review(), rules: await api("GET", "/api/rules") };
const { id: account } = await api("POST", "/api/accounts", { name: "ITEST review", type: "Depository", balance: 1000 });
const category = async (name, classification = "expense") => (await api("POST", "/api/categories", { name: "ITEST " + name, color: "#112233", classification })).id;
const ride = await category("ride"), food = await category("food");
const { id: tag } = await api("POST", "/api/tags", { name: "ITEST tag" });
const add = async (name, amount, extra = {}) => (await api("POST", "/api/entries", { account_id: account, date: day(-5), name, amount, type: "expense", ...extra })).id;
const rules = [];
try {
  const old = await add("ZQRIDE 111", 11), chosen = await add("ZQRIDE 222", 12, { category_id: food });
  const r1 = await api("POST", "/api/rules", { text: "zqride", category_id: ride, merchant_name: "ITEST Zqride", tag_ids: [tag] }); rules.push(r1.id);
  ok(r1.matches === 2, "saving a rule says how many past transactions have a blank it fills");
  ok((await entry(old)).category_id === null, "saving it changes nothing yet");
  const item = (await review()).items.find((i) => i.entry.id === old);
  ok(item?.suggested_id === ride && item.by_rule, "the review list suggests the rule's category");
  ok((await api("GET", "/api/suggest-category?name=ZQRIDE%20999")).category_id === ride, "so does the transaction form");

  const fresh = await entry(await add("ZQRIDE 333", 13));
  ok(fresh.category_id === ride && fresh.merchant_name === "ITEST Zqride" && fresh.tags.length === 1, "a new transaction is filled in");
  ok((await entry(await add("ZQRIDE 444", 14, { category_id: food }))).category_id === food, "a category given by hand stays");

  const bal = (await api("GET", "/api/accounts/" + account)).account.balance;
  const m = await api("GET", `/api/rules/${r1.id}/matches`);
  const a = await api("POST", `/api/rules/${r1.id}/apply`);
  ok(a.updated === m.total && (await entry(old)).category_id === ride, "applying it does what the preview said");
  const kept = await entry(chosen);
  ok(kept.category_id === food && kept.merchant_name === "ITEST Zqride", "past ones keep their category and only get the blanks");
  ok((await api("POST", `/api/rules/${r1.id}/apply`)).updated === 0, "applying it again changes nothing");
  ok((await api("GET", "/api/accounts/" + account)).account.balance === bal, "balances are untouched");

  const r2 = await api("POST", "/api/rules", { text: "ZQRIDE EATS", category_id: food }); rules.push(r2.id);
  ok((await entry(await add("ZQRIDE EATS 1", 15))).category_id === ride, "the rule higher up wins");
  await api("POST", "/api/rules/order", { ids: [...before.rules.map((r) => r.id), r2.id, r1.id] });
  const eats = await entry(await add("ZQRIDE EATS 2", 16));
  ok(eats.category_id === food && eats.merchant_name === "ITEST Zqride", "after moving it up, the other does, and the rest is still filled");
  ok(await status(api("POST", "/api/rules/order", { ids: [r1.id] })) === 409 && await status(api("POST", "/api/rules", { text: "zq" })) === 400, "an incomplete order and an empty rule are refused");

  // import: the file, then rules, then history
  for (const n of [1, 2]) await add("ZQHISTORY", 20 + n, { category_id: food });
  const csv = `Date,Description,Amount,Category\n${day(-3)},ZQRIDE 9,-31,\n${day(-3)},ZQRIDE 8,-32,ITEST food\n${day(-3)},ZQHISTORY,-33,\n`;
  const body = { csv, account_id: account, mapping: { date: "Date", name: "Description", amount: "Amount", category: "Category" }, suggest_categories: true };
  const p = await api("POST", "/api/import", body);
  ok(p.ruled === 2 && p.suggested === 1 && p.imported === 0, "the import preview counts both");
  await api("POST", "/api/import", { ...body, commit: true });
  const rows = (await api("GET", `/api/entries?account_id=${account}&from=${day(-3)}&to=${day(-3)}`)).rows;
  const got = (n) => rows.find((r) => r.name === n);
  ok(got("ZQRIDE 9").category_id === ride && got("ZQRIDE 9").tags.length === 1 && got("ZQRIDE 8").category_id === food && got("ZQRIDE 8").merchant_name === "ITEST Zqride" && got("ZQHISTORY").category_id === food, "file first, then rules, then history");

  // the list
  const lone = await add("ZQLONE", 41), copy = await add("ZQ LONESOME 77", 55.5, { category_id: food }), copy2 = await add("zq lonesome", 55.5, { category_id: food, date: day(-4) });
  let l = await review();
  const dup = l.items.find((i) => i.type === "duplicate" && i.entry.id === copy2);
  ok(dup?.other.id === copy, "the same amount a day later with a similar name is a possible duplicate");
  const key = `category:${lone}`, n = l.uncategorized;
  for (const k of [key, dup.key]) await api("PUT", "/api/review/settled", { key: k, settled: true });
  l = await review();
  ok(l.uncategorized === n - 1 && !l.items.some((i) => i.key === key || i.key === dup.key), "settled items don't come back");
  await api("PUT", "/api/review/settled", { key, settled: false }); await api("PUT", "/api/review/settled", { key: dup.key, settled: false });
  ok((await review()).items.filter((i) => i.key === key || i.key === dup.key).length === 2, "until that is undone");
  await api("PATCH", `/api/entries/${lone}`, { excluded: true });
  ok(!(await review()).items.some((i) => i.key === key), "excluded transactions aren't listed");

  await api("DELETE", "/api/categories/" + ride);
  ok((await api("GET", "/api/rules")).find((r) => r.id === r1.id).category_id === null, "deleting a category takes it out of its rules");
  ok((await entry(await add("ZQRIDE 555", 17))).category_id === null, "and new transactions still save");
} finally {
  for (const id of rules) await api("DELETE", "/api/rules/" + id);
  await api("DELETE", "/api/accounts/" + account);
  for (const id of [ride, food]) await api("DELETE", "/api/categories/" + id).catch(() => {});
  await api("DELETE", "/api/tags/" + tag);
  const made = (await api("GET", "/api/merchants")).find((m) => m.name === "ITEST Zqride");
  if (made) await api("DELETE", "/api/merchants/" + made.id);
}
const after = await review();
ok(after.uncategorized === before.review.uncategorized && after.duplicates === before.review.duplicates && JSON.stringify(await api("GET", "/api/rules")) === JSON.stringify(before.rules), "everything is back as it was");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
