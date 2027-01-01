// Run: npx tsx tests/rules.test.ts
import assert from "node:assert/strict";
import { fillBlanks, possibleDuplicates, ruleMatches, ruleText, type Rule } from "../server/src/lib/rules.ts";

const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); console.log("PASS", m); };
const rule = (id: string, text: string, set: Partial<Rule> = {}): Rule => ({ id, text, category_id: null, merchant_id: null, tag_ids: [], ...set });
const blank = { category_id: null, merchant_id: null, tag_ids: [] };

eq(ruleMatches({ text: "grab" }, "GRAB* A-8812"), true, "case doesn't matter");
eq(ruleMatches({ text: "cold  storage" }, "COLD STORAGE 12"), true, "nor do extra spaces");
eq(ruleMatches({ text: " " }, "anything"), false, "an empty rule matches nothing");
eq(ruleMatches({ text: "50%_" }, "500 off"), false, "symbols are just text");

const rules = [rule("1", "GRABFOOD", { category_id: "food" }), rule("2", "GRAB", { category_id: "transport", merchant_id: "grab", tag_ids: ["t"] })];
eq(fillBlanks(rules, "GRABFOOD 12", blank), { category_id: "food", merchant_id: "grab", tag_ids: ["t"] }, "the first rule wins a field, later ones fill the rest");
eq(fillBlanks(rules, "GRAB 12", { category_id: "mine", merchant_id: null, tag_ids: ["x"] }), { merchant_id: "grab" }, "what is already set stays");
eq(fillBlanks(rules, "Lunch", blank), {}, "no match, nothing filled");

for (const [name, want] of [["GRAB* A-8812 SG", "GRAB"], ["NETFLIX.COM 8812", "NETFLIX.COM"], ["7-ELEVEN 12", "ELEVEN"], ["12 34", "12 34"], ["Café Noir", "Café Noir"]] as const) {
  eq(ruleText(name), want, `rule text from "${name}"`);
  assert.ok(ruleMatches({ text: ruleText(name) }, name));
}

const row = (id: string, date: string, amount: number, name: string, account_id = "a") => ({ id, date, amount, name, account_id });
const ids = (rows: ReturnType<typeof row>[]) => possibleDuplicates(rows).map(([a, b]) => [a.id, b.id]);
eq(ids([row("1", "2026-10-01", 52.3, "FairPrice"), row("2", "2026-10-02", 52.3, "NTUC FAIRPRICE 0123")]), [["1", "2"]], "typed by hand, then imported");
eq(ids([row("1", "2026-10-01", 52.3, "FairPrice"), row("2", "2026-10-02", 52.3, "Cinema")]), [], "different places");
eq(ids([row("1", "2026-10-01", 52.3, "FairPrice"), row("2", "2026-10-04", 52.3, "FairPrice")]), [], "three days apart");
eq(ids([row("1", "2026-10-01", 52.3, "FairPrice"), row("2", "2026-10-01", 52.3, "FairPrice", "b")]), [], "different accounts");
eq(ids([row("1", "2026-10-01", 52.3, "FairPrice"), row("2", "2026-10-01", -52.3, "FairPrice")]), [], "a refund isn't a duplicate");
eq(ids(["01", "02", "03", "04", "05"].map((d) => row(d, `2026-10-${d}`, 1.5, "Bus"))), [], "a daily fare isn't a duplicate");
eq(ids([row("1", "2026-10-01", 9, "Lunch"), row("2", "2026-10-01", 9, "Lunch"), row("3", "2026-10-01", 9, "Lunch")]), [["1", "2"], ["1", "3"]], "three copies: each extra one is listed once");
console.log("all rules tests passed");
