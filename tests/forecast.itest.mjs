// Integration test for the forecast. It WRITES (and cleans up), so point it at the demo data (see CONTRIBUTING.md) or a copy, never your real database:
//   API_URL=http://localhost:3003 node tests/forecast.itest.mjs
const B = process.env.API_URL;
if (!B) { console.error("Set API_URL to a server running on demo data or a COPY of your DB"); process.exit(2); }
const api = async (method, path, body) => {
  const r = await fetch(B + path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${t}`);
  return t ? JSON.parse(t) : null;
};
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + m); };
const near = (a, b) => Math.abs(a - b) < 0.02;
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };
const get = () => api("GET", "/api/forecast");

const before = await get();
const settings = { buffer: before.buffer, excluded_accounts: before.accounts.filter((a) => !a.included).map((a) => a.id) };
const made = [];
const account = async (name, type, balance) => { const { id } = await api("POST", "/api/accounts", { name: "ITEST " + name, type, balance, currency: before.currency }); made.push(id); return id; };
try {
  ok(before.series.length === 91 && before.series[0].date === before.today, "90 days, starting today");
  ok(near(before.available, before.cash - before.owed), "cash less what is owed on cards");

  const cash = await account("cash", "Depository", 1000), card = await account("card", "CreditCard", 0), loan = await account("loan", "Loan", 5000);
  let f = await get();
  ok(near(f.available, before.available + 1000), "a new cash account counts");

  await api("POST", "/api/entries", { account_id: card, date: day(0), name: "ITEST card buy", amount: 200, type: "expense" });
  f = await get();
  ok(near(f.available, before.available + 800), "buying on a card uses up the money right away");
  await api("POST", "/api/transfers", { from_account_id: cash, to_account_id: card, amount: 200, date: day(0) });
  ok(near((await get()).available, f.available), "paying the card off changes nothing");

  f = await get();
  await api("POST", "/api/entries", { account_id: cash, date: day(1), name: "ITEST planned", amount: 150, type: "expense" });
  await api("POST", "/api/transfers", { from_account_id: cash, to_account_id: loan, amount: 50, date: day(1) });
  await api("POST", "/api/transfers", { from_account_id: cash, to_account_id: card, amount: 70, date: day(1) });
  const g = await get();
  ok(near(g.available, f.available), "a future entry doesn't change what there is now");
  ok(g.events.some((e) => e.name === "ITEST planned" && e.amount === -150 && e.kind === "scheduled"), "a future entry is listed");
  ok(near(g.series[2].balance, f.series[2].balance - 200), "the entry and the loan payment lower the projection, the card payment doesn't");

  for (const n of [-90, -60, -30]) await api("POST", "/api/transfers", { from_account_id: cash, to_account_id: loan, amount: 40, date: day(n) });
  const t = (await get()).events.find((e) => e.kind === "transfer" && e.name === "Transfer to ITEST loan");
  ok(t?.amount === -40, "a regular loan payment is expected again");
  await api("PUT", "/api/recurring/hidden", { keys: [t.key], hidden: true });
  const h = await get();
  ok(!h.events.some((e) => e.key === t.key) && h.ignored.some((i) => i.key === t.key), "marked not recurring: gone, and can be restored");
  await api("PUT", "/api/recurring/hidden", { keys: [t.key], hidden: false });
  ok((await get()).events.some((e) => e.key === t.key), "restored");

  const was = await get();
  const held = await api("PUT", "/api/forecast/settings", { buffer: 300 });
  ok(near(held.safe_to_spend, was.safe_to_spend - 300) && near(held.available, was.available), "money kept aside isn't safe to spend");
  const without = await api("PUT", "/api/forecast/settings", { excluded_accounts: [...settings.excluded_accounts, cash] });
  ok(without.buffer === 300 && !without.accounts.find((a) => a.id === cash).included, "an account can be left out, and the buffer stays");
  ok(!without.events.some((e) => e.name === "ITEST planned"), "so are its payments");
  let refused = false; try { await api("PUT", "/api/forecast/settings", { buffer: -5 }); } catch { refused = true; }
  ok(refused, "a negative buffer is refused");
} finally {
  await api("PUT", "/api/forecast/settings", settings);
  for (const id of made) {
    const { rows } = await api("GET", `/api/entries?account_id=${id}&kind=transaction&per_page=200`);
    if (rows.length) await api("POST", "/api/entries/bulk-delete", { ids: rows.map((r) => r.id) });
    await api("DELETE", "/api/accounts/" + id);
  }
}
const after = await get();
ok(near(after.safe_to_spend, before.safe_to_spend) && near(after.series[90].balance, before.series[90].balance), "everything is back as it was");
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
